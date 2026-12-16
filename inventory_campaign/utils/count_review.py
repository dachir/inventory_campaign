"""Pure rules shared by the campaign review, the custom report and the worker."""
from collections import defaultdict
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json

STATUSES = ("A", "Q", "R", "5K")
TYPES = ("Identical", "Different", "Unique")
FIELDS = ("qty_usable", "qty_damaged", "qty_to_verify", "qty_obsolete")
FIELD = "custom_review_decision_json"


def digest(value):
    encoded = json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str)
    return sha256(encoded.encode()).hexdigest()


def check(condition, message):
    if not condition:
        raise ValueError(message)


def qty(value, *, empty=False, stock=False):
    if empty and (value is None or str(value).strip() == ""):
        return 0.0
    try:
        n = Decimal(str(value).strip().replace(",", "."))
        check(n.is_finite() and abs(n) < 1000000000, "Quantité non valide ou hors limites.")
        check(stock or n >= 0, "La quantité doit être positive ou nulle.")
        rounded = n.quantize(Decimal("0.000001"))
        check(stock or n == rounded, "Six décimales maximum.")
        return float(rounded)
    except InvalidOperation as exc:
        raise ValueError("Quantité numérique requise.") from exc


def parse_json(raw, default):
    if raw in (None, ""):
        return default
    obj = json.loads(raw) if isinstance(raw, str) else raw
    check(isinstance(obj, type(default)), "Format JSON historique inconnu. Vérifier la source.")
    return obj


def history(details):
    """Evidence of a count and a repeated stock observation are different things."""
    ids, consumed = set(), set()
    for row in details:
        item = row["item_code"]
        consumed.add((item, (row["warehouse"] or "").strip(), row["quality_status"] or "A"))
        info = parse_json(row.get("source_inventory_json"), {})
        for part in info.get("sources") or []:
            if part.get("row_id"):
                ids.add(part["row_id"])
            ids.update(part.get("duplicate_row_ids") or [])
            match = part.get("matched_system") or {}
            if match.get("warehouse"):
                consumed.add((item, match["warehouse"].strip(), match.get("status") or "A"))
    return ids, consumed


def snapshot(row, consumed, physical, closed=None):
    item, wh = row["item_code"], row["warehouse"]
    entries = defaultdict(float)
    for entry in parse_json(row["system_stock_json"], []):
        check(isinstance(entry, dict), "Stock historique mal formé.")
        place = (entry.get("warehouse") or entry.get("location_warehouse") or "").strip()
        status = (entry.get("quality_status") or entry.get("status") or "A").strip()
        n = qty(entry.get("qty") if entry.get("qty") is not None else entry.get("actual_qty"), stock=True)
        if n <= 0:
            continue
        check(place and status in STATUSES, "Emplacement ou statut qualité historique inconnu.")
        if closed and (item, place) in closed:
            continue
        entries[place, status] = round(entries[place, status] + n, 6)
    result = []
    for (place, status), n in sorted(entries.items()):
        # Never generate the outgoing leg of a move on another physical count.
        reserved = (item, place, status) in consumed or (place != wh and (item, place) in physical)
        result.append([place, status, n, int(reserved)])
    return result


def distribution(values):
    return dict(zip(STATUSES, values, strict=True))


def projection(original, match):
    usable, damaged, verify, obsolete = original
    out = [0.0, verify, round(damaged + obsolete, 6), 0.0]
    k = STATUSES.index(match[1]) if match else 0
    out[k] = round(out[k] + usable, 6)
    return out


def candidates(line, wh):
    total = round(sum(line[2]), 6)
    options = [i for i, e in enumerate(line[4]) if not e[3] and e[2] == total]
    return [i for i in options if line[4][i][0] == wh] or options


def positions(groups, consumed):
    """Evidence for the drawer. Other physical groups are visible, never writable here.

    Do not append to line[4]: its order is part of the saved v1 origin index.
    Each selected snapshot wins over repeated observations of the same balance.
    """
    blocked = {(item, wh) for item, wh, _ in consumed}
    siblings = defaultdict(list)
    physical = set()
    for _, item, wh, lines in groups.values():
        physical.add((item, wh))
        siblings[item].extend((wh, line) for line in lines)
    result = {}
    for _, item, wh, lines in groups.values():
        observations = defaultdict(set)
        for place, line in siblings[item]:
            observations[place].add(line[1])
            for loc, *_ in line[4]:
                if (item, loc) not in blocked:
                    observations[loc].add(line[1])
        for selected in lines:
            seen = {}
            order = [selected] + [line for line in lines if line is not selected]
            order.extend(line for other, line in siblings[item] if other != wh)
            for line in order:
                for loc, status, amount, _ in line[4]:
                    if (item, loc) not in blocked:
                        seen.setdefault((loc, status), (amount, line[0]))
            places = []
            for loc in sorted(observations):
                mode = "local" if loc == wh else "physical" if (item, loc) in physical else "stock"
                values = [seen.get((loc, status), (0.0, None)) for status in STATUSES]
                erp = [n for n, _ in values] if any(n for n, _ in values) else None
                places.append([loc, mode, sorted(observations[loc]), erp,
                               [rid for _, rid in values]])
            result[selected[0]] = places
    return result


def _allocation(places, cells, totals):
    """Accept only named warehouses from the server snapshot, never a client stock basis."""
    check(isinstance(cells, list), "Répartition par emplacement manquante.")
    editable = [w for w, mode, *_ in places if mode != "physical"]
    check(len(cells) == len(editable), "Nombre d’emplacements incorrect.")
    result = {}
    for entry in cells:
        check(isinstance(entry, list) and len(entry) == 2, "Emplacement invalide.")
        name, amounts = entry
        check(isinstance(name, str) and name in editable and name not in result,
              "Emplacement inconnu, réservé ou répété.")
        check(isinstance(amounts, list) and len(amounts) == 4, "Ventilation A, Q, R, 5K attendue.")
        result[name] = [qty(n) for n in amounts]
    check([round(sum(a[i] for a in result.values()), 6) for i in range(4)] == totals,
          "Les totaux par statut ne correspondent pas aux emplacements.")
    return {wh: result[wh] for wh in editable}


def _warehouse_record(places, cells, record, resolved):
    rows = []
    system = [0.0] * 4
    known = any(row[3] for row in places)
    for wh, mode, sessions, erp, sources in places:
        local = mode == "local"
        old = erp or [0.0] * 4
        if erp:
            system = [round(n + m, 6) for n, m in zip(system, old, strict=True)]
        proposed = cells.get(wh)
        visible = record["corrected_qty"] is not None and (
            record["session_distribution"] is not None or record["final_distribution"] is not None
        )
        choice = proposed if visible else None
        # A suggested 0 outside the physical count is NOT an order to clear stock.
        # Only a confirmed MOVED origin authorises an outgoing remote leg.
        applied = []
        if resolved and proposed is not None:
            for i, status in enumerate(STATUSES):
                moved = (record["match_type"] == "MOVED" and record["matched_warehouse"] == wh
                         and record["matched_status"] == status)
                if proposed[i] or (local and old[i]) or moved:
                    applied.append(status)
        rows.append({
            "warehouse": wh, "mode": mode, "observed_in": sessions,
            "snapshot_row_ids": distribution(sources),
            "session": record["session_distribution"] if local else None,
            "erpnext": distribution(erp) if erp else None,
            "choice": distribution(choice) if choice is not None else None,
            "difference": distribution([round(n - old[i], 6) for i, n in enumerate(choice)])
                          if choice is not None and known else None,
            "applied_statuses": applied,
        })
    if resolved and not any(row["applied_statuses"] for row in rows):
        next(row for row in rows if row["mode"] == "local")["applied_statuses"] = ["A"]
    record["system_distribution"] = distribution(system) if known else None
    record["system_basis"] = "SNAPSHOT" if known else "NO_POSITIVE_BALANCE_RECORDED"
    record["warehouses"] = rows


def components(record):
    """Produce exactly one before/after pair per targeted warehouse and status."""
    if record["version"] == 2:
        for row in record["warehouses"]:
            for status in row["applied_statuses"]:
                yield (row["warehouse"], status, (row["erpnext"] or {}).get(status, 0),
                       row["choice"][status], row["snapshot_row_ids"].get(status))
        return
    # Unmodified 0.1.0 decisions keep the accounting semantics they were saved with.
    old = record["system_distribution"] or {}
    new = record["final_distribution"]
    keys = [s for s in STATUSES if new[s] or old.get(s)] or ["A"]
    for status in keys:
        yield record["location_warehouse"], status, old.get(status, 0), new[status], record["source_row_id"]
    if record["match_type"] == "MOVED":
        yield (record["matched_warehouse"], record["matched_status"], record["matched_qty"], 0,
               record["source_row_id"])


class Review:
    """Immutable source groups and editable state keyed by the first source row ID.

    A state is [phase, rows]. A row is [id, excluded, qty, allocation, origin,
    prepared, edited, comment, optional [[warehouse, [A,Q,R,5K]], ...]]. Origin is an index into a server-built snapshot.
    None = undecided, -1 = manual, nonnegative = exact or moved.
    """
    def __init__(self, campaign, rows, consumed):
        self.campaign = campaign
        self.data = [[], [], []]
        self.groups, self.states, self.records, self.raw = {}, {}, {}, {}
        grouped = defaultdict(list)
        self.consumed = set(consumed)
        closed = {(item, place) for item, place, _ in consumed}
        for row in rows:
            if (row["item_code"], row["warehouse"]) in closed:
                continue
            grouped[row["item_code"], row["warehouse"]].append(row)
            self.raw[row["row_id"]] = row
        for (item, wh), group in sorted(grouped.items()):
            first = group[0]
            lines = []
            for row in group:
                original = [qty(row.get(key), empty=True) for key in FIELDS]
                lines.append([row["row_id"], row["inventory_session"], original,
                              str(row.get("counted_at") or ""), snapshot(row, consumed, grouped, closed)])
            tab = 2 if len(lines) == 1 else int(any(r[2] != lines[0][2] for r in lines))
            key = first["row_id"]
            self.data[tab].append([item, wh, first.get("item_name") or "", first.get("uom") or "", lines])
            self.groups[key] = (tab, item, wh, lines)
        self.positions = positions(self.groups, consumed)
        for key, (tab, item, wh, lines) in self.groups.items():
            prior = [parse_json(self.raw[line[0]].get(FIELD), {}) for line in lines]
            # Changes in membership or in available origins invalidate the whole group.
            fingerprint = self._fingerprint(key, prior[0].get("version", 1))
            if all(p.get("fingerprint") == fingerprint for p in prior):
                self.states[key] = [prior[0]["phase"], [p["input"] for p in prior]]
                self.records.update({p["source_row_id"]: p for p in prior})
        self.base = digest(["quality-v2", campaign, self.data, self.positions, [(r["row_id"], str(r.get("historical_date"))) for r in rows]])

    def _fingerprint(self, key, version):
        tab, item, wh, lines = self.groups[key]
        basis = [tab, item, wh, lines]
        if version == 2:
            basis.append([self.positions[line[0]] for line in lines])
        return digest(basis)

    def revision(self):
        return digest([self.base, self.records])

    def apply(self, changes, user, timestamp, final=False):
        check(isinstance(changes, dict), "Format des corrections incorrect.")
        check(not set(changes).difference(self.groups), "Actualisez les groupes de la campagne.")
        # Failed validation must not leave even a partial tab in the working review.
        states = {**self.states, **changes}
        if final:
            check(self.groups and len(states) == len(self.groups), "La revue est incomplète.")
        used, targets = set(), set()
        updates, winners = {}, []
        for key, state in states.items():
            tab, item, wh, lines = self.groups[key]
            phase, inputs = state
            check(phase in ("Pending", "Recount", "Validated"), "Phase inconnue.")
            validated = phase == "Validated"
            check(not final or validated, "Validez d’abord les trois onglets.")
            check(isinstance(inputs, list) and len(inputs) == len(lines), "Groupe incomplet.")
            keep = 0
            check(all(isinstance(i, list) and len(i) in (8, 9) for i in inputs)
                  and len({len(i) for i in inputs}) == 1, "Version de ventilation incohérente.")
            version = 2 if len(inputs[0]) == 9 else 1
            fingerprint = self._fingerprint(key, version)
            for line, values in zip(lines, inputs, strict=True):
                rid, sid, original, stamp, stock = line
                name, off, amount, alloc, origin, prepared, edited, comment = values[:8]
                check(name == rid and all(type(v) is bool for v in (off, prepared, edited)),
                      "Identifiant ou choix de ligne incorrect.")
                check(isinstance(comment, str) and len(comment) <= 240, "Commentaire trop long.")
                check(isinstance(alloc, list) and len(alloc) == 4, "Quatre quantités sont attendues.")
                count = round(sum(original), 6)
                amount, alloc = qty(amount), [qty(q) for q in alloc]
                if version == 2:
                    cells = _allocation(self.positions[rid], values[8], alloc)
                check(tab != 0 or count == amount, "Quantité bloquée pour les doublons identiques.")
                check(tab != 2 or not off, "Une ligne unique ne peut pas être exclue.")
                options = candidates(line, wh)
                check(origin is None or (type(origin) is int and (origin == -1 or origin in options)),
                      "Origine invalide ou déjà traitée.")
                match = stock[origin] if origin is not None and origin >= 0 else None
                system = [0.0] * 4
                local = [e for e in stock if e[0] == wh]
                for _, status, n, reserved in local:
                    check(not reserved, "Une origine à cet emplacement a été consommée. Vérifiez l’historique.")
                    system[STATUSES.index(status)] = n
                keep += int(not off)
                resolved = not off and (validated or prepared)
                if resolved:
                    detail_total = round(sum(alloc), 6)
                    check(detail_total == amount,
                          f"{item} / {wh} : retenue {amount:.6f}, total du détail Choix {detail_total:.6f}.")
                    # Version 2 locks the actual choice, not the preparation flags.
                    # An ambiguous match never authorises an outgoing stock leg.
                    if version == 1 or not validated:
                        check(not edited and origin is not None, "Origine ou répartition à confirmer.")
                    if final:
                        check(origin is not None, f"Origine à préciser avant génération pour {item} / {wh}.")
                    if match:
                        ref = (item, match[0], match[1])
                        check(ref not in used, "Origine ERPNext déjà utilisée dans un autre groupe.")
                        used.add(ref)
                match_type = ("AMBIGUOUS" if origin is None else
                              ("EXACT" if match[0] == wh else "MOVED") if match else
                              "MANUAL" if options else "UNMATCHED_PHYSICAL")
                record = {
                    "version": version, "campaign": self.campaign, "phase": phase, "fingerprint": fingerprint,
                    "input": [rid, off, amount, alloc, origin, prepared, edited, comment],
                    "review_type": TYPES[tab], "review_status": phase,
                    "decision": "Exclude" if off else "Recount" if phase == "Recount" else "Keep" if resolved else None,
                    "source_inventory_session": sid, "source_row_id": rid, "item_code": item,
                    "location_warehouse": wh, "original_qty": count, "corrected_qty": None if off else amount,
                    "session_distribution": distribution(projection(original, match)) if origin is not None else None,
                    "system_distribution": distribution(system) if local else None,
                    "system_basis": "SNAPSHOT" if local else "NO_POSITIVE_BALANCE_RECORDED",
                    "final_distribution": distribution(alloc) if resolved else None,
                    "match_type": match_type, "matched_warehouse": match[0] if match else None,
                    "matched_status": match[1] if match else None, "matched_qty": match[2] if match else None,
                    "comments": comment, "reviewed_by": user, "reviewed_at": timestamp,
                    "inventory_count_session": None,
                }
                if version == 2:
                    record["input"].append([[w, a] for w, a in cells.items()])
                    # Reserve the explicit targets even if the origin is still blank.
                    # Only a MOVED match can add an outgoing remote zero.
                    _warehouse_record(self.positions[rid], cells, record, resolved)
                if resolved:
                    for place, status, *_ in components(record):
                        target = (item, place, status)
                        check(target not in targets and target not in self.consumed,
                              f"Stock déjà attribué ou traité pour {item} / {place} / {status}.")
                        targets.add(target)
                prior = self.records.get(rid)
                # Do not re-stamp the excluded siblings or the original quantity approval.
                unchanged = prior and prior["phase"] == "Validated" and prior["input"] == values
                if key in changes and not unchanged:
                    if prior and prior["phase"] == "Validated" and prior["match_type"] == "AMBIGUOUS":
                        record.update(reviewed_at=prior["reviewed_at"], reviewed_by=prior["reviewed_by"],
                                      origin_confirmed_at=timestamp, origin_confirmed_by=user)
                    updates[rid] = record
                else:
                    prior = self.records[rid]
                    check(all(prior.get(k) == v for k, v in record.items()
                              if k not in ("reviewed_at", "reviewed_by")), "Décision incohérente, rechargez la revue.")
                    record = prior
                if validated and not off:
                    winners.append((key, record))
            check(keep == 1 if validated or tab != 1 else keep >= 1, "Conservez une ligne par groupe.")
        self.states.update(changes)
        self.records.update(updates)
        return updates, winners

    def plan(self):
        """One draft per retained source session, no repeated stock keys."""
        _, winners = self.apply({}, None, None, final=True)
        sessions = defaultdict(list)
        assigned = set()
        for key, decision in winners:
            sid, rid = decision["source_inventory_session"], decision["source_row_id"]
            _, item, wh, lines = self.groups[key]
            for place, status, before, after, snapshot_id in components(decision):
                unique = (item, place, status)
                check(unique not in assigned, "Clé de stock utilisée deux fois.")
                assigned.add(unique)
                sessions[sid].append({
                    "key": unique, "before": before, "after": after, "decision": decision,
                    "group": key, "snapshot_id": snapshot_id, "others": [line[0] for line in lines if line[0] != rid],
                    "date": self.raw[rid]["historical_date"], "uom": self.raw[rid].get("uom"),
                    "snapshot_date": self.raw[snapshot_id]["historical_date"] if snapshot_id else None,
                })
        return dict(sessions)
