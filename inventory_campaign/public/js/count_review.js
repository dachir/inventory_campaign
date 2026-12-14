// Preserve the public entry point while routing all entry points to the Desk page.
frappe.provide("inventory_campaign");

inventory_campaign.open_review = function (campaign, on_close) {
    if (!campaign) return frappe.msgprint(__("Sélectionnez une campagne."));
    if (on_close) inventory_campaign.audit_on_close = on_close;
    const wrapper = frappe.pages["inventory-count-auditing"];
    if (wrapper && wrapper.audit_request_campaign && frappe.get_route()[0] === "inventory-count-auditing") {
        return wrapper.audit_request_campaign(campaign);
    }
    return frappe.set_route("inventory-count-auditing", {campaign});
};
