import http.server
import json
import socketserver
import tempfile
import threading
import unittest
from collections import Counter
from contextlib import redirect_stdout
from datetime import date
from io import StringIO
from pathlib import Path
from unittest import mock

import check

HOUSE = """<rollcall-vote><vote-metadata><congress>119</congress><session>1st</session>
<rollcall-num>{number}</rollcall-num><vote-question>{question}</vote-question>
<vote-type>{kind}</vote-type><vote-result>{result}</vote-result><action-date>3-Jan-2025</action-date>
{totals}</vote-metadata><vote-data>{votes}</vote-data></rollcall-vote>"""
TOTALS = """<vote-totals><totals-by-vote><yea-total>{}</yea-total><nay-total>{}</nay-total>
<present-total>0</present-total><not-voting-total>0</not-voting-total></totals-by-vote></vote-totals>"""
CAST = '<recorded-vote><legislator name-id="{}">x</legislator><vote>{}</vote></recorded-vote>'
SENATE = """<roll_call_vote><congress>119</congress><session>2</session><vote_number>192</vote_number>
<vote_date>June 24, 2026,  02:15 PM</vote_date><question>On the Motion</question>
<count><yeas>{yea}</yeas><nays>{nay}</nays><present/><absent/></count><members>{members}</members>
</roll_call_vote>"""
SENATOR = """<member><last_name>{}</last_name><first_name>x</first_name><state>{}</state>
<vote_cast>{}</vote_cast><lis_member_id>{}</lis_member_id></member>"""


def house_file(votes, number=2, question="On Passage", kind="YEA-AND-NAY", result="Passed", totals=(1, 1)):
    return HOUSE.format(number=number, question=question, kind=kind, result=result,
                        totals=TOTALS.format(*totals) if totals else "",
                        votes="".join(CAST.format(*v) for v in votes)).encode()


def senate_file(members, yea=1, nay=1):
    return SENATE.format(yea=yea, nay=nay, members="".join(SENATOR.format(*m) for m in members)).encode()


def house(*args, **about):
    return check.read_house(house_file(*args, **about))


def senate(*args, **about):
    return check.read_senate(senate_file(*args, **about))


def site(positions, chamber="house", number=2, session=1, day="2025-01-03", yea=1, nay=1, result="Passed"):
    """One roll call, on line 0, and the members with their position on it."""
    return {
        "votes": [{"line": 0, "tally": {"yea": yea, "nay": nay, "present": 0, "notVoting": 0},
                   "sourceTally": {"yea": yea, "nay": nay},
                   "rollcall": {"congress": 119, "chamber": chamber, "session": session, "number": number,
                                "clerkNumber": number, "voteDate": day, "result": result}}],
        "members": [{"slug": slug, "name": name, "state": state, "positions": position}
                    for slug, name, state, position in positions],
    }


ANN = ("ann-example-a000001", "Ann Example", "OH")
BOB = ("bob-sample-b000002", "Bob Sample", "TX")
CY = ("cy-newcomer-c000003", "Cy Newcomer", "TX")
VOTES = [("A000001", "Yea"), ("B000002", "No")]


def add(ours, vote):
    """Another roll call, with a page and a column of its own, where nobody has a position yet."""
    line = len(ours["votes"])
    ours["votes"].append({**vote, "line": line, "rollcall": {**vote["rollcall"], "number": 900 + line}})
    for member in ours["members"]:
        member["positions"] += "-"


def roster(*people):
    """Who is in office, as the check reads it: the name and state for each id."""
    return {slug.rsplit("-", 1)[1].upper(): (name, state) for slug, name, state, *_ in people}


IDS = {"house": {bioguide: bioguide for bioguide in ("A000001", "B000002", "C000003")},
       "senate": {"S293": "G000359", "S441": "G000607", "S001": "A000001"}}


def found(official, ours, in_office=None, checked=None):
    """What it reports, without the name of the roll call. Everyone on the site is in office if not told otherwise."""
    if in_office is None:
        in_office = {m["slug"].rsplit("-", 1)[1].upper(): (m["name"], m["state"]) for m in ours["members"]}
    texts = check.compare([official] if official else [], 119, ours, IDS, in_office, checked)
    return [text.split(": ", 1)[1] for text in texts]


class House(unittest.TestCase):
    def test_agreement_is_silent_and_counted(self):
        checked = Counter()
        self.assertEqual(found(house(VOTES), site([ANN + ("y",), BOB + ("n",)]), checked=checked), [])
        self.assertEqual(checked, {(119, "house", "roll calls"): 1, (119, "house", "votes"): 2})

    def test_wrong_vote(self):
        self.assertEqual(found(house(VOTES), site([ANN + ("n",), BOB + ("n",)])),
                         ["Ann Example is 'n', officially Yea"])

    def test_wrong_total(self):
        # The page counts the members it has. The download and the agreement figures use the source's total.
        for which in ("tally", "sourceTally"):
            for side in ("yea", "nay"):
                ours = site([ANN + ("y",), BOB + ("n",)])
                ours["votes"][0][which][side] = 2
                with self.subTest(which=which, side=side):
                    self.assertEqual(len(found(house(VOTES), ours)), 1)

    def test_vote_the_chamber_does_not_list(self):
        official = house(VOTES[:1], totals=(1, 0))
        self.assertEqual(found(official, site([ANN + ("y",), BOB + ("x",)], nay=0)),
                         ["Bob Sample has a vote the chamber does not list"])
        self.assertEqual(found(official, site([ANN + ("y",), BOB + ("-",)], nay=0)), [])

    def test_missing_roll_call_but_not_attendance(self):
        other = site([ANN + ("y",)], number=9)
        self.assertEqual(found(house(VOTES), other), ["not on the site", "the chamber has no such roll call"])
        self.assertEqual(found(house([("A000001", "Present")], kind="QUORUM"), other),
                         ["the chamber has no such roll call"])

    def test_two_rows_for_one_roll_call(self):
        ours = site([ANN + ("y",), BOB + ("n",)])
        add(ours, {**ours["votes"][0], "tally": {**ours["votes"][0]["tally"], "yea": 500}})
        self.assertIn("on the site 2 times", found(house(VOTES), ours))

    BALLOTS = [("A000001", "Johnson (LA)"), ("B000002", "Jeffries"), ("C000003", "Johnson (LA)")]

    def election(self, ballots=BALLOTS):
        return house(ballots, question=check.SPEAKER, result="Johnson (LA)", totals=None)

    def test_speaker_election_follows_the_rule_the_site_states(self):
        self.assertEqual(found(self.election(), site([ANN + ("y",), BOB + ("n",), CY + ("y",)],
                                                     result="Johnson (LA)", yea=2)), [])
        self.assertEqual(found(self.election(), site([ANN + ("y",), BOB + ("y",), CY + ("y",)],
                                                     result="Johnson (LA)", yea=2)),
                         ["Bob Sample is 'y', officially Jeffries"])
        # The Clerk gives a total for each name, so yea and nay are counted from the votes.
        self.assertEqual(len(found(self.election(), site([ANN + ("y",), BOB + ("n",), CY + ("y",)],
                                                         result="Johnson (LA)", yea=3, nay=0))), 2)

    def test_the_leading_name_for_speaker_is_the_clerks(self):
        # Every way the site can name someone else, with votes and totals that fit that name or the right one.
        for result in ("Jeffries", "no such candidate", "Johnson", "", None):
            for positions, yea, nay in (("yny", 2, 1), ("nyn", 1, 2), ("nnn", 0, 3)):
                ours = site([who + (p,) for who, p in zip((ANN, BOB, CY), positions)], result=result, yea=yea, nay=nay)
                with self.subTest(result=result, positions=positions):
                    self.assertIn(f"the site gives {result!r} as leading, officially 'Johnson (LA)'",
                                  found(self.election(), ours))

    def test_a_tie_for_speaker_has_no_leading_name(self):
        for result in ("Johnson (LA)", "Jeffries", None):
            ours = site([ANN + ("y",), BOB + ("n",)], result=result)
            self.assertIn(f"the site gives {result!r} as leading, officially None",
                          found(self.election(self.BALLOTS[:2]), ours))

    def test_a_member_the_chamber_lists_twice(self):
        for second, yea, nay, wrong in (("Yea", 2, 1, []), ("No", 1, 2, ["Ann Example is 'y', officially No"])):
            self.assertEqual(found(house([("A000001", second)] + VOTES, totals=(yea, nay)),
                                   site([ANN + ("y",), BOB + ("n",)], yea=yea, nay=nay)),
                             wrong + ["A000001 is listed twice"])

    def test_unknown_word_for_a_vote_is_a_difference(self):
        self.assertEqual(found(house([("A000001", "Perhaps")], totals=(1, 0)), site([ANN + ("y",)], nay=0)),
                         ["the 1 votes in the official file do not add up to its totals",
                          "Ann Example is 'y', officially Perhaps"])
        # Someone who has left is not on the site, so only the count can show it.
        self.assertEqual(found(house(VOTES + [("C000003", "Perhaps")]), site([ANN + ("y",), BOB + ("n",)])),
                         ["the 3 votes in the official file do not add up to its totals"])

    def test_an_id_that_nobody_has(self):
        # Whoever cast this vote was not compared with anyone, even if the site shows it as missing.
        for person in ("", "Z000999"):
            self.assertEqual(found(house([VOTES[0], (person, "No")]), site([ANN + ("y",), BOB + ("-",)])),
                             [f"no person has the House id {person!r}"])

    def test_day(self):
        self.assertEqual(found(house(VOTES), site([ANN + ("y",), BOB + ("n",)], day="2025-01-04")),
                         ["2025-01-04, officially 2025-01-03"])


class Senate(unittest.TestCase):
    DARLINE = ("darline-graham-g000607", "Darline Graham", "SC")

    def test_two_senators_of_one_name_and_state(self):
        # Lindsey Graham cast this vote. Darline Graham took the seat three weeks later.
        vote = senate([("Graham", "SC", "Nay", "S293"), ("Example", "OH", "Yea", "S001")])
        ours = site([self.DARLINE + ("-",), ANN + ("y",)], "senate", 192, 2, "2026-06-24")
        self.assertEqual(found(vote, ours), [])

    def test_id_that_belongs_to_someone_else(self):
        vote = senate([("Graham", "SC", "Yea", "S001")], nay=0)
        ours = site([ANN + ("y",)], "senate", 192, 2, "2026-06-24", nay=0)
        self.assertEqual(found(vote, ours), ["S001 is Graham of SC, not Ann Example"])

    def test_a_last_name_is_whole_words(self):
        for last, name, same in (
            ("Example", "Ann Example", True), ("Example", "Ann Example, Jr.", True), ("", "Ann Example", False),
            ("Example", "Ann Exampleson", False), ("Example", "Ann Myexample", False), ("Exam", "Ann Example", False),
            ("Luj\u00e1n", "Ben Ray Lujan", True), ("Lujan", "Ben Ray Luj\u00e1n", True), ("Hyde-Smith", "Cindy Hyde-Smith", True),
            ("O'Dell", "Ann O\u2019Dell", True), ("Van Hollen", "Chris Van Hollen", True),
            ("Blunt Rochester", "Lisa Blunt Rochester", True), ("Blunt Rochester", "Lisa Blunt", False),
        ):
            vote = senate([(last, "OH", "Yea", "S001")], nay=0)
            ours = site([(ANN[0], name, "OH", "y")], "senate", 192, 2, "2026-06-24", nay=0)
            with self.subTest(last=last, name=name):
                self.assertEqual(found(vote, ours), [] if same else [f"S001 is {last} of OH, not {name}"])

    def test_unknown_id(self):
        vote = senate([("Newcomer", "OH", "Yea", "S999")], nay=0)
        self.assertEqual(found(vote, site([], "senate", 192, 2, "2026-06-24", nay=0)),
                         ["no person has the Senate id 'S999'"])


class NothingSkipped(unittest.TestCase):
    """What was not compared must never look like agreement."""

    def test_member_missing_from_the_site(self):
        in_office = roster(ANN, BOB, CY)
        self.assertEqual(found(house(VOTES), site([ANN + ("y",)]), in_office=in_office),
                         ["Bob Sample is in office and voted, but is not on the site"])
        self.assertEqual(len(found(house(VOTES), site([]), in_office=in_office)), 2)

    NOBODY = ", but nobody in office has that id, name and state"

    def test_everyone_on_the_site_is_in_office_under_that_id_name_and_state(self):
        # Bob's votes are right in every case. They are shown as someone else's, or as those of nobody in office.
        for slug, name, state in (
            (BOB[0], "Ann Example", "TX"), (BOB[0], "Bob Sampleson", "TX"), (BOB[0], BOB[1], "OH"),
            ("bob-sample-b000009", BOB[1], BOB[2]), (CY[0], BOB[1], BOB[2]),
        ):
            with self.subTest(slug=slug, name=name, state=state):
                self.assertIn(f"{name} of {state} is on the site as {slug[-7:].upper()}{self.NOBODY}", found(
                    house(VOTES), site([ANN + ("y",), (slug, name, state, "n")]), in_office=roster(ANN, BOB, CY)))
        self.assertEqual(found(house(VOTES), site([ANN + ("y",), BOB + ("n",)]), in_office=roster(ANN, BOB, CY)), [])

    def test_a_vote_of_the_last_senator_shown_as_the_new_ones(self):
        # Lindsey Graham's vote and id, under the name of Darline Graham.
        vote = senate([("Graham", "SC", "Nay", "S293"), ("Example", "OH", "Yea", "S001")])
        ours = site([("lindsey-graham-g000359", "Darline Graham", "SC", "n"), ANN + ("y",)],
                    "senate", 192, 2, "2026-06-24")
        self.assertEqual(found(vote, ours, roster(Senate.DARLINE, ANN)),
                         [f"Darline Graham of SC is on the site as G000359{self.NOBODY}"])

    def test_an_official_file_without_all_its_votes(self):
        # The totals agree each time, and nobody on the site has a vote that the file does not list.
        for votes, yea, nay, right in ((VOTES, 1, 1, True), ([], 1, 1, False), (VOTES[:1], 1, 1, False),
                                       (VOTES, 2, 1, False), ([], 0, 0, False)):
            cast = {person: "y" if vote == "Yea" else "n" for person, vote in votes}
            ours = site([ANN + (cast.get("A000001", "-"),), BOB + (cast.get("B000002", "-"),)], yea=yea, nay=nay)
            with self.subTest(votes=votes, yea=yea, nay=nay):
                self.assertEqual(found(house(votes, totals=(yea, nay)), ours), [] if right else [
                    f"the {len(votes)} votes in the official file do not add up to its totals"])
        no_totals = found(house([], totals=None), site([ANN + ("-",)], yea=0, nay=0))
        self.assertEqual(no_totals, ["the 0 votes in the official file do not add up to its totals"])

    def test_chamber_without_official_files(self):
        ours = site([ANN + ("y",), BOB + ("n",)])
        add(ours, site([], "senate", 192, 2)["votes"][0])
        self.assertEqual(found(house(VOTES), ours),
                         ["no official files, so 1 roll calls on the site were not checked"])

    def test_congress_without_official_files(self):
        self.assertEqual(found(None, {"votes": [], "members": []}), ["no official files, so nothing was checked"])

    def test_two_members_with_one_id(self):
        for first, second in ("yy", "yn", "ny", "nn"):
            for slug in (ANN[0], "someone-else-a000001"):
                ours = site([ANN + (first,), (slug, "Ann Example", "OH", second), BOB + ("n",)])
                with self.subTest(first=first, second=second, slug=slug):
                    self.assertEqual(found(house(VOTES), ours), ["A000001 is on the site 2 times"])

    def test_each_roll_call_has_a_column_of_its_own(self):
        official = [house(VOTES), house(VOTES, number=3)]
        for lines, positions, right in (((0, 1), ("yy", "nn"), True), ((1, 0), ("yy", "nn"), True),
                                        ((0, 0), ("yn", "ny"), False), ((1, 1), ("ny", "yn"), False),
                                        ((0, -1), ("yy", "nn"), False), ((0, 2), ("yyy", "nnn"), False),
                                        ((0, 1), ("yyn", "nnn"), False), ((0, 1), ("yy", "n"), False),
                                        # Python takes these for a number. The page finds no votes there.
                                        ((False, 1), ("yy", "nn"), False), ((0, True), ("yy", "nn"), False),
                                        ((None, 1), ("yy", "nn"), False), (("0", 1), ("yy", "nn"), False)):
            ours = site([ANN + (positions[0],), BOB + (positions[1],)])
            ours["votes"] += site([], number=3)["votes"]
            for vote, line in zip(ours["votes"], lines):
                vote["line"] = line
            with self.subTest(lines=lines, positions=positions):
                self.assertEqual(list(check.compare(official, 119, ours, IDS, roster(ANN, BOB))), [] if right else [
                    "119th Congress: the site does not have one position for each member and roll call"])

    def test_each_roll_call_has_a_page_of_its_own(self):
        # The page is found by Voteview's number. The first of two roll calls would show for both.
        official = [house(VOTES), house([("A000001", "No"), ("B000002", "Yea")], number=3)]
        ours = site([ANN + ("y",), BOB + ("n",)])
        add(ours, site([], number=3)["votes"][0])
        for member, positions in zip(ours["members"], ("yn", "ny")):
            member["positions"] = positions
        shared = "2 roll calls share the page vote-119-house-2"
        # The browser reads 2.0 as 2, so these two would share a page as well.
        odd = "a roll call's Congress or number is not written as a whole number"
        for congress, number, wrong in ((119, 900, []), (119, 2, [shared]), (119, 2.0, [odd]), (119.0, 2, [odd]),
                                        (119, None, [odd]), (119, True, [odd])):
            ours["votes"][1]["rollcall"].update(congress=congress, number=number)
            with self.subTest(congress=congress, number=number):
                self.assertEqual(list(check.compare(official, 119, ours, IDS, roster(ANN, BOB))),
                                 ["119th Congress: " + problem for problem in wrong])


class Page(http.server.BaseHTTPRequestHandler):
    """A build of the site and both chambers, which answer in different ways for a number not used yet."""
    FILES = {"/data/v1/congress.json": b"{}", "/house/2025/2": house_file(VOTES),
             "/senate/119_2/1": senate_file([("Example", "OH", "Yea", "S001")], nay=0)}

    def do_GET(self):
        body = self.FILES.get(self.path, b"<html>No such page</html>")
        chamber = self.path.split("/")[1]
        self.send_response(200 if self.path in self.FILES else {"house": 500, "senate": 301}.get(chamber, 404))
        if chamber == "senate" and self.path not in self.FILES:
            self.send_header("Location", "/legislative/roll-call-vote-not-available.htm")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Command(unittest.TestCase):
    def run_check(self, ours, files, *options, people=None, left=(), only=False):
        """The exit code and what it prints, for a folder with these files and nothing downloaded."""
        people = people if people is not None else [
            {"id": {"bioguide": "A000001", "lis": "S001"}, "name": {"first": "Ann", "last": "Example"},
             "terms": [{"state": "KY"}, {"state": "OH"}]},
            {"id": {"bioguide": "B000002"}, "terms": [{"state": "TX"}],
             "name": {"first": "Robert", "last": "Sample", "official_full": "Bob Sample"}}]

        def get(url):
            if url.startswith(check.SITE):
                return json.dumps(ours).encode()
            if "legislators" in url:
                return json.dumps(people if "current" in url else list(left)).encode()
            return None

        with tempfile.TemporaryDirectory() as folder, mock.patch.object(check, "get", get), \
                mock.patch.object(check.time, "sleep"), redirect_stdout(StringIO()) as printed:
            for name, body in files.items():
                path = Path(folder, name)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(body)
            with self.assertRaises(SystemExit) as stopped:
                check.main([folder, *options, *([] if only else ["--congress", "119"])])
        return stopped.exception.code, printed.getvalue()

    HOUSE_FILE = {"house/2025/0002.xml": house_file(VOTES)}
    SENATE_FILE = {"senate/119_2/00192.xml": senate_file([("Example", "OH", "Yea", "S001")], nay=0)}

    def both(self, senate_position="y"):
        ours = site([ANN + ("y" + senate_position,), BOB + ("n-",)])
        ours["votes"] += site([], "senate", 192, 2, "2026-06-24", nay=0)["votes"]
        ours["votes"][1]["line"] = 1
        return ours

    def test_agreement(self):
        code, printed = self.run_check(self.both(), {**self.HOUSE_FILE, **self.SENATE_FILE}, "--offline")
        self.assertEqual((code, printed.splitlines()), (0, [
            "119th Congress, House: compared 1 roll calls and 2 votes by current members",
            "119th Congress, Senate: compared 1 roll calls and 1 votes by current members",
            "0 accepted differences, 0 others"]))

    def test_difference(self):
        code, printed = self.run_check(self.both("n"), {**self.HOUSE_FILE, **self.SENATE_FILE}, "--offline")
        self.assertEqual(code, 1)
        self.assertIn("Senate session 2 roll call 192: Ann Example is 'n', officially Yea", printed)

    def test_only_the_congress_asked_for(self):
        ours = self.both()
        add(ours, {**ours["votes"][0], "rollcall": {**ours["votes"][0]["rollcall"], "congress": 118}})
        code, printed = self.run_check(ours, {**self.HOUSE_FILE, **self.SENATE_FILE}, "--offline")
        self.assertEqual(code, 0, printed)

    def test_a_chamber_missing_on_both_sides_fails(self):
        # The Senate's rows are lost from the build, and its site answers every number with a redirect.
        house_only = site([ANN + ("y",), BOB + ("n",)])
        missing = "119th Congress, Senate: no roll calls on the site and no official files, so nothing was checked"
        for options in (("--offline",), ()):
            with self.subTest(options=options):
                code, printed = self.run_check(house_only, self.HOUSE_FILE, *options)
                self.assertEqual((code, printed.splitlines()[:2]), (1, [
                    "119th Congress, House: compared 1 roll calls and 2 votes by current members",
                    "119th Congress, Senate: compared 0 roll calls and 0 votes by current members"]))
                self.assertIn("  " + missing + "\n", printed)
        senate_only = site([ANN + ("y",), BOB + ("-",)], "senate", 192, 2, "2026-06-24", nay=0)
        code, printed = self.run_check(senate_only, self.SENATE_FILE, "--offline")
        self.assertEqual(code, 1)
        self.assertIn("119th Congress, House: no roll calls on the site and no official files", printed)

    def test_a_chamber_that_has_not_voted_yet_must_be_named(self):
        house_only = site([ANN + ("y",), BOB + ("n",)])
        self.assertEqual(self.run_check(house_only, self.HOUSE_FILE, "--offline", "--no-votes-yet", "senate")[0], 0)
        self.assertEqual(self.run_check(house_only, self.HOUSE_FILE, "--offline", "--no-votes-yet", "house")[0], 1)
        # It excuses only a chamber with nothing on either side, and only in the newest Congress checked.
        self.assertEqual(self.run_check(self.both(), self.HOUSE_FILE, "--offline", "--no-votes-yet", "senate")[0], 1)
        self.assertEqual(self.run_check(house_only, {**self.HOUSE_FILE, **self.SENATE_FILE}, "--offline",
                                        "--no-votes-yet", "senate")[0], 1)
        code, printed = self.run_check(house_only, self.HOUSE_FILE, "--offline", "--congress", "120",
                                       "--no-votes-yet", "senate")
        self.assertEqual(code, 1)
        self.assertIn("119th Congress, Senate: no roll calls on the site and no official files", printed)

    def test_the_congress_before_is_checked_without_asking(self):
        # The site publishes two. The upload check must see a wrong vote in either.
        self.assertEqual(check.published_on(date(2026, 12, 31)), [118, 119])
        self.assertEqual(check.published_on(date(2027, 1, 3)), [119, 120])
        older, newer = congresses = check.published_on(date.today())
        files = {}
        for congress in congresses:
            tag = f"<congress>{congress}".encode()
            files[f"house/{1787 + 2 * congress}/0002.xml"] = house_file(VOTES).replace(b"<congress>119", tag)
            files[f"senate/{congress}_2/00192.xml"] = self.SENATE_FILE["senate/119_2/00192.xml"].replace(
                b"<congress>119", tag)
        for wrong in (None, older, newer):
            ours = site([ANN + ("yyyy",), BOB + ("".join("y-" if c == wrong else "n-" for c in congresses),)])
            ours["votes"] = []
            for congress in congresses:
                for vote in self.both()["votes"]:
                    ours["votes"].append({**vote, "line": len(ours["votes"]),
                                          "rollcall": {**vote["rollcall"], "congress": congress}})
            with self.subTest(wrong=wrong):
                code, printed = self.run_check(ours, files, "--offline", only=True)
                self.assertEqual(code, 1 if wrong else 0, printed)
                if wrong:
                    self.assertIn(f"{wrong}th Congress, House session 1 roll call 2: Bob Sample is 'y', officially No",
                                  printed)

    def test_a_congress_asked_for_twice_is_counted_once(self):
        _, printed = self.run_check(self.both(), {**self.HOUSE_FILE, **self.SENATE_FILE}, "--offline",
                                    "--congress", "119")
        self.assertEqual(printed.count("compared 1 roll calls and 2 votes"), 1)

    def test_the_congress_to_check_does_not_come_from_the_site(self):
        for day, congress in ((date(2025, 1, 2), 118), (date(2025, 1, 3), 119), (date(2026, 12, 30), 119),
                              (date(2027, 1, 2), 119), (date(2027, 1, 3), 120)):
            self.assertEqual(check.congress_on(day), congress)
        # A site that lost everything since 1988 agrees with the files of 1987.
        old = site([ANN + ("y",), BOB + ("n",)])
        old["votes"][0]["rollcall"]["congress"] = 100
        files = {"house/1987/0002.xml": house_file(VOTES).replace(b"<congress>119", b"<congress>100")}
        self.assertEqual(self.run_check(old, files, "--offline", "--congress", "100", "--no-votes-yet", "senate",
                                        only=True)[0], 0)
        self.assertEqual(self.run_check(old, files, "--offline", only=True)[0], 1)

    def test_a_run_that_compared_nothing_fails(self):
        quorum = {"house/2025/0001.xml": house_file([("A000001", "Present")], number=1, kind="QUORUM")}
        nobody = {"votes": [], "members": []}
        for files_name, files in (("no files", {}), ("attendance only", quorum), ("House", self.HOUSE_FILE),
                                  ("Senate", self.SENATE_FILE), ("both", {**self.HOUSE_FILE, **self.SENATE_FILE})):
            for site_name, ours in (("empty", nobody), ("votes without members", {**self.both(), "members": []}),
                                    ("the House vote without members", site([])),
                                    ("members without votes", {**self.both(), "votes": []})):
                for people in (None, []):
                    with self.subTest(files=files_name, site=site_name, roster=people is None):
                        code, printed = self.run_check(ours, files, "--offline", people=people)
                        self.assertEqual(code, 1, printed)
        # One chamber agrees, and nothing of the other was compared.
        ours = self.both()
        ours["members"] = [{**member, "positions": member["positions"][0] + "-"} for member in ours["members"]]
        absent = {"senate/119_2/00192.xml": senate_file([("Gone", "OH", "Yea", "S002")], nay=0)}
        left = [{"id": {"bioguide": "Z000009", "lis": "S002"}, "name": {"first": "Zed", "last": "Gone"}}]
        code, printed = self.run_check(ours, {**self.HOUSE_FILE, **absent}, "--offline", left=left)
        self.assertEqual(code, 1, printed)
        self.assertIn("119th Congress, Senate: no vote by a current member was compared", printed)
        # Someone who has left does not count as a current member, even if the site still lists them.
        ours["members"].append(site([("zed-gone-z000009", "Zed Gone", "OH", "-y")])["members"][0])
        code, printed = self.run_check(ours, {**self.HOUSE_FILE, **absent}, "--offline", left=left)
        self.assertEqual(code, 1, printed)
        self.assertIn("119th Congress, Senate: compared 1 roll calls and 0 votes by current members", printed)
        self.assertIn(f"Zed Gone of OH is on the site as Z000009{NothingSkipped.NOBODY}", printed)

    def test_an_empty_list_of_who_is_in_office_fails(self):
        # Otherwise nobody would notice that Bob is not on the site.
        ours = site([ANN + ("y",)])
        self.assertEqual(self.run_check(ours, self.HOUSE_FILE, "--offline", people=[])[0], 1)

    def test_accepted_difference_must_be_the_same_one(self):
        known = "119th Congress, Senate session 2 roll call 192: Ann Example is 'n', officially Yea"
        with mock.patch.dict(check.ACCEPTED, {known: "For this test"}):
            for position, expected in (("n", 0), ("x", 1)):
                files = {**self.HOUSE_FILE, **self.SENATE_FILE}
                self.assertEqual(self.run_check(self.both(position), files, "--offline")[0], expected)

    def test_whatever_was_not_checked_fails(self):
        everything = {**self.HOUSE_FILE, **self.SENATE_FILE}
        two = ["--offline", "--congress", "118"]
        for name, ours, files, options in (
            ("no Senate files", self.both(), self.HOUSE_FILE, ["--offline"]),
            ("no House files", self.both(), self.SENATE_FILE, ["--offline"]),
            ("nothing downloaded", self.both(), {}, []),
            ("the Senate sends nothing", self.both(), self.HOUSE_FILE, []),
            ("a Congress without files", self.both(), everything, two),
            ("no members on the site", {**self.both(), "members": []}, everything, ["--offline"]),
        ):
            with self.subTest(name):
                self.assertEqual(self.run_check(ours, files, *options)[0], 1)

    def test_a_recent_vote_the_senate_stops_serving_is_not_read_from_the_old_file(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(check, "get", return_value=None), \
                mock.patch.object(check.time, "sleep"):
            path = Path(folder, "senate/119_2/00001.xml")
            path.parent.mkdir(parents=True)
            path.write_bytes(self.SENATE_FILE["senate/119_2/00192.xml"])
            with self.assertRaisesRegex(OSError, "vote_119_2_00001.xml"):
                check.download(Path(folder), 119, date(2026, 7, 1))
            check.download(Path(folder), 119, date(2026, 12, 1))  # Too old to change: not fetched again.

    def test_a_session_without_votes_fails(self):
        # The build lost the session as well, so both sides agree that there was none.
        gone = "119th Congress, {}: the chamber's own files have no votes".format
        every = ["House session 1", "House session 2", "Senate session 1", "Senate session 2"]
        for day, sessions in ((date(2025, 2, 28), []), (date(2025, 3, 1), every[::2]),
                              (date(2026, 2, 28), every[::2]), (date(2026, 3, 1), every)):
            self.assertEqual(check.unserved([], 119, day), [gone(name) for name in sessions])
        self.assertEqual(check.unserved([], 120, date(2027, 2, 28)), [])
        self.assertEqual(check.unserved([], 120, date(2027, 3, 1)),
                         [gone(name).replace("119", "120") for name in every[::2]])
        attendance = house([("A000001", "Present")], number=1, kind="QUORUM")
        vote = senate([("Example", "OH", "Yea", "S001")], nay=0)
        self.assertEqual(check.unserved([attendance, vote], 119, date(2026, 3, 1)), [gone(n) for n in every[:3]])
        self.assertEqual(check.unserved([house(VOTES), vote], 119, date(2026, 3, 1)), [gone(n) for n in every[1:3]])
        # A download with one vote in each chamber: only the two other sessions are reported.
        code, printed = self.run_check(self.both(), {**self.HOUSE_FILE, **self.SENATE_FILE})
        self.assertEqual((code, printed.splitlines()[2:]), (1, [
            "0 accepted differences, 2 others"] + ["  " + gone(name) for name in every[1:3]]))

    def test_a_build_on_this_computer_can_be_read(self):
        with socketserver.TCPServer(("127.0.0.1", 0), Page) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            local = f"http://127.0.0.1:{server.server_address[1]}"
            self.assertEqual(check.get(local + "/data/v1/congress.json"), b"{}")
            self.assertIsNone(check.get(local + "/data/v1/other.json"))
            server.shutdown()

    def test_the_download_ends_after_the_last_roll_call_of_each_chamber(self):
        with socketserver.TCPServer(("127.0.0.1", 0), Page) as server, tempfile.TemporaryDirectory() as folder:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            local = f"http://127.0.0.1:{server.server_address[1]}"
            with mock.patch.object(check.time, "sleep"), \
                    mock.patch.object(check, "HOUSE", local + "/house/{year}/{number}"), \
                    mock.patch.object(check, "SENATE", local + "/senate/{congress}_{session}/{number}"):
                check.download(Path(folder), 119, date(2026, 7, 1))
            server.shutdown()
            saved = {path.relative_to(folder).as_posix(): path.read_bytes() for path in Path(folder).rglob("*.xml")}
        self.assertEqual(saved, {"house/2025/0002.xml": Page.FILES["/house/2025/2"],
                                 "senate/119_2/00001.xml": Page.FILES["/senate/119_2/1"]})


class Accepted(unittest.TestCase):
    def test_every_accepted_difference_has_a_reason(self):
        for text, reason in check.ACCEPTED.items():
            self.assertRegex(text, r"^\d+th Congress, (House|Senate) session [12] roll call \d+: .+, officially .")
            self.assertGreater(len(reason), 20)

    def test_only_the_exact_difference_is_accepted(self):
        vote_74 = {"key": (119, "senate", 1, 74), "day": "2025-02-20", "quorum": False, "question": "On the Motion",
                   "casts": [("S001", "Yea"), ("S002", "Nay")], "names": {},
                   "tally": {"yea": 1, "nay": 1, "present": 0, "notVoting": 0}}
        for day, accepted in (("2025-02-21", True), ("2025-02-19", False), ("2099-01-01", False)):
            [text] = check.compare([vote_74], 119, site([], "senate", 74, 1, day),
                                   {"senate": {"S001": "Y01", "S002": "Z02"}}, {})
            self.assertEqual(text in check.ACCEPTED, accepted, text)


if __name__ == "__main__":
    unittest.main()
