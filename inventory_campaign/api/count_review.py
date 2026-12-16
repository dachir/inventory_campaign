"""Campaign review. Whitelisted entry points always rebuild the scope under the caller."""
from __future__ import annotations

import json
import uuid
from functools import wraps

import frappe
from frappe.utils import now, nowdate

from inventory_campaign.utils.count_review import Review, check, digest, history

SESSION = "Inventory Session"
COUNT = "Inventory Count Session"
CAMPAIGN = "Inventory Campaign"
PUBLIC = "inventory_campaign.api.count_review"


def _validate_request(fn):
    @wraps(fn)
    def checked(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except (ValueError, KeyError, TypeError, IndexError) as error:
            if type(error) is ValueError and str(error).endswith("."):
                frappe.throw(frappe.utils.escape_html(str(error)))
            frappe.throw("Données de revue invalides. Vérifiez les quantités et le JSON des lignes.")
    return checked


def _require(doctype, permission, document=None):
    if not frappe.has_permission(doctype, ptype=permission, doc=document):
        frappe.throw("Accès insuffisant à " + doctype, frappe.PermissionError)


def lock_campaign(campaign):
    """Serialize generation, saves, and older Count Session writers."""
    if not frappe.db.sql("SELECT name FROM `tabInventory Campaign` WHERE name=%s FOR UPDATE", (campaign,)):
        frappe.throw("Campagne introuvable.")


def _all_visible(doctype, filters, names):
    allowed = set(frappe.get_list(doctype, filters=filters, pluck="name", limit_page_length=0))
    if not names.issubset(allowed):
        frappe.throw("Accès incomplet à la campagne. Revue partielle interdite.", frappe.PermissionError)


def _load(campaign, *, write=False, generate=False):
    if not isinstance(campaign, str) or not campaign:
        frappe.throw("Sélectionnez une campagne.")
    if write:
        lock_campaign(campaign)
    parent = frappe.get_doc(CAMPAIGN, campaign)
    parent.check_permission("write" if write else "read")
    if parent.docstatus == 2:
        frappe.throw("Campagne annulée.")
    _require(SESSION, "read")
    _require(COUNT, "read")
    if write:
        _require(SESSION, "write")
    if generate:
        _require(COUNT, "create")
        if not parent.company or not parent.branch:
            frappe.throw("Société et succursale requises pour la génération.")
    lock = " FOR UPDATE" if write else ""
    prior = frappe.db.sql("""
        SELECT c.name, d.item_code, d.warehouse, d.quality_status, d.source_inventory_json
        FROM `tabInventory Count Session` c
        JOIN `tabInventory Count Session Detail` d ON d.parent=c.name
         AND d.parenttype='Inventory Count Session' AND d.parentfield='table_uawl'
        WHERE c.inventory_campaign=%s AND c.docstatus IN (0,1)
        ORDER BY c.name, d.idx
    """ + lock, (campaign,), as_dict=True)
    _all_visible(COUNT, {"inventory_campaign": campaign, "docstatus": ["<", 2]}, {c.name for c in prior})
    reserved, consumed = history(prior)
    # A corrected or generated row may no longer have an active draft. Keep
    # its warehouse out of the review, including other rows' stock snapshots.
    terminal = frappe.db.sql("""
        SELECT i.item_code, TRIM(i.location_warehouse) AS warehouse,
               i.custom_review_decision_json AS decision
        FROM `tabInventory Session` s JOIN `tabInventory Session Item` i ON i.parent=s.name
        WHERE s.campaign=%s AND s.docstatus=1 AND i.parenttype='Inventory Session'
          AND i.parentfield='items' AND JSON_UNQUOTE(JSON_EXTRACT(
          NULLIF(i.custom_review_decision_json,''),'$.review_status')) IN ('Generated','Corrected','Excluded')
    """ + lock, (campaign,), as_dict=True)
    for row in terminal:
        rec = frappe.parse_json(row.decision)
        consumed.add((row.item_code, row.warehouse, "A"))
        if rec.get("decision") == "Exclude":
            continue
        if rec.get("match_type") == "MOVED" and rec.get("matched_warehouse"):
            consumed.add((row.item_code, rec["matched_warehouse"], rec.get("matched_status") or "A"))
        for entry in rec.get("warehouses") or []:
            for status in entry.get("applied_statuses") or []:
                consumed.add((row.item_code, entry["warehouse"], status))
    params = {"campaign": campaign}
    skip = ""
    if reserved:
        skip = " AND i.name NOT IN %(reserved)s "
        params["reserved"] = tuple(sorted(reserved))
    if terminal:
        skip += """ AND NOT EXISTS (
            SELECT 1 FROM `tabInventory Session` hs
            JOIN `tabInventory Session Item` hi ON hi.parent=hs.name
            WHERE hs.campaign=s.campaign AND hs.docstatus=1
              AND hi.parenttype='Inventory Session' AND hi.parentfield='items'
              AND hi.item_code=i.item_code AND TRIM(hi.location_warehouse)=TRIM(i.location_warehouse)
              AND JSON_UNQUOTE(JSON_EXTRACT(NULLIF(hi.custom_review_decision_json,''),'$.review_status'))
                  IN ('Generated','Corrected','Excluded')
        ) """
    # Filter IDs AND target keys before assigning tabs. Pending approvals are
    # restored until the entire campaign batch is actually generated.
    rows = frappe.db.sql("""
        SELECT i.name AS row_id, i.docstatus AS source_status, i.item_code, i.item_name, TRIM(i.location_warehouse) AS warehouse,
            i.uom, i.qty_usable, i.qty_damaged, i.qty_to_verify, i.qty_obsolete,
            i.last_scanned_at AS counted_at, i.system_stock_json, i.custom_review_decision_json,
            s.name AS inventory_session, s.operator_name, s.operator_user, s.inventory_agent,
            DATE(COALESCE(s.server_ack_at,s.submitted_at,s.closed_at,s.creation)) AS historical_date
        FROM `tabInventory Session` s JOIN `tabInventory Session Item` i
          ON i.parent=s.name AND i.parenttype='Inventory Session' AND i.parentfield='items'
        WHERE s.campaign=%(campaign)s AND s.docstatus=1
          AND COALESCE(TRIM(i.item_code),'')<>'' AND COALESCE(TRIM(i.location_warehouse),'')<>''
          AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(NULLIF(i.custom_review_decision_json,''),'$.review_status')),'')
              NOT IN ('Generated','Excluded','Corrected')
          AND NOT EXISTS (
            SELECT 1 FROM `tabInventory Count Session` c
            JOIN `tabInventory Count Session Detail` d ON d.parent=c.name
             AND d.parenttype='Inventory Count Session' AND d.parentfield='table_uawl'
            WHERE c.inventory_campaign=s.campaign AND c.docstatus IN (0,1)
              AND d.item_code=i.item_code AND TRIM(d.warehouse)=TRIM(i.location_warehouse)
          )
    """ + skip + " ORDER BY i.item_code, warehouse, s.name, i.name" + lock, params, as_dict=True)
    check(all(r.source_status == 1 for r in rows), "Statut de ligne incohérent avec la session soumise.")
    names = {r.inventory_session for r in rows}
    _all_visible(SESSION, {"campaign": campaign, "docstatus": 1}, names)
    review = Review(campaign, rows, consumed)
    review.base = digest([review.base, parent.company, parent.branch])
    return parent, review


def _assert_version(review, revision):
    if not revision or revision != review.revision():
        frappe.throw("La revue a changé depuis son ouverture. Fermez et rechargez la campagne.")


def _persist(review, records):
    """Write only the dedicated review field on submitted children, in bounded batches."""
    if not records:
        return
    timestamp = now()
    user = frappe.session.user
    names = sorted({review.raw[rid]["inventory_session"] for rid in records})
    # Per-document checks also enforce shares and custom permission hooks.
    for name in names:
        _require(SESSION, "write", frappe.get_doc(SESSION, name))
    ids = list(records)
    for start in range(0, len(ids), 100):
        batch = ids[start:start + 100]
        params = []
        for rid in batch:
            params.extend([rid, json.dumps(records[rid], ensure_ascii=False, separators=(",", ":"))])
        cases = " ".join(["WHEN %s THEN %s"] * len(batch))
        frappe.db.sql("""
            UPDATE `tabInventory Session Item`
               SET custom_review_decision_json = CASE name """ + cases + """ END,
                   modified=%s, modified_by=%s
             WHERE parenttype='Inventory Session' AND parentfield='items' AND docstatus=1 AND name IN %s
        """, params + [timestamp, user, tuple(batch)])
    frappe.db.sql("""
        UPDATE `tabInventory Session` SET modified=%s, modified_by=%s
        WHERE campaign=%s AND docstatus=1 AND name IN %s
    """, (timestamp, user, review.campaign, tuple(names)))
    for name in names:
        frappe.clear_document_cache(SESSION, name)


@frappe.whitelist()
@_validate_request
def load_review(campaign):
    parent, review = _load(campaign)
    sessions = {row["inventory_session"] for row in review.raw.values()}
    can_edit = bool(frappe.has_permission(CAMPAIGN, ptype="write", doc=parent)
                    and frappe.has_permission(SESSION, ptype="write")
                    and all(frappe.has_permission(SESSION, ptype="write", doc=frappe.get_doc(SESSION, name))
                            for name in sessions))
    mode = getattr(parent, "audit_generation_mode", None) or "session"
    return {"campaign": campaign, "branch": parent.branch, "data": review.data, "states": review.states,
            "generation_mode": mode if mode in ("session", "tab") else "session",
            "quality_version": 2, "positions": review.positions, "can_edit": can_edit,
            "revision": review.revision(), "can_generate": bool(can_edit and frappe.has_permission(COUNT, ptype="create"))}


@frappe.whitelist(methods=["POST"])
@_validate_request
def export_review_excel(campaign, rows):
    """Export the caller's current view without saving its decisions."""
    import base64
    from frappe.utils.xlsxutils import make_xlsx

    _load(campaign)
    values = frappe.parse_json(rows) if isinstance(rows, str) else rows
    check(isinstance(values, list) and 1 <= len(values) <= 50001,
          "Nombre de lignes à exporter incorrect.")
    check(all(isinstance(row, list) and len(row) == 20 and
              all(value is None or type(value) in (str, int, float) for value in row) and
              all(not isinstance(value, str) or len(value) <= 32000 for value in row)
              for row in values), "Données d’export invalides.")
    content = make_xlsx(values, "Audit").getvalue()
    return {"xlsx": base64.b64encode(content).decode("ascii")}


@frappe.whitelist()
@_validate_request
def duplicate_rows(campaign):
    """Read-only data for the existing non-standard Script Report."""
    _, review = _load(campaign)
    return [dict(row_id=row.row_id, inventory_session=row.inventory_session, item_code=item,
                 item_name=row.item_name, warehouse=wh, qty_usable=q[0], qty_damaged=q[1],
                 qty_to_verify=q[2], qty_obsolete=q[3], counted_at=row.counted_at,
                 operator_name=row.operator_name, operator_user=row.operator_user,
                 inventory_agent=row.inventory_agent)
            for key, (tab, item, wh, lines) in review.groups.items()
            if tab != 2 and review.states.get(key, [None])[0] != "Validated"
            for rid, _, q, *_ in lines for row in [review.raw[rid]]]


def _complete_origin(prior, current):
    """The only permitted change after validation is filling one missing origin."""
    if current[0] != "Validated" or len(current[1]) != len(prior[1]):
        return False
    changed = 0
    for old, new in zip(prior[1], current[1], strict=True):
        if old == new:
            continue
        if (len(old) != 9 or old[1] or old[4] is not None or type(new[4]) is not int
                or old[:4] != new[:4] or old[5:] != new[5:]):
            return False
        changed += 1
    return changed == 1


@frappe.whitelist(methods=["POST"])
@_validate_request
def save_review(campaign, revision, changes, generation_mode=None):
    parent, review = _load(campaign, write=True)
    _assert_version(review, revision)
    check(generation_mode is None or generation_mode in ("session", "tab"), "Mode de génération inconnu.")
    values = frappe.parse_json(changes) if isinstance(changes, str) else changes
    check(isinstance(values, dict) and all(
        isinstance(state, list) and len(state) == 2 and isinstance(state[1], list)
        and all(isinstance(row, list) and len(row) == 9 for row in state[1])
        for state in values.values()), "Rechargez la revue pour utiliser la répartition par emplacement.")
    check(not set(values).difference(review.groups), "Actualisez les groupes de la campagne.")
    # Quantities, allocations and exclusions stay locked, even during origin completion.
    completed = set()
    for key, state in values.items():
        prior = review.states.get(key)
        if prior and prior[0] == "Validated" and state != prior:
            check(_complete_origin(prior, state), "Cet onglet contient une décision validée et verrouillée.")
            completed.add(key)
    values = {key: state for key, state in values.items()
              if key in completed or review.states.get(key, [None])[0] != "Validated"}
    # Validation is atomic for all groups in each affected tab, even when the
    # client displays only one page or applies a filter.
    tabs_to_validate = {review.groups[key][0] for key, state in values.items()
                        if state[0] == "Validated" and
                        review.states.get(key, [None])[0] != "Validated"}
    for tab in tabs_to_validate:
        check(all(values.get(key, review.states.get(key, [None]))[0] == "Validated"
                  for key, group in review.groups.items() if group[0] == tab),
              "Tous les groupes de l’onglet doivent être prêts avant validation.")
    # Review.apply recomputes the four totals from the warehouse cells. No
    # separate manual preparation is required by the tab validation action.
    records, _ = review.apply(values, frappe.session.user, now())
    _persist(review, records)
    if generation_mode is not None and generation_mode != (getattr(parent, "audit_generation_mode", None) or "session"):
        parent.db_set("audit_generation_mode", generation_mode)
    return {"revision": review.revision(), "saved": len(records)}


def _summary(review, mode="session"):
    from inventory_campaign.api.review_drafts import generation_plan
    plan = generation_plan(review, mode)
    rows = [row for parts in plan.values() for row in parts]
    return {"sessions": len(plan), "details": len(rows), "retained": len(review.groups),
            "excluded": len(review.raw) - len(review.groups),
            "moves": sum(r["match_type"] == "MOVED" and r["decision"] == "Keep"
                         for r in review.records.values()),
            "by_status": {s: sum(r["key"][2] == s for r in rows) for s in ("A", "Q", "R", "5K")},
            "target_date": str(nowdate())}


@frappe.whitelist(methods=["POST"])
@_validate_request
def preview_generation(campaign, revision, mode="session"):
    _, review = _load(campaign, generate=True)
    _assert_version(review, revision)
    return _summary(review, mode)


def _status_key(ticket):
    return "inventory-review:" + digest([frappe.session.user, ticket])


@frappe.whitelist(methods=["POST"])
@_validate_request
def generate(campaign, revision, target_date, mode="session"):
    _, review = _load(campaign, write=True, generate=True)
    _assert_version(review, revision)
    check(target_date == _summary(review, mode)["target_date"], "La date a changé. Relancez l’aperçu.")
    ticket = uuid.uuid4().hex
    frappe.enqueue(PUBLIC + ".run_generation", queue="long", timeout=3600,
                   enqueue_after_commit=True, campaign=campaign, revision=revision,
                   target_date=target_date, ticket=ticket, actor=frappe.session.user, mode=mode)
    return {"ticket": ticket}


@frappe.whitelist()
@_validate_request
def generation_status(ticket, campaign=None):
    return frappe.cache().get_value(_status_key(ticket)) or {"state": "waiting"}


def run_generation(campaign, revision, target_date, ticket, actor, mode="session"):
    """Worker only. The transaction covers all Draft inserts and the terminal decision markers."""
    check(actor == frappe.session.user, "Utilisateur de génération incorrect.")
    cache_key = _status_key(ticket)

    def report(state, **details):
        frappe.cache().set_value(cache_key, {"state": state, **details}, expires_in_sec=86400)

    try:
        report("running", completed=0)
        parent, review = _load(campaign, write=True, generate=True)
        _assert_version(review, revision)
        check(str(nowdate()) == target_date, "Date cible dépassée.")
        from inventory_campaign.api.review_drafts import create_drafts
        documents = create_drafts(parent, review, target_date, report, mode=mode)
        timestamp = now()
        for key, (tab, _, _, lines) in review.groups.items():
            kept = next(line for line in lines if review.records[line[0]]["decision"] == "Keep")
            document_key = str(tab) if mode == "tab" else kept[1]
            for line in lines:
                rec = review.records[line[0]]
                rec.update(review_status="Generated" if rec["decision"] == "Keep" else "Excluded",
                           inventory_count_session=documents[document_key], generated_by=actor, generated_at=timestamp)
        _persist(review, review.records)
        frappe.db.after_commit.add(lambda: report("done", documents=documents))
    except Exception:
        report("failed")
        raise


def guard_legacy_generation(source, selected):
    """Do not let the older session actions replay a campaign review."""
    lock_campaign(source.campaign)
    # Other sites in this bench may not have received the review schema yet.
    if not frappe.db.has_column("Inventory Session Item", "custom_review_decision_json"):
        return
    rows = frappe.db.sql("""
        SELECT i.item_code, TRIM(i.location_warehouse) AS warehouse,
               i.parent, i.custom_review_decision_json AS decision
        FROM `tabInventory Session` s JOIN `tabInventory Session Item` i ON i.parent=s.name
        WHERE s.campaign=%s AND s.docstatus=1 AND i.parenttype='Inventory Session'
          AND i.parentfield='items' AND COALESCE(i.custom_review_decision_json,'')<>''
        FOR UPDATE
    """, (source.campaign,), as_dict=True)
    targets = {(r["item_code"], r["warehouse"]) for r in selected}
    for row in rows:
        record = frappe.parse_json(row.decision)
        if (row.parent == source.name or (row.item_code, row.warehouse) in targets
                or (row.item_code, record.get("matched_warehouse")) in targets
                or any((row.item_code, w["warehouse"]) in targets and w.get("applied_statuses")
                       for w in record.get("warehouses") or [])):
            frappe.throw("Ces données font déjà partie de la revue de campagne. Utilisez cette revue.")
