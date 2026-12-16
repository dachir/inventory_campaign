'use strict';

window.mountReview = function (payload, rpc, closeReview) {
  const {
    data,
    campaign
  } = payload;
  const $ = s => document.querySelector(s),
    all = s => [...document.querySelectorAll(s)],
    dlg = $('#dialog');
  const paths = {
    more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
    pane: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 4v16M7 9h3M7 13h3"/>',
    braces: '<path d="M9 3C3 3 9 12 3 12c6 0 0 9 6 9M15 3c6 0 0 9 6 9-6 0 0 9-6 9"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M5 16H4a2 2 0 0 1-2-2V5a3 3 0 0 1 3-3h9a2 2 0 0 1 2 2v1"/>',
    scale: '<path d="M12 3v17m-5 1h10M3 6l9-2 9 2M5 6l-4 9h8L5 6zm14 0-4 9h8l-4-9zM1 15q4 5 8 0m6 0q4 5 8 0"/>',
    box: '<path d="M12 2l10 5.5v10L12 23 2 17.5v-10L12 2zm0 21V12L2 7m10 5 10-5M7 5l10 5"/>',
    stack: '<path d="M12 2L2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
    search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
    filter: '<path d="M3 4h18l-7 9v6l-4 2v-8L3 4Z"/>',
    left: '<path d="m15 6-6 6 6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1-1.5 2.5m0 3h.01"/>',
    reset: '<path d="M3 4v6h6M3.5 10a9 9 0 1 1 1.2 7"/>',
    save: '<path d="M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 0v6h9V3m-9 18v-8h10v8"/>',
    lock: '<rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/>',
    edit: '<path d="m3 21 5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16zM14 6l4 4"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    ok: '<circle cx="12" cy="12" r="10"/><path d="m7.5 12 3 3 6-6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    play: '<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4Z"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    send: '<path d="m3 11 18-8-8 18-2-8zm8 2L21 3"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 11v6m0-10v.2"/>'
  };
  const icon = (k, cl = '') => k ? '<svg aria-hidden="true" class="' + cl + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + paths[k] + '</svg>' : '';
  const esc = x => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const sum = a => Math.round(a.reduce((x, y) => x + y, 0) * 1e6) / 1e6,
    keep = g => g.rows.filter(r => !r.off);
  // Each group has a stable pseudo-random default, so reopening the file does not change the choices.
  const initial = items => items.map(([id], j) => ({
    j,
    n: [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261)
  })).sort((a, b) => a.n - b.n)[0].j;
  const statuses = ['A', 'Q', 'R', '5K'];
  const round = x => Math.round(x * 1e6) / 1e6,
    equal = (a, b) => !!a && !!b && a.every((x, i) => x === b[i]),
    zero = () => [0, 0, 0, 0];
  const projection = (r, origin) => {
    const [u, d, q, o] = r.orig,
      dist = [0, q, round(d + o), 0];
    const k = origin !== null && origin >= 0 ? statuses.indexOf(r.stock[origin][1]) : 0;
    dist[k] = round(dist[k] + u);
    return dist;
  };
  if (payload.quality_version !== 2 || !payload.positions) {
    throw new Error('Actualisez les assets et le serveur de l’audit des comptages d’inventaire.');
  }

  function totals(arrays) {
    return statuses.map((_, i) => round(arrays.reduce((n, a) => n + a[i], 0)));
  }

  function sessionMap(r) {
    return {[r.g.wh]: r.source === null ? null : projection(r, r.source)};
  }

  function initialCells(r) {
    const physical = sessionMap(r);
    return Object.fromEntries(r.g.locations.map(w => [w, physical[w] || zero()]));
  }

  function resetCells(r) {
    r.cells = initialCells(r);
    r.q = totals(Object.values(r.cells));
  }

  function changedAllocation(r) {
    const initial = initialCells(r);
    return r.g.writable.some(w => !equal(r.cells[w], initial[w]));
  }

  // The retained amount is independent of the editable distribution.
  // Locations assigned to another physical count are read-only references.
  function detailTotal(r) {
    const parts = r.g.writable.map(w => r.cells[w]);
    if (!parts.length || parts.some(a => !Array.isArray(a) || a.length !== 4 ||
        a.some(v => !Number.isFinite(v) || v < 0))) return NaN;
    return sum(totals(parts));
  }

  const known = a => a && a.every(Number.isFinite);
  const canEdit = r => payload.can_edit !== false && !!r && !r.off && !r.g.done && !r.g.recount && !generated;
  const hasChoice = r => !r.off;
  function difference(r, w) {
    if (!hasChoice(r) || !r.sys || !r.g.writable.includes(w)) return null;
    return r.cells[w].map((n, i) => round(n - (r.erp[w]?.[i] || 0)));
  }

  function overallDiff(r) {
    if (!hasChoice(r) || !r.sys) return null;
    return totals(r.g.writable.map(w => difference(r, w)));
  }

  function applicable(r, w, i) {
    const m = r.stock[r.source];
    return r.g.writable.includes(w) && (r.cells[w][i] > 0 ||
      (w === r.g.wh && !!r.erp[w]?.[i]) || (m && m[0] === w && m[1] === statuses[i]));
  }

  // Preserve the accounting scope of unchanged V1 approvals, even when
  // an excluded duplicate recorded additional statuses on this warehouse.
  function originalDecision(g) {
    return g.legacy && JSON.stringify(pack(g)) === before.get(groupID(g));
  }

  function originalBalance(r) {
    const at = r.stock.filter(e => e[0] === r.g.wh);
    return at.length ? statuses.map(k => at.find(e => e[1] === k)?.[2] || 0) : null;
  }

  function appliedStatuses(r, w) {
    if (originalDecision(r.g)) {
      const m = r.stock[r.source];
      if (w !== r.g.wh) return m && m[0] === w ? [m[1]] : [];
      const old = originalBalance(r);
      const result = statuses.filter((_, i) => r.q[i] || old?.[i]);
      return result.length ? result : ['A'];
    }
    const result = statuses.filter((_, i) => applicable(r, w, i));
    if (!result.length && w === r.g.wh &&
        !r.g.writable.some(loc => statuses.some((_, i) => applicable(r, loc, i)))) return ['A'];
    return result;
  }

  function warehouseJSON(r, resolved) {
    return r.positions.map(([warehouse, mode, observed_in, erp, sources]) => ({
      warehouse, mode, observed_in, snapshot_row_ids: distribution(sources),
      session: distribution(sessionMap(r)[warehouse]),
      erpnext: distribution(erp),
      choice: hasChoice(r) && mode !== 'physical' ? distribution(r.cells[warehouse]) : null,
      difference: distribution(difference(r, warehouse)),
      applied_statuses: resolved ? appliedStatuses(r, warehouse) : []
    }));
  }

  const tabs = data.map((a, t) => a.map(([item, wh, name, uom, items], i) => {
    const def = t === 0 ? initial(items) : 0,
      g = {
        i,
        t,
        item,
        wh,
        name,
        uom,
        def,
        done: false,
        recount: false,
        when: null
      };
    const places = payload.positions[items[0][0]];
    g.locations = places.map(e => e[0]);
    g.physical = places.filter(e => e[1] !== 'stock').map(e => e[0]);
    g.writable = places.filter(e => e[1] !== 'physical').map(e => e[0]);
    g.sources = new Map(places.map(e => [e[0], e[2]]));
    g.inventory = places.filter(e => e[3]).map(e => e[0]);
    g.rows = items.map(([id, s, orig, stamp, stock], j) => {
      let r = {
          g,
          id,
          s,
          orig,
          stamp,
          stock,
          j,
          dom: t + '_' + i + '_' + j,
          count: sum(orig)
        };
      r.expanded = new Set();
      r.originalStock = stock;
      r.physicalNames = [wh];
      r.positions = payload.positions[id];
      r.erp = Object.fromEntries(r.positions.filter(e => e[3]).map(e => [e[0], e[3]]));
      r.sys = g.inventory.length ? totals(Object.values(r.erp)) : null;
      r.candidates = stock.map((e, k) => k).filter(k => !stock[k][3] && round(stock[k][2]) === r.count);
      let exact = r.candidates.filter(k => stock[k][0] === wh);
      if (exact.length) r.candidates = exact;
      r.code = k => JSON.stringify([item, stock[k][0], stock[k][1]]);
      return r;
    });
    return g;
  }));
  const flat = tabs.flat(),
    rows = flat.flatMap(g => g.rows),
    byID = new Map(rows.map(r => [r.id, r])),
    counts = tabs.map(gs => gs.reduce((n, g) => n + g.rows.length, 0));
  const uses = new Map();
  for (const r of rows) for (const k of r.candidates) {
    const code = r.code(k);
    if (!uses.has(code)) uses.set(code, new Set());
    uses.get(code).add(r.g);
  }

  function resetRow(r) {
    const conflict = r.candidates.some(k => uses.get(r.code(k)).size > 1);
    r.needsOrigin = conflict || r.candidates.length > 1;
    r.canMove = r.candidates.some(i => r.stock[i][0] !== r.g.wh);
    r.initialSource = r.needsOrigin ? null : r.candidates[0] ?? -1;
    r.source = r.initialSource;
    r.off = r.g.t === 0 && r.j !== r.g.def;
    r.qty = r.count;
    resetCells(r);
    r.edited = false;
    r.prepared = false;
    r.comment = '';
    r.when = null;
  }
  rows.forEach(resetRow);
  const mod = r => r.qty !== r.count || r.source !== r.initialSource || changedAllocation(r) || !!r.comment;
  const fullDist = r => Number.isFinite(r.qty) && r.qty >= 0 && detailTotal(r) === r.qty;
  const refTaken = (r, k) => k !== null && k >= 0 && uses.has(r.code(k)) && [...uses.get(r.code(k))].some(g => g !== r.g && g.rows.some(x => !x.off && (x.prepared || g.done) && x.source !== null && x.source >= 0 && x.code(x.source) === r.code(k)));
  const originPending = r => !r.off && (r.source === null || refTaken(r, r.source));
  const selectionPending = g => g.recount || keep(g).length !== 1;
  const blocked = g => g.rows.some(r => !r.off && !fullDist(r));
  const ready = g => !selectionPending(g) && !blocked(g);
  const unresolvedOrigins = () => rows.filter(r => r.g.done && originPending(r));
  const defaults = t => ({
    search: '',
    page: 0,
    size: [4, 3, 5][t],
    filters: false,
    wh: '',
    session: '',
    modified: false,
    only: ''
  });
  let fr = true,
    tab = 0,
    active = null,
    views = tabs.map((_, i) => defaults(i)),
    chosen = 0,
    generated = false,
    dirty = false,
    saveMsg = '',
    lastAction = null,
    documents = new Map();
  const tr = (en, f) => fr ? f : en,
    num = x => x.toLocaleString(fr ? 'fr-FR' : 'en-US', {
      maximumFractionDigits: 6
    }),
    idx = i => String(i + 1).padStart(2, '0'),
    loc = g => g.wh.replace(/ - MCO$/, '');
  const names = () => fr ? ['Doublons identiques', 'Quantités ou statuts différents', 'Lignes uniques'] : ['Identical duplicates', 'Different quantities or statuses', 'Unique items'];
  const qualities = () => fr ? ['Utilisable', 'Endommagé', 'Obsolète', 'À vérifier'] : ['Usable', 'Damaged', 'Obsolete', 'To verify'];
  const btn = (act, text, cl = '', ic = '', dis = false, title = '') => '<button type="button" class="' + cl + '" data-act="' + act + '" ' + (dis ? 'disabled ' : '') + (title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : '') + '>' + icon(ic) + text + '</button>';
  const tag = (s, c = '', ic = '') => '<span class="badge ' + c + '">' + icon(ic) + s + '</span>';
  const full = t => tabs[t].every(g => g.done),
    filled = () => tabs.filter((_, i) => full(i)).length,
    valid = () => flat.length > 0 && flat.every(g => g.done && ready(g));
  const units = (n, a, b) => n === 1 ? a : b;
  const field = v => Number.isFinite(v) ? fr ? String(v).replace('.', ',') : String(v) : '';
  const headRow = c => '<thead><tr>' + c.map(([v, cl]) => '<th class="' + (cl || '') + '">' + v + '</th>').join('') + '</tr></thead>';
  const now = () => new Date().toISOString();
  // Only changed groups travel over the wire. All saved groups are restored on load.
  let revision = payload.revision,
    busy = false,
    pendingJob = false,
    proposal = null,
    generationMode = payload.generation_mode === 'tab' ? 'tab' : 'session',
    savedGenerationMode = generationMode;
  const groupID = g => g.rows[0].id;
  const pack = g => [g.recount ? "Recount" : g.done ? "Validated" : "Pending", g.rows.map(r => [r.id, r.off, r.qty, r.q, r.source, r.prepared, r.edited, r.comment, g.writable.map(w => [w, r.cells[w]])])];
  const before = new Map();

  function load() {
    for (const g of flat) {
      const state = payload.states[groupID(g)];
      if (state) {
        g.legacy = state[1][0].length === 8;
        g.recount = state[0] === "Recount";
        g.done = state[0] === "Validated";
        for (const [id, off, qty, q, source, prepared, edited, comment, cells] of state[1]) {
          const row = byID.get(id);
          // V1 stored only an aggregate on the physical location.
          const restored = Object.fromEntries(g.locations.map(w => [w, zero()]));
          if (cells) {
            for (const [w, parts] of cells) restored[w] = [...parts];
          } else restored[g.wh] = [...q];
          Object.assign(row, {
            cells: restored,
            off,
            qty,
            q,
            source,
            prepared,
            edited,
            comment
          });
        }
      }
      before.set(groupID(g), JSON.stringify(pack(g)));
    }
    tab = Math.max(0, tabs.findIndex(gs => gs.some(g => !g.done)));
  }

  async function task(fn) {
    if (busy) return;
    busy = true;
    document.body.inert = true;
    document.documentElement.style.cursor = "progress";
    try {
      await fn();
    } catch (error) {
      console.error(error);
      if (dlg.open) dlg.close();
      toast(tr("Action not confirmed. Check the server message.", "Action non confirmée. Vérifiez le message du serveur."));
      redraw();
    } finally {
      busy = false;
      document.body.inert = false;
      document.documentElement.style.cursor = "";
    }
  }

  async function persist() {
    const changes = Object.create(null);
    for (const g of flat) {
      const value = pack(g);
      if (JSON.stringify(value) !== before.get(groupID(g))) changes[groupID(g)] = value;
    }
    if (Object.keys(changes).length || generationMode !== savedGenerationMode) {
      const result = await rpc("save_review", {
        revision,
        changes: JSON.stringify(changes),
        generation_mode: generationMode
      });
      revision = result.revision;
      savedGenerationMode = generationMode;
      for (const [key, state] of Object.entries(changes)) {
        byID.get(key).g.legacy = false;
        before.set(key, JSON.stringify(state));
      }
    }
    dirty = false;
    saveMsg = "saved";
    head();
    if (active?.g.done) renderSide();
  }

  function commit(close = true) {
    if (close) active = null;
    mark();
    redraw();
    return task(persist);
  }

  function prepareFinal() {
    if (!valid() || !flat.length || pendingJob) return;
    const missing = unresolvedOrigins();
    if (missing.length) {
      if (dlg.open) dlg.close();
      place(missing[0]);
      toast(tr('Stock origins required before generation', 'Origines à préciser avant génération') + ' · ' + num(missing.length));
      return;
    }
    return task(async () => {
      await persist();
      proposal = await rpc("preview_generation", {
        revision,
        mode: generationMode
      });
      preview(true);
    });
  }

  function jobStatus(message) {
    modal(tr("Generation", "Génération"), '<p role="status">' + esc(message) + '</p>', btn('exit', tr("Close review", "Fermer la revue")));
  }

  async function followJob(ticket) {
    try {
      const status = await rpc("generation_status", {
        ticket
      });
      if (status.state === "failed") {
        pendingJob = false;
        jobStatus(tr("Job failed. Check the worker log and reload the campaign.", "Échec de la génération. Consultez le journal du traitement puis rechargez la campagne."));
        return;
      }
      if (status.state === "done") {
        generated = true;
        pendingJob = false;
        documents = new Map(Object.entries(status.documents));
        dlg.close();
        active = null;
        redraw();
        preview();
        return;
      }
      jobStatus(tr("Drafts in progress", "Brouillons en préparation") + " · " + (status.completed || 0) + " / " + proposal.sessions);
      setTimeout(() => followJob(ticket), 3000);
    } catch (err) {
      console.error(err);
      jobStatus(tr("Tracking interrupted. Check the campaign before retrying.", "Suivi interrompu. Vérifiez les comptages de la campagne avant toute relance."));
    }
  }

  function startGeneration() {
    if (pendingJob || generated || !valid() || unresolvedOrigins().length || dirty || !proposal) return;
    return task(async () => {
      const result = await rpc("generate", {
        revision,
        target_date: proposal.target_date,
        mode: generationMode
      });
      pendingJob = true;
      jobStatus(tr("Queued", "Génération en attente"));
      followJob(result.ticket);
    });
  }

  function leave() {
    if (!dirty || window.confirm(tr("Discard unsaved edits?", "Quitter sans enregistrer les modifications ?"))) {
      dirty = false;
      closeReview();
    }
  }
  window.addEventListener("beforeunload", e => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  function mark() {
    dirty = true;
    saveMsg = '';
    const txt = $('#saveLabel');
    if (txt) txt.textContent = tr('Unsaved changes', 'Non enregistré');
  }
  let tmr;

  function toast(msg) {
    clearTimeout(tmr);
    $('#toast').textContent = msg;
    tmr = setTimeout(() => $('#toast').textContent = '', 3700);
  }

  function head() {
    document.documentElement.lang = fr ? 'fr' : 'en';
    const n = filled(),
      status = !flat.length ? tag(tr('Nothing pending', 'Aucune ligne à traiter'), 'good') : generated ? tag(tr('Generated', 'Généré'), 'good', 'ok') : n === 3 && unresolvedOrigins().length ? tag(tr('Origins pending', 'Origines à préciser'), 'warn') : n === 3 ? tag(tr('Ready', 'Prêt'), 'good') : tag(tr('In review', 'En révision'));
    $('#head').innerHTML = `<nav><div class="frame navwrap"><div class="row"><div class="row crumbs">${tr('Inventory Campaign', 'Campagne d’inventaire')} <span>/</span> <b>${esc(campaign)}</b></div></div></div></nav>
 <div class="frame"><div class="titlebar"><div><div class="row"><h1>${tr('Inventory Count Auditing', 'Audit des comptages d’inventaire')}</h1>${status}</div><div class="row subtitle">${esc(campaign)} <span>·</span> ${esc(payload.branch || '')}</div></div>
 <div class="row head-actions"><span class="savedlabel" id="saveLabel">${dirty ? tr('Unsaved changes', 'Non enregistré') : saveMsg === 'saved' ? tr('Saved in ERPNext', 'Enregistré dans ERPNext') : ''}</span>${generated || payload.can_edit === false ? '' : `<fieldset class="generation-mode"><legend>${tr('Generation', 'Génération')}</legend><label><input type="radio" name="generation-mode" value="session" ${generationMode === 'session' ? 'checked' : ''} ${!payload.can_generate ? 'disabled' : ''}> ${tr('By session', 'Par session')}</label><label><input type="radio" name="generation-mode" value="tab" ${generationMode === 'tab' ? 'checked' : ''} ${!payload.can_generate ? 'disabled' : ''}> ${tr('By tab', 'Par onglet')}</label></fieldset>` + btn('save', tr('Save', 'Enregistrer'), 'blue', 'save')}</div></div>
 <div class="tabs" role="tablist">${tabs.map((gs, i) => `<button role="tab" aria-selected="${i === tab}" class="${i === tab ? 'active' : ''}" data-act="tab:${i}">${icon(['copy', 'scale', 'box'][i])}<span>${names()[i]}</span><span class="count">${num(counts[i])}</span>${full(i) ? icon('ok', 'ok') : ''}</button>`).join('')}</div></div>`;
  }

  function foot() {
    const pending = flat.reduce((n, g) => n + (g.done ? 0 : g.rows.length), 0),
      n = filled(),
      ready = valid(),
      left = ready ? unresolvedOrigins().length : 0;
    $('#foot').innerHTML = `<div class="frame footin"><div class="row">${icon(generated ? 'ok' : 'stack')}<div><strong>${generated ? tr('Drafts created', 'Brouillons créés') : pending ? num(pending) + units(pending, tr(' line to review', ' ligne à vérifier'), tr(' lines to review', ' lignes à vérifier')) : tr('Review complete', 'Revue terminée')}</strong><div class="small muted">${tr('Drafts only', 'Génération en brouillon uniquement')}</div></div></div><div class="footprogress"><div class="small muted">${n} / 3 ${tr('tabs validated', 'onglets validés')}</div><div class="track"><i style="width:${100 * n / 3}%"></i></div></div><div class="row toolsright">${btn('preview', tr('Preview', 'Aperçu'), '', 'eye')}${generated ? '' : btn('generate', left ? tr('Check origins', 'Préciser les origines') + ' · ' + num(left) : tr('Generate Count Sessions', 'Générer les comptages'), ready ? 'blue' : '', ready ? 'send' : 'lock', !ready || !payload.can_generate || payload.can_edit === false, ready ? '' : tr('Validate all three tabs first', 'Validez d’abord les trois onglets'))}</div></div>`;
  }

  function matches(g) {
    const v = views[tab],
      q = v.search.trim().toUpperCase();
    return (!v.wh || g.locations.includes(v.wh)) && (!v.only || v.only === 'done' && g.done || v.only === 'pending' && !g.done || v.only === 'block' && blocked(g) || v.only === 'origin' && g.rows.some(originPending) || v.only === 'select' && selectionPending(g) || v.only === 'recount' && g.recount || v.only === 'move' && keep(g).some(r => matchType(r) === 'MOVED') || v.only === 'ready' && ready(g) && !g.done) && (!v.session || g.rows.some(r => r.s === v.session)) && (!v.modified || g.rows.some(mod)) && (!q || [g.item, g.name, ...g.locations, ...g.rows.flatMap(r => [r.s, r.id])].some(s => s.toUpperCase().includes(q)));
  }
  const stateBadge = r => {
    if (r.off) return tag(tr('Excluded', 'Exclue'), 'bad');
    if (r.g.recount) return tag(tr('Recount', 'À recompter'), 'warn');
    if (!fullDist(r)) return tag(tr('Total mismatch', 'À répartir'), 'warn');
    if (originPending(r)) return tag(tr('Origin ?', 'Origine ?'), 'warn');
    if (r.g.done) return tag(generated ? tr('Generated', 'Générée') : tr('Validated', 'Validée'), 'good', 'check');
    if (keep(r.g).length !== 1) return tag(tr('Select one', 'À décider'), 'neutral');
    if (matchType(r) === 'MOVED') return tag(tr('Move', 'Déplacement'), 'warn');
    if (r.prepared) return tag(tr('Prepared', 'Préparée'), 'good');
    if (r.edited) return tag(tr('Ready', 'Prête'), 'good');
    return tag(tr('Keep', 'Garder'), 'good');
  };

  function listTable(shown) {
    let dup = tab !== 2;
    const h = headRow([...(dup ? [[tr('Exclude', 'Exclure'), 'center exth']] : []), [tr('Item', 'Article')], [tr('Location', 'Empl.')], ['Session'], [tr('Counted', 'Comptée'), 'num'], [tr('Retained', 'Retenue'), 'num'], [tr('Decision', 'Décision'), 'center'], ['', 'last']]);
    return '<div class="scroll"><table class="gridlist">' + h + '<tbody>' + shown.map(g => g.rows.map((r, j) => {
      const locked = payload.can_edit === false || g.done || g.recount,
        editable = tab !== 0 && !r.off && !locked,
        ref = g.i + ':' + j;
      const status = '<span id="state' + r.dom + '">' + stateBadge(r) + '</span>';
      return `<tr id="r${r.dom}" class="${dup ? g.i % 2 ? 'pairB' : 'pairA' : ''} ${r.off ? 'strike' : ''} ${r === active ? 'selected' : ''}">
 ${dup ? '<td class="center exth"><input type="checkbox" data-ex="' + ref + '" aria-label="' + tr('Exclude', 'Exclure') + ' ' + esc(g.item) + ' · ' + esc(r.s) + '" class="exclude" ' + (r.off ? 'checked ' : '') + (locked ? 'disabled' : '') + '></td>' : ''}
 <td class="cut start itemInfo" title="${esc(g.name)}"><button type="button" class="cellink" data-act="detail:${ref}">${esc(g.item)}</button><span>${esc(g.name)}</span></td>
 <td class="cut location">${esc(loc(g))}</td><td class="cut session">${esc(r.s)}<span>${esc(r.stamp.split(' ')[0])}</span></td>
 <td class="cut num">${num(r.count)}</td>
 <td class="cut end num">${editable ? '<input type="text" inputmode="decimal" class="entry ' + (r.qty !== r.count ? 'edited' : '') + '" maxlength="15" aria-label="' + tr('Retained', 'Retenue') + ' · ' + esc(r.s) + ' · ' + esc(g.item) + '" data-total="' + ref + '" value="' + field(r.qty) + '">' : r.off ? '—' : num(r.qty)}</td>
 <td class="center" id="decision${r.dom}">${status}</td><td class="last"><button class="showDetail" type="button" data-act="detail:${ref}" aria-label="${tr('Details', 'Détail')} · ${esc(g.item)} · ${esc(r.s)}" aria-expanded="${r === active}" aria-controls="drawer">${icon('pane')}${tr('Details', 'Détail')}</button></td>
 </tr>`;
    }).join('')).join('') + '</tbody></table></div>';
  }

  function filtered() {
    const v = views[tab],
      gs = tabs[tab].filter(matches);
    v.page = Math.max(0, Math.min(v.page, Math.ceil(gs.length / v.size) - 1));
    let start = v.page * v.size,
      shown = gs.slice(start, start + v.size);
    return {
      gs,
      start,
      shown
    };
  }
  const options = (values, cur) => values.map(([val, text]) => '<option value="' + esc(val) + '" ' + (String(val) === String(cur) ? 'selected' : '') + '>' + esc(text) + '</option>').join('');
  const selectList = (key, title, values, cur) => `<label>${title}<select data-key="${key}">${options([['', tr('All', 'Tous')], ...values], cur)}</select></label>`;

  function mismatchButton(count, view) {
    return count || view.only === 'block' ? btn('blocked', view.only === 'block' ?
      tr('Show all', 'Tout afficher') : num(count) + tr(' to resolve', ' à résoudre'), 'alertBtn', 'info') : '';
  }

  function updateMismatchCounter() {
    // Keep focus and text selection in the cell being edited.
    const target = $('#mismatchCount');
    if (target) target.innerHTML = mismatchButton(tabs[tab].filter(blocked).length, views[tab]);
  }

  function toolbar() {
    const v = views[tab],
      groups = tabs[tab],
      total = groups.length,
      done = groups.filter(g => g.done).length,
      b = groups.filter(blocked).length;
    const label = num(total) + (tab === 2 ? units(total, tr(' item', ' ligne'), tr(' items', ' lignes')) :
      units(total, tr(' group', ' groupe'), tr(' groups', ' groupes')));
    const toggle = `<label class="check"><input type="checkbox" class="switch" data-key="modified" ${v.modified ? 'checked' : ''}>${tr('Modified only', 'Modifications seules')}</label>`;
    const uniqueList = a => [...new Set(a)].sort().map(t => [t, t]),
      filtered = v.wh || v.session || v.only || v.modified;
    const review = selectList('only', tr('Review', 'Validation'), [['pending', tr('Pending', 'En attente')], ['ready', tr('Ready', 'Prêt à valider')], ['done', tr('Validated', 'Validé')], ['block', tr('Total mismatch', 'À résoudre')], ['select', tr('Selection or recount', 'Sélection ou recomptage')], ['origin', tr('Origins pending', 'Origines à préciser')], ['move', tr('Moves', 'Déplacements')], ['recount', tr('Recount', 'À recompter')]], v.only);
    return `<div class="tools"><div class="row hintwrap"><h2>${label}</h2>${done ? tag(num(done) + tr(' validated', (tab === 2 ? ' validée' : ' validé') + (done > 1 ? 's' : '')), 'good', 'check') : ''}<span id="mismatchCount">${mismatchButton(b, v)}</span></div>
 <div class="row side"><label class="search">${icon('search')}<input id="find" type="search" autocomplete="off" placeholder="${tr('Item, location, session', 'Article, lieu, session')}" value="${esc(v.search)}"></label>${btn('filters', tr('Filters', 'Filtres') + (filtered ? ' •' : ''), v.filters || filtered ? 'hasfilter' : '', 'filter')}${btn('exportExcel', tr('Export Excel', 'Exporter Excel'), '', 'download')}</div></div>
 ${v.filters ? '<div class="filters">' + selectList('wh', tr('Location', 'Emplacement'), uniqueList(groups.flatMap(g => g.locations)), v.wh) + selectList('session', 'Session', uniqueList(groups.flatMap(g => g.rows.map(r => r.s))), v.session) + review + toggle + btn('clear', tr('Clear filters', 'Effacer les filtres'), 'textbtn', 'reset') + '</div>' : ''}`;
  }

  function exportRows() {
    const header = [tr('Campaign', 'Campagne'), tr('Tab', 'Onglet'), tr('Item', 'Article'),
      tr('Item name', 'Désignation'), tr('Location', 'Emplacement'), 'Session',
      tr('Source row', 'Ligne source'), tr('Count date', 'Date du comptage'), tr('Unit', 'Unité'),
      tr('Counted', 'Quantité comptée'), tr('Retained', 'Quantité retenue'),
      tr('Group status', 'État du groupe'),
      tr('Origin', 'Origine'), 'Choix A', 'Choix Q', 'Choix R', 'Choix 5K',
      tr('Choice by warehouse', 'Choix par emplacement'),
      tr('ERPNext by warehouse', 'ERPNext par emplacement'), tr('Comment', 'Commentaire')];
    const distributionText = (locations, values) => locations.map(w => {
      const a = values[w];
      return a ? w + ': ' + statuses.map((status, i) => status + '=' + a[i]).join(', ') : w + ': —';
    }).join(' | ');
    const rows = tabs[tab].filter(matches).flatMap(g => g.rows.filter(r => !r.off).map(r => {
      const origin = r.source === null ? tr('Undecided', 'À déterminer') : r.source === -1 ? tr('Manual', 'Manuelle') : r.stock[r.source][0] + ' · ' + r.stock[r.source][1];
      const phase = g.recount ? tr('Recount', 'À recompter') : g.done ? tr('Validated', 'Validé') : tr('Pending', 'En attente');
      const choice = hasChoice(r);
      return [campaign, names()[tab], g.item, g.name, g.wh, r.s, r.id, r.stamp, g.uom,
        r.count, r.qty, phase,
        origin, ...(choice ? r.q : [null, null, null, null]),
        choice ? distributionText(g.writable, r.cells) : '', distributionText(g.locations, r.erp), r.comment];
    }));
    return [header, ...rows];
  }

  async function exportExcel() {
    const data = exportRows();
    const result = await rpc('export_review_excel', {rows: JSON.stringify(data)});
    const bytes = Uint8Array.from(atob(result.xlsx), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = ('audit-' + campaign + '-' + (tab + 1)).replace(/[^a-zA-Z0-9._-]+/g, '-') + '.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function listing() {
    const {
        gs,
        start,
        shown
      } = filtered(),
      v = views[tab],
      size = v.size;
    if (tab === 1 && shown.length && !shown.some(g => g.i === chosen)) {
      chosen = shown[0].i;
    }
    const nothing = `<div class="empty">${icon('search')}<h3>${tr('No matching lines', 'Aucune ligne correspondante')}</h3>${btn('clear', tr('Clear filters', 'Réinitialiser les filtres'))}</div>`;
    const content = !gs.length ? nothing : listTable(shown);
    const range = gs.length ? num(start + 1) + '–' + num(start + shown.length) + tr(' of ', ' sur ') + num(gs.length) + (tab === 2 ? units(gs.length, tr(' item', ' ligne'), tr(' items', ' lignes')) : units(gs.length, tr(' group', ' groupe'), tr(' groups', ' groupes'))) : '';
    const sizes = tab === 0 ? [4, 10, 25, 50] : tab === 1 ? [3, 10, 25, 50] : [5, 20, 50, 100];
    const np = Math.ceil(gs.length / size);
    const pages = gs.length ? `<div class="pages">${btn('prev', '', 'icon', 'left', v.page === 0, tr('Previous', 'Précédent'))}<span>${range}</span>${btn('next', '', 'icon', 'right', v.page + 1 >= np, tr('Next', 'Suivant'))}<span class="split"></span><select aria-label="${tr('Page size', 'Taille de page')}" data-key="size">${options(sizes.map(n => [n, n + ' / page']), size)}</select>${np > 6 ? `<input aria-label="Page" title="Page" class="jumper" type="number" min="1" max="${np}" value="${v.page + 1}" id="jump">` : ''}</div>` : '<div></div>';
    let right = '';
    if (!generated && tabs[tab].length) {
      if (full(tab)) right = btn('approve', tr('Tab validated', 'Onglet validé'), '', 'lock', true);else if (tab === 0) right = btn('resetTab', tr('Reset selection', 'Réinitialiser'), 'textbtn') + btn('approve', tr('Validate all groups', 'Valider tous les groupes'), 'blue', 'check');else if (tab === 2) right = btn('resetTab', tr('Reset changes', 'Annuler les modifications'), 'textbtn') + btn('approve', tr('Validate unique items', 'Valider les lignes uniques'), 'blue', 'check');else if (!full(1)) right = btn('approve', tr('Validate tab', 'Valider l’onglet'), 'blue', 'check') + btn('nextopen', tr('Next pending group', 'Groupe à traiter suivant'), 'textbtn', 'right');
    }
    if (payload.can_edit === false) right = '';
    return content + '<div class="actions">' + pages + '<div class="row buttons">' + right + '</div></div>';
  }

  function panel() {
    const open = full(tab);
    $('#main').innerHTML = toolbar() + (open ? '<div class="summarybar row slim">' + icon('ok') + tr('This tab is validated and locked. Excluded lines remain excluded.', 'Cet onglet est validé et verrouillé. Les lignes exclues restent exclues.') + '</div>' : '') + '<div id="listing">' + listing() + '</div>';
    renderSide();
  }

  function redraw() {
    head();
    panel();
    foot();
  }

  function modal(title, body, buttons = '', wide = false) {
    dlg.className = wide ? 'wide' : '';
    dlg.setAttribute('aria-label', title);
    dlg.innerHTML = '<div class="modalHead row apart"><h2>' + title + '</h2>' + btn('close', '', 'iconbare', 'x', false, tr('Close', 'Fermer')) + '</div><div class="modalBody">' + body + '</div><div class="modalFoot">' + (buttons || btn('close', tr('Close', 'Fermer'))) + '</div>';
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  function ask(title, body, yes, fn, danger = false) {
    lastAction = fn;
    modal(title, body, btn('close', tr('Cancel', 'Annuler')) + btn('yes', yes, danger ? 'red' : 'blue'));
  }

  function stats(pairs) {
    return '<div class="stats">' + pairs.map(([k, n]) => '<div><small>' + k + '</small><b>' + num(n) + '</b></div>').join('') + '</div>';
  }

  function table(labels, body) {
    return '<div class="scroll"><table>' + headRow(labels.map(a => [a])) + '<tbody>' + body + '</tbody></table></div>';
  }

  function matchType(r) {
    if (r.source === null) return 'AMBIGUOUS';
    if (r.source === -1) return r.candidates.length ? 'MANUAL' : 'UNMATCHED_PHYSICAL';
    return r.stock[r.source][0] === r.g.wh ? 'EXACT' : 'MOVED';
  }

  function distribution(a) {
    return a ? Object.fromEntries(statuses.map((k, i) => [k, a[i]])) : null;
  }

  function record(r) {
    const g = r.g,
      st = r.stock[r.source],
      legacy = originalDecision(g),
      system = legacy ? originalBalance(r) : r.sys,
      kept = !r.off,
      ok = fullDist(r) && kept && !g.recount && (g.done || r.prepared);
    const status = g.done ? generated ? r.off ? 'Excluded' : 'Generated' : 'Validated' : g.recount ? 'Recount' : 'Pending';
    return {
      review_status: status,
      decision: r.off ? 'Exclude' : g.recount ? 'Recount' : ok ? 'Keep' : null,
      review_type: ['Identical', 'Different', 'Unique'][g.t],
      source_inventory_session: r.s,
      source_row_id: r.id,
      item_code: g.item,
      location_warehouse: g.wh,
      original_qty: r.count,
      corrected_qty: kept ? r.qty : null,
      session_distribution: r.source === null ? null : distribution(projection(r, r.source)),
      version: legacy ? 1 : 2,
      warehouses: legacy ? undefined : warehouseJSON(r, ok),
      system_distribution: distribution(system),
      system_basis: system ? 'SNAPSHOT' : 'NO_POSITIVE_BALANCE_RECORDED',
      final_distribution: ok ? distribution(r.q) : null,
      match_type: matchType(r),
      matched_warehouse: st?.[0] ?? null,
      matched_status: st?.[1] ?? null,
      matched_qty: st?.[2] ?? null,
      reviewed_by: null,
      reviewed_at: g.when || r.when || null,
      comments: r.comment,
      inventory_count_session: ok && generated ? documents.get(r.s) : null,
      campaign
    };
  }

  function jsonView(r) {
    const content = {
      doctype: 'Inventory Session Item',
      name: r.id,
      custom_review_decision_json: record(r)
    };
    modal(tr('Child row · JSON', 'Ligne enfant · JSON'), '<div class="muted small">' + tr('Preview before server audit', 'Aperçu avant horodatage par le serveur') + '</div><pre>' + esc(JSON.stringify(content, null, 2)) + '</pre>');
  }

function fitDetail(){
 const drawer=$('#drawer');
 if(!active||!drawer||drawer.hidden)return;
 const footer=$('#foot').getBoundingClientRect();
 const bottom=Math.min(window.innerHeight,footer.height?footer.top:window.innerHeight)-10;
 const y=drawer.getBoundingClientRect().top;
 drawer.style.setProperty('--detail-space',Math.max(120,Math.floor(bottom-y))+'px');
}
let sizeRequest;
function refreshDetailBounds(){
 if(sizeRequest)return;
 sizeRequest=requestAnimationFrame(()=>{sizeRequest=null;fitDetail()});
}
window.addEventListener('resize',refreshDetailBounds,{passive:true});
window.addEventListener('scroll',refreshDetailBounds,{passive:true});
if('ResizeObserver' in window){
 const observer=new ResizeObserver(refreshDetailBounds);
 for(const el of [$('#head'),$('#foot'),$('#main')])observer.observe(el);
}

  let finishSlide;

  function showDetailPanel(dr, open) {
    const layout = $('#layout');
    clearTimeout(finishSlide);
    if (open && dr.hidden) {
      dr.hidden = false;
      // Establish the offscreen start before the browser interpolates the transform.
      void dr.offsetWidth;
    }
    dr.inert = !open;
    dr.setAttribute('aria-hidden', String(!open));
    layout.classList.toggle('withSide', open);
    if (!open && !dr.hidden) {
      const cleanup = () => {
        if (!active && !layout.classList.contains('withSide')) {
          dr.hidden = true;
          dr.replaceChildren();
        }
      };
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) cleanup();else finishSlide = setTimeout(cleanup, 330);
    }
  }

  // A validated quantity cannot be changed. Only an origin left blank at
  // validation may still be supplied, until that selection is saved.
  function canCompleteOrigin(r) {
    if (payload.can_edit === false || generated || r.off || !r.g.done) return false;
    const prior = JSON.parse(before.get(groupID(r.g)));
    return prior[0] === 'Validated' && prior[1][r.j][4] === null;
  }

  function renderSide() {
    const dr = $('#drawer'),
      r = active;
    if (r && !$('#r' + r.dom)) active = null;
    showDetailPanel(dr, !!active);
    $('#pickBar')?.remove();
    if (!active) return;
    const g = r.g,
      locked = payload.can_edit === false || g.done || g.recount || r.off,
      originLocked = locked && !canCompleteOrigin(r);
    const choices = r.needsOrigin || r.canMove || r.source === null ? '<label class="pickSource">' + tr('Stock origin', 'Origine du stock') + '<select id="origin" ' + (originLocked ? 'disabled' : '') + '><option value="">' + tr('Select an origin', 'Sélectionner une origine') + '</option>' + r.candidates.map(k => '<option value="' + k + '" ' + (k === r.source ? 'selected ' : '') + (refTaken(r, k) ? 'disabled' : '') + '>' + esc(r.stock[k][0]) + ' · ' + num(r.stock[k][2]) + ' ' + r.stock[k][1] + (refTaken(r, k) ? tr(' · in use', ' · déjà utilisée') : '') + '</option>').join('') + '<option value="-1" ' + (r.source === -1 ? 'selected' : '') + '>' + tr('No match · manual decision', 'Sans correspondance · décision manuelle') + '</option></select></label>' : '';
    const command = payload.can_edit === false || g.done ? '' : g.recount ? btn('resume', tr('Resume review', 'Reprendre la revue'), '', 'reset') : r.off ? btn('unexclude', tr('Restore row', 'Rétablir la ligne'), '', 'reset') : btn('prepare', tr('Prepare decision', 'Préparer la décision'), 'blue', 'check');
    const bar = document.createElement('div');
    bar.id = 'pickBar';
    bar.innerHTML = `<div class="row apart focusLine"><div class="row selectedRef"><span class="selectedDot"></span><strong>${esc(r.s)}</strong><span id="leftNote" role="status"></span></div>
 <div class="row stripButtons">${btn('viewJson', '', 'iconbare', 'braces', false, tr('View JSON', 'Voir le JSON'))}${btn('more', '', 'iconbare', 'more', false, tr('More options', 'Autres options'))}${command}</div></div>${choices}`;
    $('#listing').before(bar);
    dr.setAttribute('aria-label', tr('Count details', 'Détail du comptage') + ' · ' + r.s);
    dr.removeAttribute('aria-labelledby');
    paintTable(r);
    refreshDetailBounds();
  }

  function moreOptions() {
    const r = active,
      g = r.g,
      locked = payload.can_edit === false || g.done || g.recount || r.off;
    const labels = {
      EXACT: tr('Same location and quantity', 'Même emplacement et même quantité'),
      MOVED: tr('Match in another location', 'Correspondance à un autre emplacement'),
      UNMATCHED_PHYSICAL: tr('No match · A proposed for usable units', 'Sans correspondance · A proposé pour les utilisables'),
      AMBIGUOUS: tr('Origin to confirm', 'Origine à confirmer'),
      MANUAL: tr('Manual allocation', 'Ventilation manuelle')
    };
    const found = r.stock[r.source],
      sourceLabel = found ? ' · ' + esc(found[0]) + ' / ' + found[1] : '';
    const orig = table([tr('Usable', 'Utilisable'), tr('Damaged', 'Endommagé'), tr('To verify', 'À vérifier'), tr('Obsolete', 'Obsolète')], '<tr>' + r.orig.map(x => '<td>' + num(x) + '</td>').join('') + '</tr>');
    const snap = r.stock.length ? table([tr('Location', 'Emplacement'), tr('Status', 'Statut'), tr('Qty', 'Qté')], r.stock.map(([w, k, v]) => '<tr><td>' + esc(w) + '</td><td>' + esc(k) + '</td><td>' + num(v) + '</td></tr>').join('')) : tr('No positive balances recorded.', 'Aucun solde positif enregistré.');
    const body = `<p><b>${esc(g.item)} · ${esc(g.name)}</b></p><div class="muted small">${esc(g.wh)} · ${esc(r.stamp)} · ${esc(g.uom)}</div><div class="info">${labels[matchType(r)] + sourceLabel}</div>
 <h3>${tr('Mobile count', 'Comptage mobile')}</h3>${orig}
 <h3>${tr('Recorded ERPNext balances', 'Soldes enregistrés dans ERPNext')}</h3>${snap}
 <label class="comment">${tr('Comment', 'Commentaire')}<input id="comment" type="text" maxlength="240" value="${esc(r.comment)}" ${locked ? 'readonly' : ''} placeholder="${locked ? '—' : tr('Optional', 'Facultatif')}"></label>`;
    modal(esc(r.s), body, (locked ? '' : btn('recount', tr('Recount', 'À recompter'), '', 'reset') + btn('restoreQty', tr('Restore count', 'Reprendre la session'))) + btn('close', tr('Close', 'Fermer'), 'blue'));
  }
  const signed = n => n > 0 ? '+' + num(n) : n < 0 ? '−' + num(-n) : '0';

  function displayValue(v,isDiff=false) {
    return v===null||v===undefined?'—':isDiff?signed(v):num(v);
  }
  function valuesWithTotal(a) {
    return a?[...a,known(a)?sum(a):null]:[null,null,null,null,null];
  }
  function cellText(n,delta) {
    const cl=n===null?'missing':delta?(n>0?'positive':n<0?'negative':'neutral'):'';
    return '<span class="'+cl+'">'+displayValue(n,delta)+'</span>';
  }
  function paintTable(r) {
    const dr=$('#drawer'),g=r.g, mobile=sessionMap(r), scroll=dr.scrollTop;
    const groups=[
      ['session','Session',g.physical],['erp','ERPNext',g.inventory],
      ['choice',tr('Choice','Choix'),g.locations],['diff',tr('Variance','Écart'),g.locations]
    ];
    const header='<thead><tr><th>'+btn('fold','','foldIcon','x',false,tr('Close detail','Fermer le détail'))+
      '</th>'+[...statuses,'Total'].map(s=>'<th scope="col">'+s+'</th>').join('')+'</tr></thead>';
    const tint={session:'#f1f4fa',erp:'#ecf8f3',choice:'#eaf2ff',diff:'#fff6e9'};
    const tableBody=groups.map(([key,label,places])=>{
      const open=r.expanded.has(key), count=places.length;
      const description=label+' · '+count+' '+(count===1?tr('location','emplacement'):tr('locations','emplacements'));
      const toggle='<button type="button" class="opener" data-act="expand:'+key+'" aria-expanded="'+open+'" aria-controls="children-'+key+'" title="'+esc(description)+'">'+
        icon('right')+'<span>'+label+'</span></button>';
      const head='<tbody class="parent '+key+'"><tr data-section="'+key+'" style="background-color:'+tint[key]+'"><th scope="row" style="font-weight:700">'+toggle+'</th>'+
        statuses.concat('Total').map((_,i)=>'<td id="agg-'+key+'-'+i+'"></td>').join('')+'</tr></tbody>';
      let children='';
      if(open) {
        children=places.map(w=>{
          const idx=g.locations.indexOf(w);
          const other=!r.physicalNames.includes(w)&&!r.originalStock.some(e=>e[0]===w);
          const absent=key==='session'&&!r.physicalNames.includes(w);
          const provenance=[...g.sources.get(w)].join(', ');
          const locked=!g.writable.includes(w);
          const originLabel=locked?tr('Reviewed on its own count line','À traiter sur sa propre ligne de comptage')+' · '+provenance:absent?tr('Other count, not added','Autre comptage, hors total')+' · '+provenance:provenance;
          const label='<th scope="row" title="'+esc(originLabel)+'"><span class="placeName">'+esc(w.replace(/ - MCO$/,''))+'</span>'+
            (absent||other?'<small class="fromOther">'+esc(provenance.split(', ').map(v=>v.replace(/^IS-[0-9]+-/, '…')).join(' · '))+'</small>':'')+'</th>';
          const editable=key==='choice'&&canEdit(r)&&g.writable.includes(w);
          let values;
          if(key==='session'||key==='erp') {
            const v=key==='session'?mobile[w]:r.erp[w];
            values=valuesWithTotal(v).map(n=>'<td>'+cellText(n,false)+'</td>').join('');
          } else if(key==='diff'){
            values=statuses.concat('Total').map((_,i)=>'<td id="diff-'+idx+'-'+i+'"></td>').join('');
          } else {
            values=statuses.map((status,i)=>{
              const x=r.cells[w][i];
              return '<td>'+(editable?'<input class="entry" type="text" inputmode="decimal" autocomplete="off" maxlength="15" data-loc="'+idx+'" data-quality="'+i+'" aria-label="'+esc(w)+' · '+status+'" placeholder="0" value="'+field(x)+'">':cellText(locked||r.off?null:x,false))+'</td>'
            }).join('')+'<td id="choice-total-'+idx+'"></td>';
          }
          return '<tr class="'+(locked?'referenceOnly':'')+'" data-warehouse="'+esc(w)+'">'+label+values+'</tr>';
        }).join('');
        if(!count)children='<tr><td colspan="6" class="nodata">'+tr('No positive balance recorded','Aucun solde positif enregistré')+'</td></tr>';
      }
      return head+'<tbody id="children-'+key+'" class="sub '+key+'" '+(open?'':'hidden')+'>'+children+'</tbody>';
    }).join('');
    dr.innerHTML='<table class="quality byWarehouse" aria-label="'+tr('Quantities by warehouse','Quantités par emplacement')+'">'+header+tableBody+'</table>';
    refreshSide();
    fitDetail();
    dr.scrollTop=scroll;
  }

  function refreshSide() {
    const r=active;
    if(!r||!$('#agg-choice-0'))return;
    const editable=canEdit(r);
    const available=hasChoice(r);
    const invalid=!!$('#layout .entry.wrong');
    const defaults=initialCells(r), mobile=sessionMap(r);
    const aggregates={
      session:r.source===null?null:totals(Object.values(mobile)),erp:r.sys,
      choice:available?r.q:null,diff:overallDiff(r)
    };
    for(const [key,a] of Object.entries(aggregates)){
      valuesWithTotal(a).forEach((x,i)=>{
        const cell=$('#agg-'+key+'-'+i);
        cell.innerHTML=cellText(x,key==='diff');
      });
    }
    r.g.locations.forEach((w,j)=>{
      const a=r.cells[w], total=$('#choice-total-'+j);
      if(total){
        total.textContent=available&&r.g.writable.includes(w)?num(sum(a)):'—';
        a.forEach((n,i)=>{
          const input=$('[data-loc="'+j+'"][data-quality="'+i+'"]');
          if(input){
            input.classList.toggle('edited',n!==null&&n!==defaults[w][i]);
          }
        });
      }
      if(r.expanded.has('diff'))valuesWithTotal(difference(r,w)).forEach((v,i)=>{
        const cell=$('#diff-'+j+'-'+i);
        const ignored=i<4&&v!==null&&v!==0&&!applicable(r,w,i);
        cell.innerHTML=cellText(v,true);
        cell.classList.toggle('notApplied',ignored);
        cell.title=ignored?tr('Comparison only. This remote balance is not cleared.',
          'Comparaison uniquement. Ce solde distant reste inchangé.'):'';

      });
    });
    const note=$('#leftNote'), delta=round(r.qty-detailTotal(r));
    const flags=[];
    if(r.off)flags.push(tr('Excluded','Exclue'));
    else if(r.g.done&&originPending(r))flags.push(tr('Set origin before generation','Origine requise avant génération'));
    else if(r.g.done)flags.push(tr('Validated','Validée')+(originalDecision(r.g)?' · v1':''));
    else if(r.g.recount)flags.push(tr('Recount','À recompter'));
    else if(invalid)flags.push(tr('Invalid quantity','Quantité invalide'));
    else{
      if (r.g.t===0 && delta) flags.push(tr('Fixed total','Total fixe'));
      if(delta)flags.push(num(Math.abs(delta))+(delta>0?tr(' to allocate',' à répartir'):tr(' too many',' en trop')));
      if(originPending(r))flags.push(tr('Set origin before generation','Origine requise avant génération'));
      if(!flags.length)flags.push(num(r.qty)+' '+r.g.uom);
    }
    note.textContent=flags.join(' · ');
    note.classList.toggle('warning',!r.off&&(!fullDist(r)||invalid||originPending(r)));
    $('#agg-choice-4').classList.toggle('over',available&&delta!==0);
    const prepareButton=$('[data-act="prepare"]');
    if(prepareButton)prepareButton.disabled=!editable||invalid||!fullDist(r)||originPending(r);
  }

  function help() {
    const hints = fr ? ['Cochez les lignes à exclure. Elles restent visibles, barrées en rouge. Pour les doublons identiques, vous pouvez changer la ligne proposée.', 'Corrigez Retenue dans le tableau. Détail ouvre ou replie la répartition, y compris sur les lignes barrées.', 'Session affecte les utilisables au statut proposé, les quantités à vérifier à Q et les pièces endommagées ou obsolètes à R. Sans correspondance, les utilisables vont en A.', 'Dépliez Session, ERPNext, Choix ou Écart pour consulter les emplacements. Le relevé sélectionné est prioritaire. Chaque solde apparaît une fois. Un tiret indique une donnée absente ou un emplacement géré par une autre ligne physique.', 'Dépliez Choix pour saisir A, Q, R et 5K. Les totaux sont automatiques. Le total des doublons identiques reste fixe. La préparation est facultative. Le total Choix doit égaler Retenue. Précisez les origines avant la génération.', 'Écart compare le choix au stock historique des emplacements modifiables. Un écart souligné sur un statut distant à 0 est indicatif. Seule une origine de déplacement confirmée autorise sa mise à zéro.', 'Un déplacement confirmé applique la différence du statut à son origine. Sans certitude, choisissez la ventilation manuelle ou demandez un recomptage dans le menu (…).', 'La somme A, Q, R et 5K doit égaler la quantité retenue. Préparer la décision conserve cette ligne et écarte les autres.', 'Enregistrer conserve le travail en cours dans ERPNext. Valider enregistre les décisions prêtes. Générer crée uniquement des brouillons après confirmation.'] : ['Check extra lines to exclude them. One line must remain per group.', 'Edit the retained amount in the grid. Details opens the quality table for any line.', 'Usable units take the suggested status or A. Verify goes to Q, damaged and obsolete to R.', 'Expand Choice to allocate A, Q, R, 5K. The total for identical duplicates is fixed. Preparation is optional. Choice must equal Retained. Resolve origins before generation. A location counted on another line is read-only. Variance compares editable locations. An underlined remote variance is informational only. Remote zeroes are applied only for a confirmed move.', 'A confirmed move applies the difference at the original location. Select manual allocation or request a recount when uncertain.', 'Allocate the retained quantity across A, Q, R and 5K. Prepare keeps the selected row.', 'Save stores work in ERPNext. Validate saves ready groups. Generation creates drafts only.'];
    modal(tr('Review guide', 'Guide de la revue'), '<ol class="helpList">' + hints.map(a => '<li>' + a + '</li>').join('') + '</ol>');
  }

  function resetGroup(g) {
    g.done = false;
    g.recount = false;
    g.when = null;
    g.rows.forEach(resetRow);
  }

  function stamp(g) {
    g.when = now();
    g.rows.forEach(r => {
      r.when = g.when;
    });
  }

  function setKeep(r) {
    for (const row of r.g.rows) {
      row.off = row !== r;
      if (row.off) row.prepared = false;
    }
  }

  function place(r) {
    tab = r.g.t;
    const v = views[tab] = defaults(tab);
    v.page = Math.floor(r.g.i / v.size);
    active = r;
    active.expanded.clear();
    $('#drawer').scrollTop=0;
    redraw();
    $('#r' + r.dom)?.scrollIntoView({
      block: 'nearest'
    });
  }

  function changeView(i) {
    tab = i;
    active = null;
    redraw();
    window.scrollTo(0, 0);
  }

  function closeDetail() {
    const old = active;
    active = null;
    refreshList();
    if (old) $('#r' + old.dom + ' .showDetail')?.focus({
      preventScroll: true
    });
  }

  function refreshList() {
    const s = $('#listing>.scroll'),
      t = s?.scrollTop || 0,
      x = s?.scrollLeft || 0;
    $('#listing').innerHTML = listing();
    renderSide();
    const fresh = $('#listing>.scroll');
    if (fresh) {
      fresh.scrollTop = t;
      fresh.scrollLeft = x;
    }
  }

  function prepare() {
    const r = active;
    if (!r || r.off || r.g.done || r.g.recount || !fullDist(r) || r.source === null || refTaken(r, r.source)) return;
    setKeep(r);
    r.prepared = true;
    r.edited = false;
    stamp(r.g);
    commit();
  }

  function flip(g, j) {
    const r = g.rows[j];
    if (g.done || g.recount || g.t === 2 || generated) return;
    if (g.t === 0) setKeep(r.off ? r : g.rows[(j + 1) % g.rows.length]);else {
      if (!r.off && keep(g).length === 1) {
        toast(tr('Uncheck another row first.', 'Décochez d’abord une autre ligne.'));
        refreshList();
        return;
      }
      r.off = !r.off;
    }
    for (const x of g.rows) x.prepared = false;
    stamp(g);
    mark();
    panel();
    foot();
  }

  function nextPending() {
    const gs = tabs[1],
      g = gs.find(g => g.i > chosen && !g.done) || gs.find(g => !g.done);
    if (!g) return;
    chosen = g.i;
    place(keep(g)[0]);
  }

  function moveWarning(groups) {
    const moving = groups.map(g => keep(g)[0]).filter(r => matchType(r) === 'MOVED');
    if (!moving.length) return '';
    const hint = tr('The selected origin will be adjusted to the retained balance for its status. Use the Moves filter to review before confirming.', 'Le solde de chaque origine sera ajusté à la quantité conservée pour son statut. Utilisez le filtre Déplacements pour vérifier ces propositions avant de confirmer.');
    const examples = moving.slice(0, 4).map(r => {
      const [wh, status, n] = r.stock[r.source];
      return '<li>' + esc(r.g.item) + ' · ' + esc(wh) + ' → ' + esc(r.g.wh) + ' · ' + num(n) + ' ' + esc(status) + ' · ' + tr('Remaining at source ', 'Reste à l’origine ') + num(r.cells[wh][statuses.indexOf(status)]) + '</li>';
    });
    return '<div class="info warn"><strong>' + num(moving.length) + ' ' + tr('relocation(s)', 'déplacement(s)') + '</strong><br>' + hint + '<ul>' + examples.join('') + '</ul>' + (moving.length > 4 ? '…' : '') + '</div>';
  }

  function approveTab() {
    const gs = tabs[tab].filter(g => !g.done),
      unresolved = gs.filter(blocked);
    if (!gs.length) return;
    if (unresolved.length) {
      const first = keep(unresolved[0]).find(r => !fullDist(r));
      place(first);
      first.expanded.add('choice');
      paintTable(first);
      toast(tr('Retained and Choice totals differ', 'Totaux Retenue et Choix différents') +
        ' · ' + num(unresolved.length) + ' · ' + first.g.item + ' (' + num(first.qty) + ' / ' + num(detailTotal(first)) + ')');
      return;
    }
    // Selection is a separate user decision. Never pick a winner for unequal counts.
    const undecided = gs.filter(selectionPending);
    if (undecided.length) {
      const first = undecided[0];
      place(keep(first)[0] || first.rows[0]);
      toast((first.recount ? tr('Resume the recount first.', 'Reprenez le recomptage en attente.') :
        tr('Keep one row per group.', 'Conservez une seule ligne par groupe.')) + ' · ' + first.item);
      return;
    }
    const pending = gs.filter(g => originPending(keep(g)[0])).length;
    const originNote = pending ? '<p>' + tr('Origins to set before generation', 'Origines à préciser avant génération') +
      ' · ' + num(pending) + '</p>' : '';
    const msg = tr('All groups in this tab, across all pages, will be validated and locked. Excluded rows will remain excluded. This cannot be reopened.', 'Tous les groupes de cet onglet, sur toutes les pages, seront validés et verrouillés. Les lignes exclues resteront exclues. Cette validation ne pourra pas être rouverte.');
    ask(names()[tab], msg + originNote + moveWarning(gs) + stats([[tr('Rows', 'Lignes'), gs.reduce((n, g) => n + g.rows.length, 0)], [tr('Retained', 'Retenues'), gs.length], [tr('Excluded', 'Exclues'), gs.reduce((n, g) => n + g.rows.length - 1, 0)]]), gs.some(g => matchType(keep(g)[0]) === 'MOVED') ? tr('Confirm including moves', 'Valider avec les déplacements') : tr('Validate and lock', 'Valider et verrouiller'), () => {
      if (gs.some(g => !ready(g))) return;
      const time = now();
      const previous = gs.map(g => [g, g.done, g.when]);
      for (const g of gs) { g.done = true; g.when = time; }
      active = null;
      mark();
      redraw();
      return task(async () => {
        try {
          await persist();
        } catch (error) {
          for (const [g, done, when] of previous) { g.done = done; g.when = when; }
          throw error;
        }
      });
    });
  }

  function summarize() {
    let selected = [],
      waiting = 0,
      skipped = 0;
    for (let g of flat) {
      const kept = keep(g);
      if (!ready(g)) {
        waiting++;
        continue;
      }
      skipped += g.rows.length - 1;
      let r = kept[0];
      selected.push({
        r,
        g
      });
    }
    let map = new Map();
    for (const row of selected) {
      let id = generationMode === 'tab' ? String(row.g.t) : row.r.s;
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(row);
    }
    return {
      selected,
      waiting,
      skipped,
      sessions: [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    };
  }
  let previewData,
    previewPage = 0,
    previewQuery = '',
    previewFinal = false;

  function preview(final = false, back = false) {
    previewFinal = final;
    if (!back) {
      previewPage = 0;
      previewQuery = '';
    }
    previewData = summarize();
    const {
        selected,
        skipped,
        sessions,
        waiting
      } = previewData,
      edits = selected.filter(x => mod(x.r)).length;
    const heading = generated ? tr('Drafts created', 'Brouillons créés') : final ? tr('Confirm generation', 'Confirmer la génération') : tr('Count session preview', 'Aperçu des comptages');
    const msg = generated ? tr('No stock posted.', 'Aucun mouvement de stock créé.') : final ? tr('Drafts only. Detail lines and confirmed moves', 'Brouillons uniquement. Lignes de détail et déplacements confirmés') + ' · ' + proposal.details + ' / ' + proposal.moves + ' · ' + esc(proposal.target_date) + ' · ' + statuses.map(k => k + ' ' + num(proposal.by_status[k])).join(' / ') : tr('Provisional selection, before stock roll-forward.', 'Sélection provisoire avant actualisation du stock.');
    let note = waiting ? tr(' Unresolved groups left out of this preview · ', ' Groupes en attente hors aperçu · ') + num(waiting) : '';
    let body = '<div class="muted">' + esc(campaign) + '</div>' + stats([[generationMode === 'tab' ? tr('Audit tabs', 'Onglets d’audit') : tr('Source sessions', 'Sessions sources'), sessions.length], [tr('Retained lines', 'Lignes retenues'), selected.length], [tr('Excluded lines', 'Lignes exclues'), skipped]]) + '<div class="info ' + (valid() ? 'green' : 'warn') + '">' + msg + note + '</div><div class="row apart"><h3>' + (generationMode === 'tab' ? tr('Breakdown by audit tab', 'Détail par onglet d’audit') : tr('Breakdown by session', 'Détail par session')) + '</h3><span class="small muted">' + num(edits) + units(edits, tr(' modified line', ' ligne modifiée'), tr(' modified lines', ' lignes modifiées')) + '</span></div><input type="search" id="psearch" value="' + esc(previewQuery) + '" placeholder="' + tr('Find a group or item', 'Rechercher un groupe ou un article') + '"><div id="pgrid" class="note"></div>';
    let action = generated ? '' : final ? btn('confirm', tr('Create drafts', 'Créer les brouillons'), 'blue', 'send') : valid() && payload.can_generate && payload.can_edit !== false ? btn('generate', tr('Generate Count Sessions', 'Générer les comptages'), 'blue', 'send') : '';
    modal(heading, body, btn('close', tr('Close', 'Fermer')) + action, true);
    drawPreview();
  }
  const previewLabel = key => generationMode === 'tab' ? names()[Number(key)] : key;
  const draftId = i => documents.get(previewData.sessions[i][0]) || '';

  function drawPreview() {
    let q = previewQuery.trim().toUpperCase();
    const group = previewData.sessions.map(([s, items], i) => ({
      s,
      items,
      i
    })).filter(({
      s,
      items,
      i
    }) => previewLabel(s).toUpperCase().includes(q) || generated && draftId(i).includes(q) || items.some(({
      g
    }) => g.item.toUpperCase().includes(q) || g.locations.some(w => w.toUpperCase().includes(q))));
    let max = Math.max(1, Math.ceil(group.length / 8));
    previewPage = Math.max(0, Math.min(previewPage, max - 1));
    let list = group.slice(previewPage * 8, previewPage * 8 + 8);
    $('#pgrid').innerHTML = table([...(generated ? [tr('Draft ID', 'Brouillon')] : []), generationMode === 'tab' ? tr('Audit tab', 'Onglet d’audit') : tr('Source session', 'Session source'), tr('Lines', 'Lignes'), tr('Modified', 'Modifiées'), tr('Locations', 'Emplacements'), ''], list.map(({
      s,
      items,
      i
    }) => '<tr>' + (generated ? '<td>' + esc(draftId(i)) + '</td>' : '') + '<td>' + btn('see:' + i, esc(previewLabel(s)), 'cellink') + '</td><td>' + num(items.length) + '</td><td>' + items.filter(x => mod(x.r)).length + '</td><td>' + new Set(items.flatMap(({g,r}) => g.writable.filter(w => appliedStatuses(r,w).length))).size + '</td><td>' + btn('see:' + i, '', 'iconbare tiny', 'right', false, tr('Open details', 'Ouvrir le détail') + ' ' + previewLabel(s)) + '</td></tr>').join('')) + '<div class="row apart"><span class="muted small">' + num(group.length) + (generationMode === 'tab' ? tr(' tabs', ' onglets') : tr(' sessions', ' sessions')) + '</span><div class="pages">' + btn('pprev', '', 'icon', 'left', previewPage === 0, tr('Previous', 'Précédent')) + (previewPage + 1) + ' / ' + max + btn('pnext', '', 'icon', 'right', previewPage + 1 >= max, tr('Next', 'Suivant')) + '</div></div>';
  }

  function previewSession(i) {
    const [s, items] = previewData.sessions[i];
    const body = items.map(({g,r},idx) => g.writable.map(w => {
      const applied = appliedStatuses(r, w);
      if (!applied.length) return '';
      const fields = statuses.map((status,k) =>
        '<td>'+ (applied.includes(status) ? num(r.cells[w][k]) : '—') + '</td>').join('');
      return '<tr><td>'+esc(g.item)+'</td><td>'+esc(w)+'</td>'+fields+
        '<td><b>'+num(sum(r.cells[w]))+'</b></td><td>'+
        btn('previewDetail:'+i+':'+idx,tr('Details','Détail'),'mini','pane')+'</td></tr>';
    }).join('')).join('');
    modal(esc((generated ? draftId(i)+' · ' : '')+previewLabel(s)),
      table([tr('Item','Article'),tr('Location','Emplacement'),...statuses,'Total',''],body),
      btn('back',tr('Back to preview','Retour à l’aperçu'),'','left'),true);
  }

  function action(cmd) {
    const [op, x, y] = cmd.split(':'),
      i = Number(x),
      j = Number(y),
      v = views[tab],
      gs = tabs[tab],
      g = gs[i];
    if (op === 'exit') return leave();
    if (payload.can_edit === false && ['save','generate','mode','confirm','resetTab','unlock','reopen','approve','approveOne','resume','unexclude','recount','restoreQty','prepare'].includes(op)) return;
    if (pendingJob || busy) return;
    if (op === 'close') {
      dlg.close();
      return;
    }
    if (op === 'yes') {
      const fn = lastAction;
      lastAction = null;
      dlg.close();
      if (fn) fn();
      return;
    }
    if (op === 'help') return help();
    if (op === 'previewDetail') {
      dlg.close();
      place(previewData.sessions[i][1][j].r);
      return;
    }
    if (op === 'fr' || op === 'en') {
      fr = op === 'fr';
      redraw();
      return;
    }
    if (op === 'tab') return changeView(i);
    if (op === 'save') return task(persist);
    if (op === 'exportExcel') return task(exportExcel);
    if (op === 'filters') {
      v.filters = !v.filters;
      panel();
      return;
    }
    if (op === 'blocked') {
      views[tab] = {
        ...defaults(tab),
        only: v.only === 'block' ? '' : 'block'
      };
      active = null;
      panel();
      return;
    }
    if (op === 'clear') {
      views[tab] = {
        ...defaults(tab),
        size: v.size
      };
      panel();
      return;
    }
    if (op === 'next' || op === 'prev') {
      active = null;
      v.page += op === 'next' ? 1 : -1;
      panel();
      window.scrollTo(0, 0);
      return;
    }
    if (op === 'detail') {
      if (active === g.rows[j]) return closeDetail();
      active = g.rows[j];
      active.expanded.clear();
      $('#drawer').scrollTop = 0;
      chosen = i;
      refreshList();
      const a = $('#drawer');
      if (a.getBoundingClientRect().top < 0 || a.getBoundingClientRect().bottom > innerHeight - 65) a.scrollIntoView({
        block: 'nearest'
      });
      return;
    }
    if(op==='expand'&&active){
      const sections=active.expanded;
      if(sections.has(x))sections.delete(x);else sections.add(x);
      paintTable(active);
      const button=$('[data-act="expand:'+x+'"]');
      button.focus({preventScroll:true});
      if(sections.has(x)){
        const drawer=$('#drawer'),row=button.closest('tr'),kids=$('#children-'+x);
        const bounds=drawer.getBoundingClientRect(),rect=kids.getBoundingClientRect();
        if(rect.bottom>bounds.bottom||row.getBoundingClientRect().top<bounds.top+43)
          drawer.scrollTop+=row.getBoundingClientRect().top-bounds.top-43;
      }
      return;
    }
    if (op === 'fold') return closeDetail();
    if (op === 'viewJson' && active) return jsonView(active);
    if (op === 'more' && active) return moreOptions();
    if (op === 'preview' || op === 'generate') {
      if (op === 'generate') return prepareFinal();
      return preview();
    }
    if (op === 'back') return preview(previewFinal, true);
    if (op === 'pnext' || op === 'pprev') {
      previewPage += op === 'pnext' ? 1 : -1;
      drawPreview();
      return;
    }
    if (op === 'see') return previewSession(i);
    if (generated) return;
    if (op === 'confirm' && valid()) return startGeneration();
    if (op === 'resetTab' && !full(tab)) return ask(tr('Reset tab?', 'Réinitialiser cet onglet ?'), tr('Remove unvalidated decisions in this tab, across all pages.', 'Les choix non validés de toutes les pages de cet onglet seront effacés.'), tr('Reset', 'Réinitialiser'), () => {
      gs.filter(group => !group.done).forEach(resetGroup);
      views[tab] = defaults(tab);
      commit();
    }, true);
    if (op === 'nextopen') return nextPending();
    if (op === 'approve') return approveTab();
    if (!active) return;
    const r = active,
      h = r.g;
    if (op === 'resume') {
      h.recount = false;
      stamp(h);
      commit(false);
      return;
    }
    if (h.done || h.recount) return;
    if (op === 'unexclude') {
      flip(h, r.j);
      return;
    }
    if (op === 'recount') {
      if (dlg.open) dlg.close();
      h.recount = true;
      stamp(h);
      commit();
      return;
    }
    if (op === 'restoreQty') {
      if (dlg.open) dlg.close();
      resetCells(r);
      r.qty = r.count;
      r.edited = true;
      r.prepared = false;
      mark();
      refreshList();
      return;
    }
    if (op === 'prepare') return prepare();
  }

  function updated(r) {
    r.edited = true;
    r.prepared = false;
    mark();
    updateMismatchCounter();
    const s = $('#decision' + r.dom);
    if (s) s.innerHTML = stateBadge(r);
    if (r === active) refreshSide();
  }
  const decimal = s => /^[0-9]{1,8}(?:[,.][0-9]{0,6})?$/.test(s.trim()) ? Number(s.trim().replace(',', '.')) : NaN;

  function assignInput(el) {
    const value = decimal(el.value);
    let r,
      quality = el.dataset.quality;
    if (el.dataset.total) {
      const [i, j] = el.dataset.total.split(':').map(Number);
      r = tabs[tab][i].rows[j];
    } else r = active;
    if (!r || r.off || r.g.done || r.g.recount || generated) return;
    const empty=quality!==undefined&&!el.value.trim();
    const invalid=!empty&&!Number.isFinite(value);
    el.classList.toggle('wrong',invalid);
    el.setAttribute('aria-invalid',String(invalid));
    if(invalid){if(active)refreshSide();return}
    if(quality!==undefined){
      if(!canEdit(r)||!r.expanded.has('choice'))return;
      const w=r.g.locations[Number(el.dataset.loc)],n=empty?0:value;
      if(!r.g.writable.includes(w))return;
      if(r.cells[w][+quality]!==n){
        r.cells[w][+quality]=n;
        r.q=totals(Object.values(r.cells));
        updated(r);
      }
    }else{
      if (value !== r.qty) {
        r.qty = value;
        el.classList.toggle('edited', r.qty !== r.count);
        updated(r);
      }
    }
    if (active) refreshSide();
  }
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.matches('.entry')) assignInput(el);
    if (el.id === 'find') {
      views[tab].search = el.value;
      views[tab].page = 0;
      refreshList();
    }
    if (el.id === 'psearch') {
      previewQuery = el.value;
      previewPage = 0;
      drawPreview();
    }
    if (el.id === 'comment' && active && !el.readOnly) {
      active.comment = el.value;
      updated(active);
    }
  });
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (el.matches('.entry')) {
      el.dataset.old = el.value;
      el.select();
    }
  });
  document.addEventListener('focusout', e => {
    const el = e.target;
    if (!el.matches('.entry') || !el.isConnected) return;
    if (el.classList.contains('wrong')) {
      el.value = el.dataset.old;
      assignInput(el);
      toast(tr('Invalid number. Previous value restored.', 'Quantité invalide. Valeur précédente rétablie.'));
    } else el.value = el.dataset.quality !== undefined && !el.value.trim() ? '0' : field(decimal(el.value));
  });
  document.addEventListener('change', e => {
    const el = e.target,
      v = views[tab];
    if (el.name === 'generation-mode' && (el.value === 'session' || el.value === 'tab') && el.checked) {
      if (generationMode !== el.value) {
        generationMode = el.value;
        mark();
      }
      return;
    }
    if (el.dataset.ex && payload.can_edit !== false) {
      const [i, j] = el.dataset.ex.split(':').map(Number);
      flip(tabs[tab][i], j);
      return;
    }
    if (el.id === 'origin' && active) {
      if (canCompleteOrigin(active)) {
        const next = el.value === '' ? null : Number(el.value);
        if (refTaken(active, next)) return;
        active.source = next;
        mark();
        redraw();
        return;
      }
      if (!canEdit(active)) return;
      if (changedAllocation(active) && !window.confirm(tr("Reset this allocation?", "Recalculer la répartition pour cette origine ?"))) {
        el.value = active.source === null ? '' : String(active.source);
        return;
      }
      active.source = el.value === '' ? null : Number(el.value);
      resetCells(active);
      updated(active);
      refreshList();
      return;
    }
    if (el.id === 'jump') {
      v.page = Math.floor(Number(el.value) || 1) - 1;
      active = null;
      panel();
      return;
    }
    const key = el.dataset.key;
    if (key) {
      v[key] = el.type === 'checkbox' ? el.checked : key === 'size' ? Number(el.value) : el.value;
      v.page = 0;
      active = null;
      panel();
    }
  });
  document.addEventListener('keydown', e => {
    if (dlg.open || busy || pendingJob) return;
    if (e.key === 'Escape' && !active) {
      leave();
      return;
    }
    const el = e.target;
    if (e.key === 'Escape' && active) {
      closeDetail();
      return;
    }
    if (e.key === 'Enter' && el.matches('.entry')) {
      e.preventDefault();
      const cells = all(el.dataset.total ? '[data-total]' : '[data-quality]'),
        next = cells[cells.indexOf(el) + (e.shiftKey ? -1 : 1)];
      if (next && !el.classList.contains('wrong')) next.focus();else el.blur();
    }
    if (el.id === 'jump' && e.key === 'Enter') el.blur();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      action('save');
    }
    if (e.key === '/' && !['SELECT', 'INPUT'].includes(el.tagName)) {
      e.preventDefault();
      $('#find').focus();
    }
  });
  document.addEventListener('click', e => {
    const row = e.target.closest('tr[data-section]');
    if (row && !e.target.closest('button')) return action('expand:' + row.dataset.section);
    const b = e.target.closest('button[data-act]');
    if (b && !b.disabled) action(b.dataset.act);
  });
  dlg.addEventListener('cancel', e => {
    if (pendingJob || busy) e.preventDefault();
  });
  load();
  redraw();
  return {
    isDirty: () => dirty,
    isBusy: () => busy || pendingJob,
    canLeave: () => {
      if (busy || pendingJob) {
        window.alert(tr("Wait for the current operation to finish.", "Attendez la fin de l’opération en cours."));
        return false;
      }
      return !dirty || window.confirm(tr("Discard unsaved edits?", "Quitter sans enregistrer les modifications ?"));
    }
  };
};

