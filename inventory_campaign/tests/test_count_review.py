"""Run with Python 3.10+ from the repository root. No site or stock writes."""
import json
import unittest
from copy import deepcopy

from inventory_campaign.utils.count_review import (
    FIELD, Review, candidates, history, projection, qty,
)


def line(rid, session="S1", item="X", place="W", quantities=(5, 0, 0, 0), stock=None):
    u, d, q, o = quantities
    return dict(row_id=rid, item_code=item, inventory_session=session, warehouse=place,
                historical_date="2026-07-01", system_stock_json=json.dumps(stock or []),
                qty_usable=u, qty_damaged=d, qty_to_verify=q, qty_obsolete=o)


def stock(place="W", status="5K", n=5):
    return {"warehouse": place, "status": status, "qty": n}


def choice(rid, n=5, q=None, origin=-1, off=False):
    return [rid, off, n, q or [n, 0, 0, 0], origin, False, False, ""]


def confirmed(*rows):
    return ["Validated", list(rows)]


class TestReview(unittest.TestCase):
    def test_classify_four_components_and_zero(self):
        r = Review("C", [line("1"), line("2", "S2"), line("3", item="Y"),
                         line("4", item="Y", quantities=(4, 1, 0, 0)),
                         line("5", item="Z", quantities=(0, 0, 0, "0,00"))], set())
        self.assertEqual([len(tab) for tab in r.data], [1, 1, 1])

    def test_numeric(self):
        self.assertEqual(qty("1,234567"), 1.234567)
        for n in (-1, "Inf", "12a", "NaN", 0.0000001, None):
            with self.subTest(n=n), self.assertRaises(ValueError):
                qty(n)

    def test_history(self):
        info = {"sources": [{"row_id": "1", "duplicate_row_ids": ["2"],
                             "matched_system": stock("From")}],
                "historical": {"system_occurrences": [{"source_row_ids": ["3"]}]}}
        ids, used = history([dict(item_code="X", warehouse="W", quality_status="A",
                                  source_inventory_json=json.dumps(info))])
        self.assertEqual(ids, {"1", "2"})
        self.assertEqual(used, {("X", "From", "5K"), ("X", "W", "A")})

    def test_prefer_exact(self):
        row = line("1", stock=[stock("A"), stock("W", "R")])
        r = Review("C", [row], set())
        self.assertEqual(candidates(r.groups["1"][3][0], "W"), [1])

    def test_projections(self):
        self.assertEqual(projection([3, 1, 2, 4], ["W", "5K", 10]), [0, 2, 5, 3])
        self.assertEqual(projection([3, 1, 2, 4], ["W", "R", 10]), [0, 2, 8, 0])
        self.assertEqual(projection([3, 1, 2, 4], None), [3, 2, 5, 0])

    def test_same_total_quality_transfer(self):
        r = Review("C", [line("1", stock=[stock()])], set())
        r.apply({"1": confirmed(choice("1", origin=0))}, "reviewer", "now")
        details = r.plan()["S1"]
        self.assertEqual([(x["key"][2], x["before"], x["after"]) for x in details],
                         [("A", 0, 5), ("5K", 5, 0)])

    def test_bad_choices(self):
        for change in [choice("1", off=True), choice("9"), choice("1", n=4, q=[0, 0, 0, 3]),
                       choice("1", origin=0), choice("1", origin=None)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                Review("C", [line("1")], set()).apply({"1": confirmed(change)}, "u", "t")

    def test_duplicate_count_is_locked(self):
        with self.assertRaises(ValueError):
            Review("C", [line("1"), line("2")], set()).apply(
                {"1": confirmed(choice("1", n=4), choice("2", off=True))}, "u", "t")

    def test_exactly_one(self):
        rows = [line("1"), line("2", "S2", quantities=(4, 0, 0, 0))]
        for flag in (True, False):
            with self.assertRaises(ValueError):
                Review("C", rows, set()).apply(
                    {"1": confirmed(choice("1", off=flag), choice("2", n=4, off=flag))}, "u", "t")
        r = Review("C", rows, set())
        r.apply({"1": confirmed(choice("1", off=True), choice("2", n=3.5, q=[0, 0, 0, 3.5]))}, "u", "t")
        self.assertEqual(list(r.plan()), ["S2"])
        self.assertEqual(r.plan()["S2"][0]["others"], ["1"])

    def test_no_reuse_across_groups(self):
        rows = [line("1", stock=[stock("A")]), line("2", "S2", place="B", stock=[stock("A")])]
        with self.assertRaises(ValueError):
            Review("C", rows, set()).apply({
                "1": confirmed(choice("1", origin=0)), "2": confirmed(choice("2", origin=0))}, "u", "t")

    def test_no_reuse_of_old_origin(self):
        with self.assertRaises(ValueError):
            Review("C", [line("1", stock=[stock("A")])], {("X", "A", "5K")}).apply(
                {"1": confirmed(choice("1", origin=0))}, "u", "t")

    def test_no_move_from_another_physical_group(self):
        r = Review("C", [line("1", stock=[stock("B")]), line("2", place="B")], set())
        self.assertEqual(candidates(r.groups["1"][3][0], "W"), [])

    def test_move_only_confirmed_origin(self):
        r = Review("C", [line("1", stock=[stock("B"), stock("C", n=100)])], set())
        r.apply({"1": confirmed(choice("1", origin=0))}, "u", "t")
        self.assertEqual([(d["key"][1], d["after"]) for d in r.plan()["S1"]], [("W", 5), ("B", 0)])

    def test_no_generation_during_recount(self):
        r = Review("C", [line("1")], set())
        r.apply({"1": ["Recount", [choice("1")]]}, "u", "t")
        with self.assertRaises(ValueError):
            r.plan()

    def test_resumption_and_stale_choices(self):
        raw = line("1")
        r = Review("C", [raw], set())
        revision = r.revision()
        records, _ = r.apply({"1": confirmed(choice("1", n=0))}, "u", "t")
        self.assertNotEqual(revision, r.revision())
        saved = deepcopy(raw)
        saved[FIELD] = json.dumps(records["1"])
        self.assertEqual(Review("C", [saved], set()).revision(), r.revision())
        self.assertEqual(r.plan()["S1"][0]["after"], 0)
        self.assertFalse(Review("C", [saved, line("2")], set()).states)
        saved["qty_usable"] = 6
        self.assertFalse(Review("C", [saved], set()).states)
