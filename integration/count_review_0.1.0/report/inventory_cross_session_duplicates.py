# Inventory Cross-Session Duplicates — Custom Script Report (Is Standard = No)
# Filter required: inventory_campaign (Link / Inventory Campaign)
# Frappe safe_exec. Read-only. No imports and no writes.

campaign = filters.get("inventory_campaign")
if not campaign:
    frappe.throw("Select an Inventory Campaign before running this report.")

columns = [
    {"label": "Group", "fieldname": "group_number", "fieldtype": "Int", "width": 70},
    {"label": "Resolution", "fieldname": "resolution", "fieldtype": "Data", "width": 230},
    {"label": "Item Code", "fieldname": "item_code", "fieldtype": "Link", "options": "Item", "width": 140},
    {"label": "Item Name", "fieldname": "item_name", "fieldtype": "Data", "width": 235},
    {"label": "Warehouse", "fieldname": "warehouse", "fieldtype": "Link", "options": "Warehouse", "width": 165},
    {"label": "Lines in Group", "fieldname": "duplicate_count", "fieldtype": "Int", "width": 105},
    {"label": "Sessions", "fieldname": "session_count", "fieldtype": "Int", "width": 80},
    {"label": "Inventory Session", "fieldname": "inventory_session", "fieldtype": "Link", "options": "Inventory Session", "width": 180},
    {"label": "Row ID", "fieldname": "row_id", "fieldtype": "Data", "width": 140},
    {"label": "Agent", "fieldname": "agent", "fieldtype": "Data", "width": 145},
    {"label": "Counted At", "fieldname": "counted_at", "fieldtype": "Datetime", "width": 175},
    {"label": "Usable", "fieldname": "qty_usable", "fieldtype": "Float", "width": 90},
    {"label": "Damaged", "fieldname": "qty_damaged", "fieldtype": "Float", "width": 90},
    {"label": "Obsolete", "fieldname": "qty_obsolete", "fieldtype": "Float", "width": 90},
    {"label": "To Verify", "fieldname": "qty_to_verify", "fieldtype": "Float", "width": 95},
    {"label": "Total Counted", "fieldname": "total_qty", "fieldtype": "Float", "width": 115},
]

# Shared eligibility rules. The installed server checks permissions and history.
rows = frappe.call("inventory_campaign.api.count_review.duplicate_rows", campaign=campaign)

def number(value):
    if value is None or value == "":
        return 0.0
    try:
        return float(str(value).strip().replace(",", "."))
    except (ValueError, TypeError):
        return 0.0

# Python-side grouping also allows safe type normalization for qty_obsolete (Data).
groups = {}
for row in rows:
    key = (row.get("item_code"), row.get("warehouse"))
    if key not in groups:
        groups[key] = []
    quantities = [
        number(row.get("qty_usable")),
        number(row.get("qty_damaged")),
        number(row.get("qty_obsolete")),
        number(row.get("qty_to_verify")),
    ]
    groups[key].append({
        "item_code": row.get("item_code"),
        "item_name": row.get("item_name"),
        "warehouse": row.get("warehouse"),
        "inventory_session": row.get("inventory_session"),
        "row_id": row.get("row_id"),
        "agent": row.get("operator_name") or row.get("operator_user") or row.get("inventory_agent") or "",
        "counted_at": row.get("counted_at"),
        "qty_usable": quantities[0],
        "qty_damaged": quantities[1],
        "qty_obsolete": quantities[2],
        "qty_to_verify": quantities[3],
        "total_qty": quantities[0] + quantities[1] + quantities[2] + quantities[3],
        "breakdown": quantities,
    })

result = []
group_number = 0
for key in groups:
    group = groups[key]
    if len(group) < 2:
        continue
    group_number += 1
    session_names = []
    for row in group:
        if row["inventory_session"] not in session_names:
            session_names.append(row["inventory_session"])
    first_total = group[0]["total_qty"]
    same_total = True
    same_breakdown = True
    for row in group[1:]:
        if round(row["total_qty"], 6) != round(first_total, 6):
            same_total = False
        for i in range(4):
            if row["breakdown"][i] != group[0]["breakdown"][i]:
                same_breakdown = False
    if same_total and same_breakdown:
        resolution = "AUTO: identical quantities"
    elif same_total:
        resolution = "REVIEW: quality differs"
    else:
        resolution = "REVIEW: quantities differ"

    for row in group:
        result.append({
            "group_number": group_number,
            "resolution": resolution,
            "item_code": row["item_code"],
            "item_name": row["item_name"],
            "warehouse": row["warehouse"],
            "duplicate_count": len(group),
            "session_count": len(session_names),
            "inventory_session": row["inventory_session"],
            "row_id": row["row_id"],
            "agent": row["agent"],
            "counted_at": row["counted_at"],
            "qty_usable": row["qty_usable"],
            "qty_damaged": row["qty_damaged"],
            "qty_obsolete": row["qty_obsolete"],
            "qty_to_verify": row["qty_to_verify"],
            "total_qty": row["total_qty"],
        })

data = [columns, result]
