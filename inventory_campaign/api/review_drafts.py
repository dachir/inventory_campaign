"""Translate a fully validated campaign into drafts, using the original stock engine."""
from __future__ import annotations

import frappe

from inventory_campaign.inventory_campaign.doctype.inventory_count_session.inventory_count_session import (
    _query_inventory_snapshot,
)
from inventory_campaign.inventory_campaign.doctype.inventory_session.inventory_session import (
    _insert_count_draft, _roll_forward_detail,
)
from inventory_campaign.utils.count_review import check


def _entry(line, current, cache, target_date):
    item, wh, status = line["key"]
    record = line["decision"]
    sid, rid = record["source_inventory_session"], record["source_row_id"]
    match = None
    if record["matched_warehouse"]:
        match = {"warehouse": record["matched_warehouse"], "status": record["matched_status"],
                 "qty": record["matched_qty"]}
    source = {
        "inventory_session": sid, "row_id": rid, "duplicate_row_ids": line["others"],
        "component": "review_" + status, "qty": line["after"],
        "warehouse": wh, "quality_status": status, "review_version": record["version"],
        "warehouse_distribution": next((part["choice"] for part in record.get("warehouses", [])
                                        if part["warehouse"] == wh), None),
        "snapshot_row_id": line["snapshot_id"],
        "snapshot_date": str(line["snapshot_date"]) if line["snapshot_date"] else None,
        "physical_total_qty": record["corrected_qty"], "match_type": record["match_type"],
        "matched_system": match, "reviewed_by": record["reviewed_by"],
        "reviewed_at": record["reviewed_at"], "original_qty": record["original_qty"],
        "final_distribution": record["final_distribution"], "comments": record["comments"],
    }
    occurrences = [{"warehouse": wh, "status": status, "qty": line["before"],
                    "source_row_ids": [line.get("snapshot_id") or rid], "consumed_by_matching": bool(
                        match and wh == match["warehouse"] and status == match["status"]
                    )}] if line["before"] else []
    detail, _, _ = _roll_forward_detail(
        line["key"], {"qty": line["after"], "sources": [source]},
        {"qty": line["before"], "occurrences": occurrences}, current, cache, sid,
        line["date"], target_date, tolerance=0.0000001,
    )
    if line["uom"] and line["uom"] != detail["stock_uom"]:
        frappe.throw("L’unité mobile diffère de l’unité de stock. Vérifiez l’article " + frappe.utils.escape_html(item))
    return {"warehouse": wh, "detail_values": detail}


def create_drafts(parent, review, target_date, report):
    plan = review.plan()
    required = {line["key"] for lines in plan.values() for line in lines}
    warehouses = sorted({key[1] for key in required})
    valid = set(frappe.get_list("Warehouse", filters={"name": ["in", warehouses], "is_group": 0,
                "company": parent.company, "branch": parent.branch, "disabled": 0},
                pluck="name", limit_page_length=0))
    check(set(warehouses) == valid, "Vérifiez les droits, la société et la succursale des emplacements.")
    statuses = sorted({key[2] for key in required})
    configured = set(frappe.get_all("Quality Status", filters={"name": ["in", statuses]},
                                    pluck="name", limit_page_length=0))
    check(set(statuses) == configured, "Statut qualité manquant dans ERPNext. Vérifiez A, Q, R et 5K.")
    current = {}
    # One snapshot for the whole job, including locations of confirmed moves.
    for row in _query_inventory_snapshot(company=parent.company, branch=parent.branch,
                                         inventory_date=target_date, warehouses=warehouses):
        key = (row["item_code"], row["warehouse"], row.get("quality_status") or "A")
        if key in required:
            check(key not in current, "Plusieurs soldes ERPNext pour la même clé de stock.")
            current[key] = row
    documents, cache = {}, {}
    for index, (sid, lines) in enumerate(sorted(plan.items()), 1):
        entries = [_entry(line, current.get(line["key"]), cache, target_date) for line in lines]
        doc = _insert_count_draft(parent.name, parent.branch, target_date, sid, entries, "campaign_review")
        check(doc.docstatus == 0, "Le comptage généré doit rester en brouillon.")
        documents[sid] = doc.name
        if index % 10 == 0:
            report("running", completed=index, total=len(plan))
    return documents
