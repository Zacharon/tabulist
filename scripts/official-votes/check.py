"""Compare the votes the public site serves with the House Clerk's and the Senate's own files.

It shares no code with the site. It does share one list with it: congress-legislators, which says
who is in office, their names and states, and whose number a Senate id is.

    python -B scripts/official-votes/check.py data/raw/official-votes

It checks the two Congresses the site publishes: the one in office and the one before it. The first run
downloads about 3,700 files and takes some twenty minutes. Later runs fetch only new roll calls and
Senate votes of the last 60 days, which a senator may still ask to change. It prints what it compared
in each chamber. Exits 1 when a difference has no entry in ACCEPTED, and when something could not be
compared.

To check a build before it goes live, serve it and add --site http://127.0.0.1:3000
"""
import argparse
import gzip
import http.client
import json
import re
import ssl
import sys
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path

SITE = "https://tabulist-by-hatch.pages.dev"
PEOPLE = "https://unitedstates.github.io/congress-legislators/legislators-{}.json"
HOUSE = "https://clerk.house.gov/evs/{year}/roll{number:03d}.xml"
SENATE = ("https://www.senate.gov/legislative/LIS/roll_call_votes/vote{congress}{session}/"
          "vote_{congress}_{session}_{number:05d}.xml")
CASTS = {"yea": "y", "aye": "y", "nay": "n", "no": "n", "present": "p", "not voting": "x"}
PARTS = ("yea", "nay", "present", "notVoting")
SPEAKER = "Election of the Speaker"
STILL_OPEN = timedelta(days=60)
# Differences we looked into and left, word for word as printed. Each needs a reason.
ACCEPTED = {
    "119th Congress, Senate session 1 roll call 74: 2025-02-21, officially 2025-02-20":
        "Cast at 11:51 p.m. on February 20. Voteview gives the next day",
}

_local = threading.local()


def get(url, attempts=5):
    """The body, or None when the chamber has no such roll call. Keeps one connection per thread."""
    scheme, host, path = re.fullmatch(r"(https?)://([^/]+)(/.*)", url).groups()
    for attempt in range(attempts):
        try:
            if getattr(_local, "host", None) != host:
                _local.host, _local.connection = host, (
                    http.client.HTTPConnection(host, timeout=60) if scheme == "http" else
                    http.client.HTTPSConnection(host, timeout=60, context=ssl.create_default_context()))
            _local.connection.request("GET", path, headers={
                "User-Agent": "Mozilla/5.0 (compatible; tabulist-record-check)", "Accept-Encoding": "gzip"})
            response = _local.connection.getresponse()
            body = response.read()
            if response.status == 200:
                return gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body
            if response.status in (301, 302, 404, 500):  # Senate 301, House 500: a number not used yet.
                return None
            raise OSError(f"HTTP {response.status}")
        except (OSError, http.client.HTTPException):
            _local.host = None
            if attempt == attempts - 1:
                raise
            time.sleep(3 * (attempt + 1))


def words(node, path):
    return " ".join((node.findtext(path) or "").split())


def count(value):
    return int(value) if value and value.strip().isdigit() else 0


def read_house(raw):
    root = ET.fromstring(raw)
    about = root.find("vote-metadata")
    totals = about.find("vote-totals/totals-by-vote")
    return {
        "key": (count(words(about, "congress")), "house", int(words(about, "session")[0]),
                count(words(about, "rollcall-num"))),
        "day": datetime.strptime(words(about, "action-date"), "%d-%b-%Y").date().isoformat(),
        "quorum": words(about, "vote-type") == "QUORUM",
        "question": words(about, "vote-question"),
        # A Speaker election has a total for each name instead.
        "tally": None if totals is None else {
            part: count(totals.findtext(tag)) for part, tag in zip(
                PARTS, ("yea-total", "nay-total", "present-total", "not-voting-total"))},
        "casts": [((r.find("legislator").get("name-id") or "").upper(), words(r, "vote"))
                  for r in root.iter("recorded-vote")],
        "names": {},
    }


def read_senate(raw):
    root = ET.fromstring(raw)
    day = re.match(r"\w+ \d+, \d{4}", words(root, "vote_date")).group()
    casts, names = [], {}
    for member in root.iter("member"):
        lis = words(member, "lis_member_id")
        casts.append((lis, words(member, "vote_cast")))
        names[lis] = (words(member, "state"), words(member, "last_name"))
    return {
        "key": tuple(count(words(root, tag)) if tag else "senate"
                     for tag in ("congress", None, "session", "vote_number")),
        "day": datetime.strptime(day, "%B %d, %Y").date().isoformat(),
        "quorum": False,
        "question": words(root, "question"),
        "tally": {part: count(root.findtext(f"count/{tag}")) for part, tag in zip(
            PARTS, ("yeas", "nays", "present", "absent"))},
        "casts": casts,
        "names": names,
    }


def plain(name):
    """Its words without accents, with a space on both sides, so that Sam is not found in Samson."""
    bare = "".join(c for c in unicodedata.normalize("NFKD", name.lower()) if not unicodedata.combining(c))
    return f" {' '.join(re.findall(r'[^\W_]+', bare))} "


def title(congress, chamber, session, number=None):
    name = f"{congress}th Congress, {chamber.title()} session {session}"
    return f"{name} roll call {number}" if number else name


def leading_name(casts):
    """The name called most often in a Speaker election, or None when two are."""
    top = Counter(cast for _, cast in casts if cast.lower() not in CASTS).most_common(2)
    return top[0][0] if len(top) == 1 or top and top[0][1] > top[1][1] else None


def meaning(cast, leader):
    if leader and cast.lower() not in CASTS:
        # Members call out a name. The site files a vote for the leading one as yea.
        return "y" if cast == leader else "n"
    return CASTS.get(cast.lower(), "?")


def broken(site):
    """Why the site's file cannot be read one way only: a shared id, page or column would hide a vote."""
    for bioguide, times in Counter(m["slug"].rsplit("-", 1)[1].upper() for m in site["members"]).items():
        if times > 1:
            yield f"{bioguide} is on the site {times} times"
    rolls = [vote["rollcall"] for vote in site["votes"]]
    if any(type(roll[part]) is not int for roll in rolls for part in ("congress", "number")):
        yield "a roll call's Congress or number is not written as a whole number"  # A browser reads 27.0 as 27.
    pages = Counter("vote-{congress}-{chamber}-{number}".format(**roll) for roll in rolls)
    for page, times in pages.items():
        if times > 1:
            yield f"{times} roll calls share the page {page}"
    lines = [vote["line"] for vote in site["votes"]]
    if (any(type(line) is not int for line in lines) or sorted(lines) != list(range(len(lines)))
            or any(len(member["positions"]) != len(lines) for member in site["members"])):
        yield "the site does not have one position for each member and roll call"


def compare(official, congress, site, ids, in_office, checked=None):
    """Yield a sentence for every difference in one Congress. `site` is /data/v1/congress.json.

    `ids` has the Bioguide id for each id a chamber uses, and `in_office` a name and a state for each
    Bioguide id. What could not be compared is a difference too, so a skipped chamber never looks like
    agreement.
    """
    checked = Counter() if checked is None else checked
    if not official:
        yield f"{congress}th Congress: no official files, so nothing was checked"
        return
    if problems := list(broken(site)):
        yield from (f"{congress}th Congress: {problem}" for problem in problems)
        return
    members = {}
    for member in site["members"]:
        bioguide, name, state = member["slug"].rsplit("-", 1)[1].upper(), member["name"], member["state"]
        if in_office.get(bioguide) == (name, state):
            members[bioguide] = member
        else:  # The page would show these votes as someone else's.
            yield (f"{congress}th Congress: {name} of {state} is on the site as {bioguide}, "
                   "but nobody in office has that id, name and state")
    listed, absent = defaultdict(list), set()
    for vote in site["votes"]:
        r = vote["rollcall"]
        if r["congress"] == congress:
            listed[congress, r["chamber"], r["session"], r["clerkNumber"]].append(vote)
    for theirs in official:
        key, name = theirs["key"], title(*theirs["key"])
        rows = listed.pop(key, [])
        if len(rows) > 1:
            yield f"{name}: on the site {len(rows)} times"
        if not rows:
            if not theirs["quorum"]:  # A quorum call takes attendance. Nothing is voted on.
                yield f"{name}: not on the site"
            continue
        ours = rows[0]
        if ours["rollcall"]["voteDate"] != theirs["day"]:
            yield f"{name}: {ours['rollcall']['voteDate']}, officially {theirs['day']}"
        leader = None
        if theirs["question"] == SPEAKER:
            leader, given = leading_name(theirs["casts"]), ours["rollcall"]["result"]
            if leader is None or given != leader:
                yield f"{name}: the site gives {given!r} as leading, officially {leader!r}"
        wants = [meaning(cast, leader) for _, cast in theirs["casts"]]
        added = {part: wants.count(code) for part, code in zip(PARTS, "ynpx")}
        totals = theirs["tally"] or added
        if not wants or "?" in wants or added != totals:
            yield f"{name}: the {len(wants)} votes in the official file do not add up to its totals"
        # The page counts its members. The download and the agreement figures use the source's own total.
        for kind, parts in (("tally", PARTS), ("sourceTally", PARTS[:2])):
            shown, right = ({part: counts[part] for part in parts} for counts in (ours[kind], totals))
            if shown != right:
                yield f"{name}: {kind} {shown}, officially {right}"
        checked[*key[:2], "roll calls"] += 1
        seen = set()
        for (person, cast), want in zip(theirs["casts"], wants):
            bioguide = ids[key[1]].get(person)
            member = members.get(bioguide)
            if bioguide is None:
                yield f"{name}: no person has the {key[1].title()} id {person!r}"
            if member is None:  # The site gives positions for current members. This one has left, or is lost.
                if bioguide in in_office:
                    absent.add(bioguide)
                continue
            if bioguide in seen:
                yield f"{name}: {person} is listed twice"
            seen.add(bioguide)
            if person in theirs["names"]:
                # Never by name alone: South Carolina had two Senators Graham in 2026.
                state, last = theirs["names"][person]
                if member["state"] != state or plain(last) not in plain(member["name"]):
                    yield f"{name}: {person} is {last} of {state}, not {member['name']}"
                    continue
            checked[*key[:2], "votes"] += 1
            got = member["positions"][ours["line"]]
            if got != want:
                yield f"{name}: {member['name']} is {got!r}, officially {cast}"
        for bioguide, member in members.items():
            if bioguide not in seen and member["positions"][ours["line"]] != "-":
                yield f"{name}: {member['name']} has a vote the chamber does not list"
    for bioguide in sorted(absent):
        yield f"{congress}th Congress: {in_office[bioguide][0]} is in office and voted, but is not on the site"
    covered, skipped = {theirs["key"][:3] for theirs in official}, Counter()
    for key in listed:
        if key[:3] in covered:
            yield f"{title(*key)}: the chamber has no such roll call"
        else:
            skipped[key[:3]] += 1
    for part, number in skipped.items():
        yield f"{title(*part)}: no official files, so {number} roll calls on the site were not checked"


def download(folder, congress, today):
    """Every roll call of one Congress, both chambers at once."""
    def series(paths, still_open):
        misses = number = 0
        while misses < 3:  # Three unused numbers in a row: the end of the session.
            number += 1
            path, url, read = paths(number)
            if not path.exists() or still_open(read(path.read_bytes())):
                body = get(url)
                time.sleep(0.12)
                if body is None or b"<congress>" not in body:
                    if path.exists():
                        raise OSError(f"{url} may have changed since we saved it, but does not load now")
                    misses += 1
                    continue
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(body)
            misses = 0

    def house():
        for year in (1787 + 2 * congress, 1788 + 2 * congress):
            series(lambda n: (folder / f"house/{year}/{n:04d}.xml", HOUSE.format(year=year, number=n), read_house),
                   lambda vote: False)

    def senate():
        for session in (1, 2):
            series(lambda n: (folder / f"senate/{congress}_{session}/{n:05d}.xml",
                              SENATE.format(congress=congress, session=session, number=n), read_senate),
                   lambda vote: today - date.fromisoformat(vote["day"]) < STILL_OPEN)

    with ThreadPoolExecutor(2) as pool:
        for job in [pool.submit(house), pool.submit(senate)]:
            job.result()


def load(folder, congress):
    files = [(p, read_house) for year in (1787 + 2 * congress, 1788 + 2 * congress)
             for p in sorted((folder / f"house/{year}").glob("*.xml"))]
    files += [(p, read_senate) for session in (1, 2)
              for p in sorted((folder / f"senate/{congress}_{session}").glob("*.xml"))]
    votes = [read(path.read_bytes()) for path, read in files]
    return [v for v in votes if v["key"][0] == congress]


def unserved(official, congress, today):
    """A sentence for each session without a vote by March 1 of its year, when both chambers have voted.

    A build that lost that session too would agree with it. A quorum call is attendance, not a vote.
    """
    voted = {vote["key"][1:3] for vote in official if not vote["quorum"]}
    return [f"{title(congress, chamber, session)}: the chamber's own files have no votes"
            for chamber in ("house", "senate") for session in (1, 2)
            if (chamber, session) not in voted and today >= date(1786 + 2 * congress + session, 3, 1)]


def congress_on(day):
    """Each Congress starts on January 3 of an odd year."""
    return ((day - timedelta(days=2)).year - 1787) // 2


def published_on(day):
    """The two Congresses the site shows. Taken from the date, so a build that lost one cannot hide it."""
    return [congress_on(day) - 1, congress_on(day)]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("folder", type=Path, help="where the official files are kept between runs")
    parser.add_argument("--site", default=SITE)
    parser.add_argument("--congress", type=int, action="append", help="default: the one in office and the one before")
    parser.add_argument("--no-votes-yet", choices=("house", "senate"), action="append", default=[],
                        help="the chamber that has not voted yet, when the other one has, in the newest Congress checked")
    parser.add_argument("--offline", action="store_true", help="use only the official files in the folder")
    args = parser.parse_args(argv)
    site = json.loads(get(f"{args.site}/data/v1/congress.json"))
    left, serving = (json.loads(get(PEOPLE.format(part))) for part in ("historical", "current"))
    ids = {"house": {p["id"]["bioguide"]: p["id"]["bioguide"] for p in left + serving},
           "senate": {p["id"]["lis"]: p["id"]["bioguide"] for p in left + serving if "lis" in p["id"]}}
    in_office = {p["id"]["bioguide"]: (
        p["name"].get("official_full") or f"{p['name']['first']} {p['name']['last']}", p["terms"][-1]["state"])
        for p in serving}
    checked, congresses, found = Counter(), sorted(set(args.congress or published_on(date.today()))), []
    for congress in congresses:
        if not args.offline:
            download(args.folder, congress, date.today())
        official = load(args.folder, congress)
        if not args.offline:
            found += unserved(official, congress, date.today())
        found += compare(official, congress, site, ids, in_office, checked)
        on_site = {vote["rollcall"]["chamber"] for vote in site["votes"] if vote["rollcall"]["congress"] == congress}
        for chamber in ("house", "senate"):
            name = f"{congress}th Congress, {chamber.title()}"
            if any(vote["key"][1] == chamber for vote in official):
                if not checked[congress, chamber, "votes"]:
                    found.append(f"{name}: no vote by a current member was compared")
            # A lost chamber and a chamber whose site does not answer look the same as one that has not voted.
            elif chamber not in on_site and not (congress == congresses[-1] and chamber in args.no_votes_yet):
                found.append(f"{name}: no roll calls on the site and no official files, so nothing was checked")
    new = [text for text in found if text not in ACCEPTED]
    for congress in congresses:
        for chamber in ("house", "senate"):
            rolls, votes = (checked[congress, chamber, what] for what in ("roll calls", "votes"))
            print(f"{congress}th Congress, {chamber.title()}: compared {rolls:,} roll calls "
                  f"and {votes:,} votes by current members")
    print(f"{len(found) - len(new)} accepted differences, {len(new)} others")
    for text in new:
        print("  " + text)
    sys.exit(1 if new else 0)


if __name__ == "__main__":
    main()
