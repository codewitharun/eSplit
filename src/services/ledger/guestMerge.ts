// src/services/ledger/guestMerge.ts
// Guest → real member merge (2.6.0) and same-name labels.
//
// MERGE, additive only (prod rule): merging guest "Arun" into the real
// Arun who joined later writes two NEW optional fields on the guest's
// members/{guestUid} doc - `mergedInto: <real uid>` (+ mergedAt/mergedBy)
// and active: false. No expense, split or settlement document is touched.
// Every read goes through applyGuestMerges(), which rewrites the guest's
// uid to the real uid in memory (paidBy, shares, splitParams, settlements),
// so balances, Activity, exports and the AI all see ONE person. Undo =
// remove the field (unmergeGuest in data/ledger.ts). Older app versions
// don't know the field: they show the guest as a former member with their
// own balance until they update (force update covers that).
//
// LABELS: two people with the same name in one group ("Arun Kumar" twice)
// were impossible to tell apart in "Paid by". memberLabels() keeps unique
// names as they are and makes duplicates distinct: a guest gets
// "(guest)", real members get "1", "2"… in the order they joined.

import {DeletedExpense, Expense, GroupMember, Settlement, SplitParams} from './types';

/** guest uid → the uid it was merged into (chains followed, loops and unknown targets ignored). */
export function mergeMap(members: GroupMember[]): Record<string, string> {
  const byUid = new Map(members.map(m => [m.uid, m]));
  const out: Record<string, string> = {};
  for (const m of members) {
    let target = m.mergedInto;
    const seen = new Set([m.uid]);
    while (target && byUid.get(target)?.mergedInto && !seen.has(target)) {
      seen.add(target);
      target = byUid.get(target)!.mergedInto;
    }
    if (target && byUid.has(target) && !seen.has(target)) {
      out[m.uid] = target;
    }
  }
  return out;
}

function remapRecord(
  rec: Record<string, number> | undefined,
  map: Record<string, string>,
): Record<string, number> | undefined {
  if (!rec) {
    return rec;
  }
  const out: Record<string, number> = {};
  for (const [uid, v] of Object.entries(rec)) {
    const to = map[uid] ?? uid;
    out[to] = Math.round(((out[to] ?? 0) + v) * 100) / 100; // guest + real in one expense: add up
  }
  return out;
}

function remapParams(p: SplitParams | undefined, map: Record<string, string>): SplitParams | undefined {
  if (!p) {
    return p;
  }
  return {
    ...p,
    ...(p.exactAmounts ? {exactAmounts: remapRecord(p.exactAmounts, map)} : {}),
    ...(p.percentages ? {percentages: remapRecord(p.percentages, map)} : {}),
    ...(p.shares ? {shares: remapRecord(p.shares, map)} : {}),
  };
}

export function remapExpense<T extends Expense | DeletedExpense>(e: T, map: Record<string, string>): T {
  const touches =
    map[e.paidBy] || map[e.createdBy] || Object.keys(e.shares || {}).some(u => map[u]);
  if (!touches) {
    return e;
  }
  const out = {
    ...e,
    paidBy: map[e.paidBy] ?? e.paidBy,
    createdBy: map[e.createdBy] ?? e.createdBy,
    shares: remapRecord(e.shares, map) ?? {},
  } as T;
  if ('splitParams' in e && (e as Expense).splitParams) {
    (out as Expense).splitParams = remapParams((e as Expense).splitParams, map);
  }
  return out;
}

export function remapSettlements(list: Settlement[], map: Record<string, string>): Settlement[] {
  return list
    .map(s => ({...s, fromUid: map[s.fromUid] ?? s.fromUid, toUid: map[s.toUid] ?? s.toUid}))
    .filter(s => s.fromUid !== s.toUid); // guest ↔ the same person: not a payment any more
}

/** Everything a screen reads, with merged guests folded into their real member. */
export function applyGuestMerges<
  S extends {members: GroupMember[]; expenses: Expense[]; settlements: Settlement[]; deletedExpenses?: DeletedExpense[]},
>(snap: S): S {
  const map = mergeMap(snap.members);
  if (!Object.keys(map).length) {
    return snap;
  }
  return {
    ...snap,
    expenses: snap.expenses.map(e => remapExpense(e, map)),
    settlements: remapSettlements(snap.settlements, map),
    ...(snap.deletedExpenses ? {deletedExpenses: snap.deletedExpenses.map(e => remapExpense(e, map))} : {}),
  };
}

export const normalizeName = (name: string) =>
  (name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Guests who are probably this newcomer: same name ("arun kumar" = "Arun Kumar"), the same first name
 * ("Arun" vs "Arun Kumar"), or one name's words all inside the other's. Best matches first.
 */
export function findGuestMatches(members: GroupMember[], newcomerName: string): GroupMember[] {
  const n = normalizeName(newcomerName);
  if (!n) {
    return [];
  }
  const nw = n.split(' ');
  const scored: [GroupMember, number][] = [];
  for (const g of members) {
    if (!g.isGuest || g.active === false || g.mergedInto) {
      continue;
    }
    const gn = normalizeName(g.displayName);
    if (!gn) {
      continue;
    }
    const gw = gn.split(' ');
    let score = 0;
    if (gn === n) {
      score = 3;
    } else if (gw.every(w => nw.includes(w)) || nw.every(w => gw.includes(w))) {
      score = 2;
    } else if (gw[0] === nw[0] && gw[0].length >= 3) {
      score = 1;
    }
    if (score) {
      scored.push([g, score]);
    }
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([g]) => g);
}

/** uid → the name to show. Unique names unchanged; duplicates get "(guest)" or 1, 2… by join order. */
export function memberLabels(members: GroupMember[]): Record<string, string> {
  const shown = members.filter(m => !m.mergedInto);
  const groups = new Map<string, GroupMember[]>();
  for (const m of shown) {
    const key = normalizeName(m.displayName) || m.uid;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Record<string, string> = {};
  for (const list of groups.values()) {
    if (list.length === 1) {
      out[list[0].uid] = list[0].displayName || 'Someone';
      continue;
    }
    const real = list.filter(m => !m.isGuest).sort((a, b) => (a.joinedAt || '').localeCompare(b.joinedAt || ''));
    const guests = list.filter(m => m.isGuest).sort((a, b) => (a.joinedAt || '').localeCompare(b.joinedAt || ''));
    real.forEach((m, i) => {
      out[m.uid] = real.length === 1 ? m.displayName : `${m.displayName} ${i + 1}`;
    });
    guests.forEach((m, i) => {
      out[m.uid] = `${m.displayName} (guest${guests.length > 1 ? ` ${i + 1}` : ''})`;
    });
  }
  // a merged guest's old uid resolves to the person it became
  const map = mergeMap(members);
  for (const [g, to] of Object.entries(map)) {
    out[g] = out[to] ?? out[g];
  }
  return out;
}

/** Members with displayName replaced by their label (for pickers and lists; never written back). */
export function withLabels(members: GroupMember[]): GroupMember[] {
  const labels = memberLabels(members);
  return members.map(m => (labels[m.uid] && labels[m.uid] !== m.displayName ? {...m, displayName: labels[m.uid]} : m));
}
