// JavaScript field of the same custom Script Report.
// Alternates group background colors without altering the source sessions.
frappe.query_reports["Inventory Cross-Session Duplicates"] = {
    onload(report) {
        report.page.add_inner_button(__("Inventory Count Auditing"), () => {
            const campaign = report.get_filter_value("inventory_campaign");
            if (!campaign) return frappe.msgprint(__("Sélectionnez une campagne."));
            frappe.require("/assets/inventory_campaign/js/count_review.js", () => {
                inventory_campaign.open_review(campaign, () => report.refresh());
            });
        });
    },
    filters: [
        {
            fieldname: "inventory_campaign",
            label: __("Inventory Campaign"),
            fieldtype: "Link",
            options: "Inventory Campaign",
            reqd: 1,
        }
    ],
    formatter(value, row, column, data, default_formatter) {
        const formatted = default_formatter(value, row, column, data);
        if (!data || !data.group_number) return formatted;
        const background = Number(data.group_number) % 2 === 0 ? "#EAF3FF" : "#FFF3E5";
        const is_review = String(data.resolution || "").startsWith("REVIEW");
        const color = is_review && column.fieldname === "resolution" ? "#9C5700" : "inherit";
        return `<div style="background:${background};color:${color};` +
            `padding:7px 5px;margin:-7px -5px;min-height:32px;">${formatted}</div>`;
    },
};
