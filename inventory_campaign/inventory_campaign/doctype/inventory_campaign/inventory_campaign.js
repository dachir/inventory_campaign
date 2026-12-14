frappe.ui.form.on("Inventory Campaign", {
    refresh(frm) {
        if (frm.is_new() || frm.doc.docstatus === 2) return;
        frm.add_custom_button(__("Inventory Count Auditing"), () => {
            if (frm.is_dirty()) return frappe.msgprint(__("Enregistrez la campagne avant la revue."));
            frappe.require("/assets/inventory_campaign/js/count_review.js", () => {
                inventory_campaign.open_review(frm.doc.name);
            });
        });
    },
});
