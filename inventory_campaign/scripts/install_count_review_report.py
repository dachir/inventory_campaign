"""Install the delivered custom report, preserving existing access settings.

Run with bench --site SITE execute
inventory_campaign.scripts.install_count_review_report.execute
"""
from pathlib import Path

import frappe


def execute():
    name = "Inventory Cross-Session Duplicates"
    source = Path(__file__).resolve().parents[2] / "integration/count_review_0.1.0/report"
    existing = frappe.db.exists("Report", name)
    if existing:
        report = frappe.get_doc("Report", name)
        if (report.report_type, report.ref_doctype, report.is_standard) != (
            "Script Report", "Inventory Session", "No"
        ):
            frappe.throw("Report configuration differs; review it before installation.")
        backup = Path(frappe.get_site_path("private", "backups"))
        backup.mkdir(parents=True, exist_ok=True)
        from frappe.utils import now_datetime
        destination = backup / ("count-review-report-" + now_datetime().strftime("%Y%m%d%H%M%S%f") + ".json")
        destination.write_text(report.as_json(), encoding="utf-8")
    else:
        report = frappe.new_doc("Report")
        report.update({
            "report_name": name, "report_type": "Script Report",
            "ref_doctype": "Inventory Session", "is_standard": "No",
            "module": "Inventory Campaign",
        })
        for role in ("System Manager", "Stock Manager", "Inventory Campaign Manager"):
            if frappe.db.exists("Role", role):
                report.append("roles", {"role": role})
    report.report_script = (source / "inventory_cross_session_duplicates.py").read_text(encoding="utf-8")
    report.javascript = (source / "inventory_cross_session_duplicates.js").read_text(encoding="utf-8")
    report.set("filters", [{
        "fieldname": "inventory_campaign", "label": "Inventory Campaign",
        "fieldtype": "Link", "options": "Inventory Campaign", "mandatory": 1,
    }])
    report.save()
    return {"report": report.name, "created": not bool(existing)}
