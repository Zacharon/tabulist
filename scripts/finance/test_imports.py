import base64
import gzip
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import east
from import_states import SOURCES, build
from review import PAYMENTS, review, verified


class StateIndexes(unittest.TestCase):
    row = dict(id="001", name="Test", office="Filer", url="https://example.org/", address="omit")

    def test_coverage(self):
        portals = Path(__file__).resolve().parents[2] / "packages/core/src/capabilities/finance-portals.json"
        self.assertEqual(set(SOURCES), {p["state"] for p in json.loads(portals.read_bytes())})

    def test_only_allowed_fields_and_deterministic_order(self):
        rows = [self.row, dict(self.row, id="002")]
        a = build("CO", 2026, rows)
        self.assertEqual(a["sha256"], build("CO", 2026, reversed(rows))["sha256"])
        decoded = json.loads(gzip.decompress(base64.b64decode(a["records"])))
        self.assertEqual(decoded[0]["id"], "001")
        self.assertNotIn("address", decoded[0])
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "CO.json"
            path.write_text(json.dumps(a))
            self.assertEqual(verified(path), a)
            path.write_text(json.dumps(dict(a, count=1)))
            with self.assertRaises(ValueError):
                verified(path)

    def test_never_publish_broken_or_empty_pages(self):
        for rows in ([], [self.row, self.row], [dict(self.row, id=" ")],
                     [dict(self.row, url="javascript:alert(1)")]):
            with self.assertRaises(ValueError):
                build("CO", 2026, rows)


class Review(unittest.TestCase):
    """Colorado's filing index and its payments are published together."""

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name) / "reviewed"
        self.folder.mkdir()
        self.destination = Path(temporary.name) / "filing-editions.json"
        self.payments = self.destination.with_name(PAYMENTS)
        self.destination.write_text(json.dumps({"AZ": {"count": 1}, "payments": {"count": 9}}))
        self.payments.write_text("before")

    def add(self, state, payment_days=()):
        edition = build(state, 2026, [StateIndexes.row])
        (self.folder / (state + ".json")).write_text(json.dumps(edition))
        if payment_days:
            with gzip.open(self.folder / "CO-expenditures.ndjson.gz", "wt") as stream:
                for key, day in enumerate(payment_days):
                    stream.write(json.dumps({"key": str(key), "day": day}) + "\n")
        return edition

    def test_colorado_updates_both_files(self):
        edition = self.add("CO", ("2026-09-30", "2026-10-01", "2026-11-02"))
        review(self.folder, self.destination)
        self.assertEqual(json.loads(self.destination.read_bytes()), {"AZ": {"count": 1}, "CO": edition})
        payments = json.loads(self.payments.read_bytes())
        self.assertEqual((payments["count"], payments["retrieved"]), (2, edition["retrieved"]))
        rows = json.loads(gzip.decompress(base64.b64decode(payments["records"])))
        self.assertEqual([r["day"] for r in rows], ["2026-11-02", "2026-10-01"])

    def test_other_states_leave_the_payments_alone(self):
        self.add("PA")
        review(self.folder, self.destination)
        self.assertEqual(set(json.loads(self.destination.read_bytes())), {"AZ", "PA"})
        self.assertEqual(self.payments.read_text(), "before")

    def test_a_failed_colorado_review_changes_neither_file(self):
        before = self.destination.read_bytes()
        self.add("CO", ("2026-09-30",))
        with self.assertRaisesRegex(ValueError, "payment period"):
            review(self.folder, self.destination)
        self.add("CO", ("2026-10-01",))
        write = Path.write_bytes
        for full in (self.destination.name, PAYMENTS):
            def write_or_fail(path, data):
                if path.name.startswith(full):
                    raise OSError("No space left")
                return write(path, data)
            with patch.object(Path, "write_bytes", write_or_fail), self.assertRaises(OSError):
                review(self.folder, self.destination)
            self.assertEqual((self.destination.read_bytes(), self.payments.read_text()), (before, "before"))
        self.assertEqual(len(list(self.destination.parent.iterdir())), 3)


class LouisianaCommittees(unittest.TestCase):
    """The publisher preselects the coming year in December. No network."""

    def page(self, year, count=2, years=(2027, 2026), size="%"):
        options = "".join(f'<option {"selected=\"selected\" " if y == year else ""}value="{y}">{y}</option>' for y in years)
        total = f"<strong>{count}</strong> items in" if count else ""
        return (f'<input type="hidden" name="__VIEWSTATE" id="v" value="state-{year}" />'
                f'<select name="year" id="y">{options}</select>'
                f'<select name="size"><option selected="selected" value="{size}">All</option></select>'
                '<input type="submit" name="update" value="Update List" id="b" />'
                f'<input type="submit" name="grid$ExportToCsvButton" value=" " />{total}').encode()

    def collect(self, *pages, year=2026):
        self.sent, queue = [], list(pages)

        def fetch(url, form=None):
            self.sent.append(form)
            return queue.pop(0)
        with patch.object(east, "_get", fetch):
            return list(east._louisiana(year))

    CSV = b"Year,PAC Name\r\n2026,First PAC\r\n2026,Second PAC\r\n"

    def test_exports_directly_when_the_year_is_preselected(self):
        rows = self.collect(self.page(2026), self.CSV)
        self.assertEqual([r["name"] for r in rows], ["First PAC", "Second PAC"])
        self.assertEqual(len(self.sent), 2)

    def test_selects_the_year_after_the_publisher_moves_on(self):
        rows = self.collect(self.page(2027, count=0), self.page(2026), self.CSV)
        self.assertEqual(len(rows), 2)
        _, update, export = self.sent
        self.assertEqual((update["year"], update["update"], update["__VIEWSTATE"]), ("2026", "Update List", "state-2027"))
        self.assertEqual((export["year"], export["__VIEWSTATE"]), ("2026", "state-2026"))
        self.assertNotIn("update", export)

    def test_stops_when_the_year_cannot_be_selected(self):
        for pages in ([self.page(2027, years=(2027,))],
                      [self.page(2027), self.page(2027)],
                      [self.page(2027, size="BIG")]):
            with self.assertRaisesRegex(ValueError, "Louisiana PAC year"):
                self.collect(*pages)

    def test_stops_on_a_short_or_wrong_year_export(self):
        with self.assertRaisesRegex(ValueError, "count differs"):
            self.collect(self.page(2026, count=3), self.CSV)
        with self.assertRaisesRegex(ValueError, "registration year"):
            self.collect(self.page(2026), self.CSV.replace(b"2026,Second", b"2027,Second"))
