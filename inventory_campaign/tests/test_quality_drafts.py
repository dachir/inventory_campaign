"""Exercise the real draft builder and stock conversion with an in-memory Frappe adapter."""
import importlib.util
import json
import sys
import unittest
from contextlib import contextmanager
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import patch

from inventory_campaign.tests.test_count_review import choice, confirmed, line, stock
from inventory_campaign.tests.test_quality_review import cell_row
from inventory_campaign.utils.count_review import Review, history


ROOT = Path(__file__).resolve().parents[1]
DT = "inventory_campaign.inventory_campaign.doctype."
TODAY = "2026-07-09"


def read_module(relative_path):
    spec = importlib.util.spec_from_file_location("review_test", ROOT / relative_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Draft:
    def __init__(self, db):
        self.db = db
        self.docstatus = 0
        self.inventory_count_warehouses = []
        self.table_uawl = []

    def append(self, field, values):
        getattr(self, field).append(values)

    def insert(self):
        self.name = f"ICS-{len(self.db) + 1}"
        self.db.append(self)


@contextmanager
def adapter():
    frappe = ModuleType("frappe")
    frappe.whitelist = lambda **kw: lambda fn: fn
    frappe.parse_json, frappe.as_json = json.loads, json.dumps
    frappe.session = SimpleNamespace(user="Reviewer")
    frappe.utils = ModuleType("frappe.utils")
    frappe.utils.nowdate = frappe.utils.now = lambda: TODAY
    frappe.utils.getdate = frappe.utils.escape_html = str
    frappe.utils.flt = lambda n: float(n or 0)
    frappe.model = ModuleType("frappe.model")
    frappe.model.document = ModuleType("frappe.model.document")
    frappe.model.document.Document = object
    frappe.documents, frappe.stock = [], []
    frappe.allowed = {"P", "W"}
    frappe.statuses = {"A", "Q", "R", "5K"}

    def throw(msg, *args):
        raise ValueError(msg)

    def new_doc(doctype):
        if doctype != "Inventory Count Session":
            raise AssertionError(doctype)
        return Draft(frappe.documents)

    def allowed(doctype, filters, **kwargs):
        pool = {"Warehouse": frappe.allowed, "Quality Status": frappe.statuses}[doctype]
        return pool.intersection(filters["name"][1])

    frappe.new_doc, frappe.throw = new_doc, throw
    frappe.get_list = frappe.get_all = allowed
    count = ModuleType(DT + "inventory_count_session.inventory_count_session")
    count._query_inventory_snapshot = lambda **kwargs: frappe.stock
    modules = {m.__name__: m for m in (frappe, frappe.utils, frappe.model, frappe.model.document, count)}
    with patch.dict(sys.modules, modules):
        session = read_module("inventory_campaign/doctype/inventory_session/inventory_session.py")
        sys.modules[DT + "inventory_session.inventory_session"] = session
        worker = read_module("api/review_drafts.py")
        api = read_module("api/count_review.py")
        yield frappe, worker, api


def selected():
    raw = [line("one", quantities=(8, 0, 0, 0), stock=[stock("W", "A", 4), stock("P", "5K", 8)])]
    raw[0]["uom"] = "PC"
    review = Review("C", raw, set())
    decision = cell_row("one", {"W": [5, 0, 0, 0], "P": [0, 0, 0, 3]}, 0, prepared=True)
    review.apply({"one": confirmed(decision)}, "Reviewer", TODAY)
    return review


class TestDraftGeneration(unittest.TestCase):
    def setUp(self):
        ctx = adapter()
        self.frappe, self.worker, self.api = ctx.__enter__()
        self.addCleanup(ctx.__exit__, None, None, None)
        self.parent = SimpleNamespace(name="C", company="Marsavco", branch="TEST")
        self.review = selected()
        self.frappe.stock.extend(dict(item_code="X", warehouse=w, quality_status=s, stock_balance=n,
                                      stock_uom="PC", ct_conversion_factor=2)
                                 for w, s, n in [("W", "A", 10), ("P", "5K", 20), ("P", "R", 30)])

    def generate(self, mode="session"):
        return self.worker.create_drafts(self.parent, self.review, TODAY, lambda *args, **kw: None, mode=mode)

    def test_partial_move_stock_roll_forward_and_evidence(self):
        self.assertEqual(self.api._summary(self.review)["by_status"], {"A": 1, "Q": 0, "R": 0, "5K": 1})
        self.assertEqual(self.generate(), {"S1": "ICS-1"})
        doc, = self.frappe.documents
        self.assertEqual((doc.docstatus, doc.source_inventory_session), (0, "S1"))
        self.assertEqual(doc.inventory_count_warehouses, [{"warehouse": "P"}, {"warehouse": "W"}])
        self.assertEqual({(d["warehouse"], d["quality_status"]): d["physical_count"] for d in doc.table_uawl},
                         {("W", "A"): 5.5, ("P", "5K"): 7.5})
        for d in doc.table_uawl:
            proof = json.loads(d["source_inventory_json"])
            self.assertEqual(proof["transfer_mode"], "campaign_review")
            source, = proof["sources"]
            self.assertEqual(source["quality_status"], d["quality_status"])
            self.assertEqual(source["warehouse_distribution"][d["quality_status"]], source["qty"])
            self.assertEqual(source["snapshot_row_id"], "one")
        ids, keys = history(doc.table_uawl)
        self.assertEqual(ids, {"one"})
        self.assertEqual(keys, {("X", "W", "A"), ("X", "P", "5K")})

    def test_three_tabs_group_multiple_sources_and_preserve_traceability(self):
        raw = [line("a1", "S1", "A"), line("a2", "S2", "A"),
               line("b1", "S1", "B"), line("b2", "S2", "B", quantities=(4, 0, 0, 0)),
               line("c1", "S1", "C"), line("c2", "S2", "D")]
        for row in raw:
            row["uom"] = "PC"
        self.review = Review("C", raw, set())
        self.review.apply({
            "a1": confirmed(choice("a1"), choice("a2", off=True)),
            "b1": confirmed(choice("b1", off=True), choice("b2", n=4)),
            "c1": confirmed(choice("c1")), "c2": confirmed(choice("c2")),
        }, "Reviewer", TODAY)
        self.frappe.stock = [dict(item_code=item, warehouse="W", quality_status="A", stock_balance=10,
                                  stock_uom="PC", ct_conversion_factor=1) for item in "ABCD"]
        self.assertEqual(self.api._summary(self.review, "tab")["sessions"], 3)
        self.assertEqual(self.generate("tab"), {"0": "ICS-1", "1": "ICS-2", "2": "ICS-3"})
        self.assertEqual([d.audit_review_tab for d in self.frappe.documents], ["Identical", "Different", "Unique"])
        unique = self.frappe.documents[2]
        self.assertIsNone(unique.source_inventory_session)
        sources = {json.loads(row["source_inventory_json"])["sources"][0]["inventory_session"]
                   for row in unique.table_uawl}
        self.assertEqual(sources, {"S1", "S2"})
        self.frappe.documents.clear()
        self.assertEqual(self.api._summary(self.review, "session")["sessions"], 2)
        self.assertEqual(self.generate("session"), {"S1": "ICS-1", "S2": "ICS-2"})
        self.assertEqual([d.source_inventory_session for d in self.frappe.documents], ["S1", "S2"])
        with self.assertRaisesRegex(ValueError, "Mode de génération"):
            self.generate("invalid")

    def test_negative_roll_forward_requires_recount(self):
        self.frappe.stock[1]["stock_balance"] = 1
        self.generate()
        detail = next(d for d in self.frappe.documents[0].table_uawl if d["warehouse"] == "P")
        self.assertEqual(detail["negative_stock"], 1)
        self.assertTrue(json.loads(detail["source_inventory_json"])["roll_forward"]["recount_required"])

    def test_denied_warehouse_or_missing_quality_status_prevents_insert(self):
        self.frappe.allowed.remove("P")
        with self.assertRaisesRegex(ValueError, "emplacements"):
            self.generate()
        self.frappe.allowed.add("P")
        self.frappe.statuses.remove("5K")
        with self.assertRaisesRegex(ValueError, "Statut qualité"):
            self.generate()
        self.assertFalse(self.frappe.documents)

    def test_duplicate_current_balance_and_wrong_uom_stop_insert(self):
        self.frappe.stock.append(self.frappe.stock[0])
        with self.assertRaisesRegex(ValueError, "Plusieurs soldes"):
            self.generate()
        self.frappe.stock.pop()
        self.frappe.stock[0]["stock_uom"] = "KG"
        with self.assertRaisesRegex(ValueError, "unité"):
            self.generate()
        self.assertFalse(self.frappe.documents)

    def test_stale_revision_and_legacy_post_are_refused(self):
        self.api._load = lambda *args, **kwargs: (self.parent, self.review)
        with self.assertRaisesRegex(ValueError, "changé"):
            self.api.save_review("C", "old", {})
        old = self.review.records["one"]["input"][:8]
        with self.assertRaisesRegex(ValueError, "répartition"):
            self.api.save_review("C", self.review.revision(), {"one": confirmed(old)})

    def test_load_query_filters_history_before_grouping(self):
        # Execute the read queries against a tiny local database. Only the
        # placeholder syntax and MariaDB JSON functions are adapted for SQLite.
        import sqlite3

        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.create_function("JSON_UNQUOTE", 1, lambda v: v)
        db.create_function("JSON_EXTRACT", 2, lambda v, p: json.loads(v or "{}").get(p[2:]))
        db.executescript("""
            CREATE TABLE `tabInventory Session`(name,campaign,docstatus,operator_name,operator_user,
                inventory_agent,server_ack_at,submitted_at,closed_at,creation);
            CREATE TABLE `tabInventory Session Item`(name,parent,parenttype,parentfield,docstatus,
                item_code,item_name,location_warehouse,uom,qty_usable,qty_damaged,qty_to_verify,
                qty_obsolete,last_scanned_at,system_stock_json,custom_review_decision_json);
            CREATE TABLE `tabInventory Count Session`(name,inventory_campaign,docstatus);
            CREATE TABLE `tabInventory Count Session Detail`(parent,parenttype,parentfield,idx,
                item_code,warehouse,quality_status,source_inventory_json);
            INSERT INTO `tabInventory Session` VALUES ('S1','C',1,NULL,NULL,NULL,NULL,NULL,NULL,'2026-07-01');
            INSERT INTO `tabInventory Count Session` VALUES ('D','C',0),('S','C',1),('V','C',2);
        """)
        insert = """INSERT INTO `tabInventory Session Item` VALUES
            (?,'S1','Inventory Session','items',1,'X','Test',?,'PC',1,0,0,0,NULL,?,?)"""
        evidence = [stock(w) for w in ["D", "S", "Z", "B", "H", "P", "V"]]
        for rid, wh, phase in [("generated", "Z", "Generated"), ("corrected", "H", "Corrected"),
                               ("excluded", "B", "Excluded"), ("alsoZ", "Z", None),
                               ("reserved", "X1", None), ("dup", "X2", None),
                               ("draft", "D", None), ("submitted", "S", None),
                               ("cancelled", "V", None), ("open", "W", None)]:
            rec = {"review_status": phase}
            if rid == "generated":
                rec["warehouses"] = [{"warehouse": "P", "applied_statuses": ["Q"]}]
            db.execute(insert, (rid, wh, json.dumps(evidence), json.dumps(rec) if phase else None))
        source = {"sources": [{"row_id": "reserved", "duplicate_row_ids": ["dup"]}]}
        for wh in ("D", "S", "V"):
            db.execute("""INSERT INTO `tabInventory Count Session Detail` VALUES
                (?,'Inventory Count Session','table_uawl',1,'X',?,'A',?)""",
                       (wh, wh, json.dumps(source if wh == "D" else {})))

        class Row(dict):
            __getattr__ = dict.__getitem__

        def select(query, args, as_dict):
            self.assertTrue(as_dict)
            if isinstance(args, dict):
                names = args["reserved"]
                query = query.replace("%(campaign)s", "?").replace("%(reserved)s", "(" + ",".join("?" * len(names)) + ")")
                args = (args["campaign"], *names)
            return [Row(r) for r in db.execute(query.replace("%s", "?"), args)]

        self.frappe.db = SimpleNamespace(sql=select)
        self.parent.docstatus = 0
        self.parent.check_permission = lambda perm: None
        self.frappe.get_doc = lambda *args: self.parent
        self.frappe.has_permission = lambda *args, **kw: True
        self.frappe.get_list = lambda *args, **kw: ["S1", "D", "S"]
        payload = self.api.load_review("C")
        self.assertEqual(set(payload["positions"]), {"open", "cancelled"})
        self.assertEqual([row[0] for row in payload["positions"]["open"]], ["V", "W"])
        self.assertEqual([len(tab) for tab in payload["data"]], [0, 0, 2])


    def test_review_actions_require_permission_on_each_source_session(self):
        self.api._load = lambda *args, **kwargs: (self.parent, self.review)
        self.frappe.get_doc = lambda doctype, name: SimpleNamespace(name=name)
        self.frappe.has_permission = lambda doctype, ptype, doc=None: not (
            doctype == "Inventory Session" and ptype == "write" and doc is not None
        )
        payload = self.api.load_review("C")
        self.assertFalse(payload["can_edit"])
        self.assertFalse(payload["can_generate"])
        self.frappe.has_permission = lambda *args, **kwargs: True
        payload = self.api.load_review("C")
        self.assertTrue(payload["can_edit"])
        self.assertTrue(payload["can_generate"])

    def test_generation_mode_is_saved_and_restored_for_campaign(self):
        self.api._load = lambda *args, **kwargs: (self.parent, self.review)
        self.parent.db_set = lambda field, value: setattr(self.parent, field, value)
        self.frappe.has_permission = lambda *args, **kwargs: True
        self.frappe.get_doc = lambda *args: self.parent
        self.assertEqual(self.api.load_review("C")["generation_mode"], "session")
        self.api.save_review("C", self.review.revision(), {}, generation_mode="tab")
        self.assertEqual(self.parent.audit_generation_mode, "tab")
        self.assertEqual(self.api.load_review("C")["generation_mode"], "tab")
        with self.assertRaisesRegex(ValueError, "Mode de génération"):
            self.api.save_review("C", self.review.revision(), {}, generation_mode="other")
        self.assertEqual(self.parent.audit_generation_mode, "tab")
        self.api.save_review("C", self.review.revision(), {}, generation_mode="session")
        self.assertEqual(self.api.load_review("C")["generation_mode"], "session")

    def test_validating_tab_is_atomic_and_cannot_be_reopened(self):
        from copy import deepcopy

        raw = [line("one", item="A"), line("two", "S2", item="B")]
        self.review = Review("C", raw, set())
        self.api._load = lambda *args, **kwargs: (self.parent, self.review)
        self.api._persist = lambda *args: None
        a = confirmed(cell_row("one", {"W": [5, 0, 0, 0]}))
        b = confirmed(cell_row("two", {"W": [5, 0, 0, 0]}))
        with self.assertRaisesRegex(ValueError, "Tous les groupes"):
            self.api.save_review("C", self.review.revision(), {"one": a})
        self.assertEqual(self.review.states, {})
        self.api.save_review("C", self.review.revision(), {"one": a, "two": b})
        self.assertEqual(self.review.states["one"][0], "Validated")
        altered = deepcopy(a)
        altered[0] = "Pending"
        with self.assertRaisesRegex(ValueError, "verrouillée"):
            self.api.save_review("C", self.review.revision(), {"one": altered})
        altered = deepcopy(a)
        altered[1][0][7] = "modification"
        with self.assertRaisesRegex(ValueError, "verrouillée"):
            self.api.save_review("C", self.review.revision(), {"one": altered})
        self.assertEqual(self.review.states["one"], a)

    def test_excluded_rows_remain_locked_after_validation(self):
        from copy import deepcopy

        raw = [line("one"), line("two", "S2")]
        self.review = Review("C", raw, set())
        self.api._load = lambda *args, **kwargs: (self.parent, self.review)
        self.api._persist = lambda *args: None
        state = confirmed(cell_row("one", {"W": [5, 0, 0, 0]}),
                          cell_row("two", {"W": [5, 0, 0, 0]}, off=True))
        self.api.save_review("C", self.review.revision(), {"one": state})
        changed = deepcopy(state)
        changed[1][0][1] = True
        changed[1][1][1] = False
        with self.assertRaisesRegex(ValueError, "verrouillée"):
            self.api.save_review("C", self.review.revision(), {"one": changed})

    def test_direct_bulk_approval_cannot_skip_multi_warehouse_confirmation(self):
        self.review = Review("C", list(self.review.raw.values()), set())
        self.api._load = lambda *args, **kwargs: (self.parent, self.review)
        unprepared = cell_row("one", {"W": [5, 0, 0, 0], "P": [0, 0, 0, 3]}, 0)
        with self.assertRaisesRegex(ValueError, "Préparez la répartition"):
            self.api.save_review("C", self.review.revision(), {"one": confirmed(unprepared)})
