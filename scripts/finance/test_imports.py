import base64
import gzip
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import east
from import_states import SOURCES, build
from review import verified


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
