frappe.pages["inventory-count-auditing"].on_page_load = function (wrapper) {
    const page = frappe.ui.make_app_page({parent: wrapper, title: __("Inventory Count Auditing"), single_column: true});
    let current = null, frame = null, controls = null, request = 0, changing = false, visible = true;
    const campaign = page.add_field({
        fieldname: "campaign", label: __("Inventory Campaign"), fieldtype: "Link",
        options: "Inventory Campaign", reqd: 1,
        change: () => { if (!changing) select_campaign(campaign.get_value()); },
    });
    const area = $('<div class="inventory-auditing-content"></div>').appendTo(page.main);
    const status = $('<div class="text-muted" style="padding:24px 0"></div>').appendTo(area);
    const prompt = () => status.text(__("Select a campaign to open Inventory Count Auditing.")).show();
    prompt();

    function set_field(value) {
        changing = true;
        return Promise.resolve(campaign.set_value(value || "")).finally(() => { changing = false; });
    }
    function set_url(value) {
        const url = new URL(window.location.href);
        if (!url.pathname.endsWith('/inventory-count-auditing')) return;
        url.searchParams.delete('inventory_campaign');
        if (value) url.searchParams.set('campaign', value); else url.searchParams.delete('campaign');
        window.history.replaceState(window.history.state, '', url.toString());
    }
    function may_leave() { return !controls || controls.canLeave(); }
    function remove_frame() {
        if (frame) frame.remove();
        frame = null; controls = null; current = null;
    }
    function notify_close() {
        const callback = inventory_campaign.audit_on_close;
        inventory_campaign.audit_on_close = null;
        if (callback) callback();
    }
    async function select_campaign(name) {
        name = typeof name === 'string' ? name : '';
        if (name === current && frame) { ++request; frame.style.display = ''; status.hide(); await set_field(current); set_url(current); return; }
        if (!may_leave()) { await set_field(current); set_url(current); return; }
        const seq = ++request;
        if (!name) { remove_frame(); await set_field(''); set_url(''); prompt(); return; }
        if (frame) frame.style.display = 'none';
        status.text(__("Loading Inventory Count Auditing…")).show();
        set_url(name);
        try {
            const result = await frappe.call({method: 'inventory_campaign.api.count_review.load_review', args: {campaign: name}, type: 'POST'});
            if (seq !== request || !visible) return;
            if (result.exc || !result.message || result.message.campaign !== name) throw new Error('Invalid audit response');
            const payload = result.message;
            const next = document.createElement('iframe');
            next.title = __("Inventory Count Auditing");
            next.style.cssText = 'display:block;border:0;width:100%;height:calc(100vh - 160px);min-height:600px;background:white';
            next.onload = () => {
                if (seq !== request || !visible) { next.remove(); return; }
                try {
                    const rpc = async (method, args = {}) => {
                        const response = await frappe.call({method: 'inventory_campaign.api.count_review.' + method, args: {campaign: name, ...args}, type: 'POST'});
                        if (response.exc || !response.message) throw new Error('Incomplete audit response');
                        return response.message;
                    };
                    const instance = next.contentWindow.mountReview(payload, rpc, () => {
                        ++request; remove_frame(); set_field(''); set_url(''); prompt(); notify_close();
                    });
                    if (frame) frame.remove();
                    frame = next; controls = instance; current = name;
                    set_field(name); set_url(name); status.hide(); next.focus();
                } catch (error) {
                    next.remove(); status.text(__("Unable to open the audit. Select the campaign to retry.")).show();
                    if (frame) frame.style.display = '';
                    set_field(current); set_url(current); console.error(error);
                }
            };
            next.src = '/assets/inventory_campaign/review/index.html?v=033';
            area.append(next);
        } catch (error) {
            if (seq !== request) return;
            if (frame) frame.style.display = '';
            await set_field(current); set_url(current);
            status.text(__("Unable to open the audit. Select the campaign to retry.")).show();
            console.error(error);
        }
    }
    wrapper.audit_request_campaign = select_campaign;
    wrapper.audit_show = () => { visible = true; };
    $(wrapper).on('hide', () => {
        if (!may_leave()) {
            setTimeout(() => frappe.set_route('inventory-count-auditing', {campaign: current}), 0);
            return;
        }
        visible = false; ++request; remove_frame(); set_field(''); prompt(); notify_close();
    });
    window.addEventListener('beforeunload', e => {
        if (visible && controls && (controls.isDirty() || controls.isBusy())) { e.preventDefault(); e.returnValue = ''; }
    });
};

frappe.pages["inventory-count-auditing"].on_page_show = function (wrapper) {
    wrapper.audit_show();
    const options = frappe.route_options || {};
    const name = options.campaign || options.inventory_campaign;
    delete options.campaign; delete options.inventory_campaign;
    if (typeof name === 'string' && name) wrapper.audit_request_campaign(name);
};
