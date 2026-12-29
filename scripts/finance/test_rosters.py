import base64
import gzip
import io
import json
import unittest
import zipfile
from datetime import date

try:
    import yaml  # noqa: F401
except ModuleNotFoundError:  # The weekly disclosure jobs run without PyYAML.
    yaml = None
else:
    import rosters

REVISION = "c065715eda294ead4daf78fafc553f6ac7400dac"


def person(number, name, *terms, state="MI"):
    """An Open States file. Each term is an office, a start date and an end date."""
    lines = [f"id: ocd-person/00000000-0000-0000-0000-{number:012d}", f"name: {name}", "roles:"]
    for office, start, end in terms:
        lines += [f"- type: {office}",
                  f"  jurisdiction: ocd-jurisdiction/country:us/state:{state.lower()}/government"]
        dates = (("start_date", start), ("end_date", end))
        lines += [f"  {key}: {value}" for key, value in dates if value]
    return "\n".join(lines)


def edition(day, *michigan):
    """Import 50 states on a day. Their terms are undated, except for these Michigan executives."""
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.comment = REVISION.encode()
        for number, state in enumerate(sorted(rosters.STATES), 100):
            chambers = ["legislature"] if state == "NE" else ["upper", "lower"]
            seats = [(chamber, None, None) for chamber in chambers]
            governor = person(number + 100, "Cy", ("governor", None, None), state=state)
            sections = {"legislature": [person(number, "Al", *seats, state=state)],
                        "executive": michigan if state == "MI" else [governor]}
            for section, people in sections.items():
                folder = f"people-{REVISION}/data/{state.lower()}/{section}"
                for index, body in enumerate(people):
                    archive.writestr(f"{folder}/{index}.yml", body)
    stream.seek(0)
    return rosters.build(stream, date.fromisoformat(day), REVISION)


def governors(result):
    """The name and listed term end of each Michigan governor."""
    rows = json.loads(gzip.decompress(base64.b64decode(result["records"])))
    return [(row["name"], row["term"]) for row in rows
            if (row["state"], row["office"]) == ("MI", "Governor")]


@unittest.skipIf(yaml is None, "PyYAML is not installed")
class Terms(unittest.TestCase):
    def test_a_month_or_a_year_covers_all_of_its_days(self):
        for end, last, after in (("2027-01", "2027-01-31", "2027-02-01"),
                                 ("2027", "2027-12-31", "2028-01-01")):
            ann = person(1, "Ann", ("governor", "2025", end))
            for day, listed in (("2024-12-31", []), ("2025-01-01", [("Ann", end)]),
                                (last, [("Ann", end)]), (after, [])):
                with self.subTest(end=end, day=day):
                    self.assertEqual(governors(edition(day, ann)), listed)

    def test_rejects_other_dates(self):
        for written in ("2027-13", "2027-1", "January 2027"):
            with self.subTest(written), self.assertRaises(ValueError):
                edition("2026-12-29", person(1, "Ann", ("governor", None, written)))

    def test_lists_only_the_next_term_on_the_day_two_terms_meet(self):
        for end in ("2027-01-04", "2027-01"):
            ann = person(1, "Ann", ("governor", "2027-01-04", "2031-01-06"),
                         ("governor", "2023-01-02", end))
            for day, term in (("2027-01-03", end), ("2027-01-04", "2031-01-06"),
                              ("2027-01-05", "2031-01-06")):
                with self.subTest(end=end, day=day):
                    self.assertEqual(governors(edition(day, ann)), [("Ann", term)])

    def test_lists_both_people_on_the_day_an_office_changes_hands(self):
        ann = person(1, "Ann", ("governor", "2023-01-02", "2027-01-04"))
        bo = person(2, "Bo", ("governor", "2027-01-04", None))
        self.assertEqual(governors(edition("2027-01-04", ann, bo)),
                         [("Ann", "2027-01-04"), ("Bo", None)])

    def test_rejects_two_terms_that_overlap(self):
        ann = person(1, "Ann", ("governor", "2025-01-06", None),
                     ("governor", "2023-01-02", "2027-01-04"))
        with self.assertRaisesRegex(ValueError, "Duplicate current role in mi/executive/0.yml"):
            edition("2026-12-29", ann)


@unittest.skipIf(yaml is None, "PyYAML is not installed")
class Coverage(unittest.TestCase):
    def test_reports_a_state_with_no_current_term(self):
        ended = person(1, "Ann", ("governor", "2023-01-02", "2027-01-01"))
        upcoming = person(2, "Bo", ("governor", "2027-01-06", None))
        for michigan in ([ended], [upcoming], [ended, upcoming]):
            result = edition("2027-01-04", *michigan)
            self.assertEqual(result["missingExecutive"], ["MI"])
            self.assertEqual(result["missingGovernor"], ["MI"])

    def test_rejects_a_state_with_nobody_on_file(self):
        with self.assertRaisesRegex(ValueError, "Unexpected loss of MI executive coverage"):
            edition("2027-01-04")


if __name__ == "__main__":
    unittest.main()
