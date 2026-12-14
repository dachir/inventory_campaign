"""Offline regression tests for the 0.2 warehouse/status contract."""
import json
import unittest
from copy import deepcopy

from inventory_campaign.tests.test_count_review import choice, confirmed, line, stock
from inventory_campaign.utils.count_review import FIELD, Review, history


def cell_row(rid, values, origin=-1, *, off=False, prepared=False):
    totals = [round(sum(col), 6) for col in zip(*values.values(), strict=True)]
    return [rid, off, round(sum(totals), 6), totals, origin, prepared, False, "", list(
        [wh, amounts] for wh, amounts in values.items()
    )]


Z = [0, 0, 0, 0]


class TestQualityReview(unittest.TestCase):
    def setUp(self):
        self.raw = [
            line("one", stock=[stock("W", "A", 2), stock("P", "Q", 5)]),
            line("two", "S2", quantities=(7, 0, 0, 0),
                 stock=[stock("W", "A", 2), stock("P", "Q", 6),
                        {"location_warehouse": "R2", "quality_status": "R", "actual_qty": 1}]),
        ]
        self.rows = [
            cell_row("one", {"P": [0, 2, 0, 0], "W": [1, 0, 0, 1], "R2": [0, 0, 1, 0]}, 0),
            cell_row("two", {"W": [7, 0, 0, 0], "R2": Z, "P": Z}, off=True),
        ]

    def save(self):
        review = Review("C", self.raw, set())
        records, _ = review.apply({"one": confirmed(*self.rows)}, "u", "t")
        return review, records

    def test_union_by_status_and_priority(self):
        review, records = self.save()
        self.assertEqual([len(t) for t in review.data], [0, 1, 0])
        chosen = records["one"]
        self.assertEqual(chosen["system_distribution"], {"A": 2, "Q": 5, "R": 1, "5K": 0})
        self.assertEqual(chosen["final_distribution"], {"A": 1, "Q": 2, "R": 1, "5K": 1})
        self.assertEqual(records["two"]["system_distribution"]["Q"], 6)
        self.assertEqual(records["two"]["decision"], "Exclude")
        self.assertEqual(records["two"]["final_distribution"], None)
        self.assertEqual(chosen["warehouses"][1]["snapshot_row_ids"]["R"], "two")
        self.assertEqual(chosen["warehouses"][0]["difference"]["Q"], -3)
        self.assertEqual(self.raw[0]["qty_usable"], 5)

    def test_partial_move_grouped_by_retained_session(self):
        review, _ = self.save()
        plan = review.plan()
        self.assertEqual(list(plan), ["S1"])
        self.assertEqual({x["key"]: (x["before"], x["after"]) for x in plan["S1"]}, {
            ("X", "W", "A"): (2, 1), ("X", "W", "5K"): (0, 1),
            ("X", "P", "Q"): (5, 2), ("X", "R2", "R"): (1, 1),
        })
        self.assertTrue(all(x["others"] == ["two"] for x in plan["S1"]))

    def test_zero_does_not_clear_unselected_distant_balances(self):
        self.rows[0] = cell_row("one", {"P": Z, "W": [5, 0, 0, 0], "R2": Z})
        review, _ = self.save()
        self.assertEqual([d["key"] for d in review.plan()["S1"]], [("X", "W", "A")])
        self.rows[0][4] = 0
        review, _ = self.save()
        self.assertEqual({d["key"] for d in review.plan()["S1"]}, {("X", "W", "A"), ("X", "P", "Q")})

    def test_restore_and_detect_changed_snapshot(self):
        review, records = self.save()
        for r in self.raw:
            r[FIELD] = json.dumps(records[r["row_id"]])
        again = Review("C", self.raw, set())
        self.assertEqual(review.revision(), again.revision())
        self.assertEqual(again.plan(), review.plan())
        self.raw[1]["system_stock_json"] = json.dumps([stock("W", "R", 7)])
        self.assertFalse(Review("C", self.raw, set()).states)

    def test_reject_hidden_or_duplicated_locations_and_wrong_totals(self):
        for action in ("missing", "extra", "other", "duplicate", "sum", "negative", "unknown", "nan"):
            bad = deepcopy(self.rows)
            cells = bad[0][8]
            if action == "missing":
                cells.pop()
            elif action == "extra":
                cells.append(["HIDDEN", Z])
            elif action == "other":
                cells[1][0] = "HIDDEN"
            elif action == "duplicate":
                cells[1][0] = cells[0][0]
            elif action == "sum":
                cells[0][1] = [3, 0, 0, 0]
            elif action == "negative":
                cells[1][1][0] = -1
            elif action == "unknown":
                cells[0][1].append(0)
            elif action == "nan":
                cells[0][1][0] = "NaN"
            with self.subTest(action=action), self.assertRaises(ValueError):
                Review("C", self.raw, set()).apply({"one": confirmed(*bad)}, "u", "t")

    def test_protect_prior_targets_and_cross_group_counts(self):
        hidden = {("X", "P", "Q")}
        review = Review("C", self.raw + [line("old", place="P"), line("own", place="R2")], hidden)
        self.assertNotIn("old", review.raw)
        self.assertEqual([(x[0], x[1]) for x in review.positions["one"]],
                         [("R2", "physical"), ("W", "local")])
        with self.assertRaises(ValueError):
            review.apply({"one": confirmed(*self.rows)}, "u", "t")

    def test_same_remote_key_rejected(self):
        raw = [line("a", place="A", stock=[stock("P")]), line("b", place="B", stock=[stock("P")])]
        changes = {r["row_id"]: confirmed(cell_row(r["row_id"],
                   {r["warehouse"]: Z, "P": [0, 0, 0, 5]})) for r in raw}
        with self.assertRaisesRegex(ValueError, "déjà attribué"):
            Review("C", raw, set()).apply(changes, "u", "t")

    def test_distinct_statuses_per_location(self):
        raw = [line("a", place="A", stock=[stock("P")]), line("b", place="B", stock=[stock("P")])]
        review = Review("C", raw, set())
        review.apply({"a": confirmed(cell_row("a", {"A": Z, "P": [0, 0, 0, 5]})),
                      "b": confirmed(cell_row("b", {"B": Z, "P": [0, 3, 0, 0]}))}, "u", "t")
        self.assertEqual({x["key"] for x in review.plan()["S1"]}, {("X", "P", "Q"), ("X", "P", "5K")})

    def test_read_v1_and_no_replay(self):
        raw = [line("v1", stock=[stock("W"), stock("P", n=9)])]
        old = Review("C", raw, set())
        records, _ = old.apply({"v1": confirmed(choice("v1", origin=1))}, "u", "t")
        raw[0][FIELD] = json.dumps(records["v1"])
        self.assertEqual(Review("C", raw, set()).plan(), old.plan())
        ids, targets = history([dict(item_code="X", warehouse="P", quality_status="Q",
            source_inventory_json=json.dumps({"sources": [{"row_id": "v1", "duplicate_row_ids": ["lost"]}]}))])
        self.assertEqual(ids, {"v1", "lost"})
        self.assertNotIn("P", [x[0] for x in Review("C", raw, targets).positions["v1"]])

    def test_recount_zero_and_fixed_total(self):
        raw = [line("a"), line("b", "S2")]
        bad = confirmed(cell_row("a", {"W": Z}), cell_row("b", {"W": [5, 0, 0, 0]}, off=True))
        with self.assertRaisesRegex(ValueError,"bloquée"):
            Review("C", raw, set()).apply({"a": bad}, "u", "t")
        r = Review("C", raw[:1], set())
        r.apply({"a": ["Recount", [bad[1][0]]]}, "u", "t")
        with self.assertRaises(ValueError):
            r.plan()
        r.apply({"a": confirmed(bad[1][0])}, "u", "t")
        self.assertEqual(r.plan()["S1"][0]["after"], 0)

    def test_unknown_aggregated_stock_fails_closed(self):
        with self.assertRaisesRegex(ValueError,"historique"):
            Review("C", [line("bad", stock={"by_quality_status": {"A": 9}})], set())

    def test_tampered_json_rejected(self):
        _, records = self.save()
        records["one"]["warehouses"][0]["choice"]["Q"] = 1000
        for r in self.raw:
            r[FIELD] = json.dumps(records[r["row_id"]])
        with self.assertRaises(ValueError):
            Review("C", self.raw, set()).plan()

    def test_no_snapshot_means_unknown_variance(self):
        review = Review("C", [line("a")], set())
        records, _ = review.apply({"a": confirmed(cell_row("a", {"W": [5, 0, 0, 0]}))}, "u", "t")
        self.assertIsNone(records["a"]["warehouses"][0]["difference"])
        self.assertIsNone(records["a"]["system_distribution"])
        self.assertEqual(review.plan()["S1"][0]["before"], 0)
