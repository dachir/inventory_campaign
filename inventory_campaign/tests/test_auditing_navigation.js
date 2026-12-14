/* Run with node; mock Desk and RPC without accessing inventory data. */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '../inventory_campaign/page/inventory_count_auditing/inventory_count_auditing.js'), 'utf8');
const pending = new Map(), frames = [], calls = [];
let value = '', change, status = '', deny = false, hide, url = 'https://test/app/inventory-count-auditing';
const field = {get_value: () => value, set_value: async v => { value = v; if (change) change(); }};
const wrapper = {};
const area = {append(frame) {frames.push(frame); return this;}};
const statusNode = {appendTo() {return this;}, text(v) {status = v;return this;}, show() {return this;}, hide() {status='';return this;}};
const $ = x => {
    if (x === wrapper) return {on: (_, fn) => {hide = fn;}};
    if (x.includes('inventory-auditing-content')) return {appendTo: () => area};
    return statusNode;
};
const frappe = {
    pages: {'inventory-count-auditing': {}}, route_options: {},
    ui: {make_app_page: () => ({main: {}, add_field: f => {change=f.change;return field;}})},
    call: ({method,args}) => {
        calls.push([method,args.campaign]);
        if (!method.endsWith('load_review')) return Promise.resolve({message:{ok:true}});
        return new Promise((resolve,reject) => pending.set(args.campaign,{resolve,reject}));
    }, set_route() {},
};
const context = {frappe, $, __: x => x, URL, console: {error() {}}, setTimeout, inventory_campaign: {},
    document: {createElement: () => {
        const f={style:{}, remove(){this.removed=true;}, focus(){}, contentWindow:{mountReview:(payload,rpc)=>{
            f.payload=payload;f.rpc=rpc;return {canLeave:()=>!deny,isDirty:()=>deny,isBusy:()=>false};
        }}};return f;
    }},
    window: {location:{get href(){return url;}}, history:{state:null,replaceState(_a,_b,v){url=v;}}, addEventListener(){}},
};
vm.runInNewContext(source,context);
const tick = () => new Promise(r => setImmediate(r));
async function open(name) {
    const p=wrapper.audit_request_campaign(name); await tick();
    pending.get(name).resolve({message:{campaign:name}}); await p;
    frames.at(-1).onload(); await tick();
}
(async () => {
    frappe.pages['inventory-count-auditing'].on_page_load(wrapper);
    assert(status.includes('Select a campaign'));
    await open('A'); assert.equal(value,'A'); assert(url.includes('campaign=A'));
    deny=true; await wrapper.audit_request_campaign('B'); assert.equal(value,'A'); assert(url.includes('campaign=A')); assert(!pending.has('B'));
    deny=false;
    const abandoned=wrapper.audit_request_campaign('X'); await tick();
    await wrapper.audit_request_campaign('A');
    pending.get('X').resolve({message:{campaign:'X'}}); await abandoned;
    assert.equal(value,'A'); assert(url.includes('campaign=A')); assert.equal(frames.at(-1).payload.campaign,'A');
    const b=wrapper.audit_request_campaign('B'); await tick();
    const c=wrapper.audit_request_campaign('C'); await tick();
    pending.get('C').resolve({message:{campaign:'C'}}); await c; frames.at(-1).onload(); await tick();
    pending.get('B').resolve({message:{campaign:'B'}}); await b;
    assert.equal(value,'C'); assert(url.includes('campaign=C')); assert.equal(frames.at(-1).payload.campaign,'C');
    await frames.at(-1).rpc('save_review',{}); assert.equal(calls.at(-1)[1],'C');
    const failed=wrapper.audit_request_campaign('D'); await tick(); pending.get('D').reject(new Error('expected')); await failed;
    assert.equal(value,'C'); assert(url.includes('campaign=C')); assert(status.includes('retry'));
    frappe.route_options={inventory_campaign:'E'};
    frappe.pages['inventory-count-auditing'].on_page_show(wrapper); await tick();
    pending.get('E').resolve({message:{campaign:'E'}}); await tick(); frames.at(-1).onload(); await tick();
    assert.equal(value,'E'); assert(url.includes('campaign=E')); assert.equal(frames.at(-1).payload.campaign,'E');
    deny=true; hide(); assert.equal(frames.at(-1).removed,undefined);
    console.log('Navigation: sélection, refus, réponses tardives, identité RPC et erreur vérifiées.');
})().catch(e=>{console.error(e);process.exitCode=1});
