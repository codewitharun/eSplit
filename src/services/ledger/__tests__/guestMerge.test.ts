import {applyGuestMerges, findGuestMatches, memberLabels, mergeMap, withLabels} from '../guestMerge';
import {computeNetBalances} from '../debtSimplifier';
import {Expense, GroupMember, Settlement} from '../types';

const m = (uid: string, displayName: string, extra: Partial<GroupMember> = {}): GroupMember => ({
  uid, displayName, joinedAt: `2026-12-0${uid.length % 9 + 1}T00:00:00Z`, role: 'member', active: true, ...extra,
});
const exp = (paidBy: string, shares: Record<string, number>, extra: Partial<Expense> = {}): Expense => ({
  description: 'x', amount: Object.values(shares).reduce((a, b) => a + b, 0), currency: 'INR', category: 'food',
  paidBy, splitType: 'equal', shares, createdBy: paidBy, createdAt: '2026-12-01T00:00:00Z', ...extra,
});

describe('guest merge', () => {
  const me = m('me', 'Priya', {role: 'admin', joinedAt: '2026-12-01T00:00:00Z'});
  const guest = m('guest_1', 'Arun', {isGuest: true, joinedAt: '2026-12-02T00:00:00Z'});
  const arun = m('arun-uid', 'Arun Kumar', {joinedAt: '2026-12-05T00:00:00Z'});

  test('guest expenses, splits and settlements count as the real member after a merge', () => {
    const members = [me, {...guest, active: false, mergedInto: 'arun-uid'}, arun];
    const expenses = [
      exp('me', {me: 300, guest_1: 300}),
      exp('guest_1', {me: 100, guest_1: 100}, {splitType: 'exact', splitParams: {exactAmounts: {me: 100, guest_1: 100}}}),
      exp('arun-uid', {me: 50, 'arun-uid': 50, guest_1: 25}),
    ];
    const settlements: Settlement[] = [
      {fromUid: 'guest_1', toUid: 'me', amount: 100, currency: 'INR', createdAt: 'x'},
      {fromUid: 'guest_1', toUid: 'arun-uid', amount: 10, currency: 'INR', createdAt: 'x'}, // to himself: dropped
    ];
    const out = applyGuestMerges({members, expenses, settlements});
    expect(out.expenses[0].shares).toEqual({me: 300, 'arun-uid': 300});
    expect(out.expenses[1].paidBy).toBe('arun-uid');
    expect(out.expenses[1].splitParams?.exactAmounts).toEqual({me: 100, 'arun-uid': 100});
    expect(out.expenses[2].shares).toEqual({me: 50, 'arun-uid': 75}); // both in one expense: added up
    expect(out.settlements).toHaveLength(1);
    expect(out.settlements[0].fromUid).toBe('arun-uid');
    const net = computeNetBalances(
      ['me', 'arun-uid'],
      out.expenses.map(e => ({paidBy: e.paidBy, amount: e.amount, splits: e.shares})),
      out.settlements.map(s => ({fromUid: s.fromUid, toUid: s.toUid, amount: s.amount})),
    );
    expect(Math.round((net.me + net['arun-uid']) * 100) / 100).toBe(0);
    expect(net['guest_1'] ?? 0).toBe(0);
  });

  test('nothing changes without a merge, and the raw input is never mutated', () => {
    const snap = {members: [me, guest, arun], expenses: [exp('guest_1', {me: 1, guest_1: 1})], settlements: []};
    expect(applyGuestMerges(snap)).toBe(snap);
    const merged = {...snap, members: [me, {...guest, mergedInto: 'arun-uid'}, arun]};
    applyGuestMerges(merged);
    expect(snap.expenses[0].paidBy).toBe('guest_1');
  });

  test('merge chains are followed; unknown targets and loops are ignored', () => {
    expect(mergeMap([m('g1', 'A', {mergedInto: 'g2'}), m('g2', 'A', {mergedInto: 'r'}), m('r', 'A')])).toEqual({g1: 'r', g2: 'r'});
    expect(mergeMap([m('g1', 'A', {mergedInto: 'gone'})])).toEqual({});
    expect(mergeMap([m('a', 'A', {mergedInto: 'b'}), m('b', 'B', {mergedInto: 'a'})])).toEqual({});
  });

  test('finds the guest a newcomer probably is', () => {
    const members = [me, guest, m('guest_2', 'Rahul', {isGuest: true}), m('guest_3', 'arun  kumar', {isGuest: true})];
    expect(findGuestMatches(members, 'Arun Kumar').map(g => g.uid)).toEqual(['guest_3', 'guest_1']);
    expect(findGuestMatches(members, 'ARUN').map(g => g.uid)).toEqual(['guest_1', 'guest_3']);
    expect(findGuestMatches(members, 'Neha')).toEqual([]);
    expect(findGuestMatches([{...guest, mergedInto: 'x'}], 'Arun')).toEqual([]); // already merged
    expect(findGuestMatches([m('real', 'Arun')], 'Arun')).toEqual([]); // only guests
  });
});

describe('same-name labels', () => {
  test('unique names stay; duplicates become "(guest)" and 1, 2 by join order', () => {
    const members = [
      m('a', 'Arun Kumar', {joinedAt: '2026-12-01T00:00:00Z'}),
      m('b', 'arun kumar', {joinedAt: '2026-12-03T00:00:00Z'}),
      m('g', 'Arun Kumar', {isGuest: true, joinedAt: '2026-12-02T00:00:00Z'}),
      m('p', 'Priya'),
    ];
    expect(memberLabels(members)).toEqual({a: 'Arun Kumar 1', b: 'arun kumar 2', g: 'Arun Kumar (guest)', p: 'Priya'});
  });

  test('one real + one guest: only the guest is marked; a merged guest shows as the real member', () => {
    expect(memberLabels([m('a', 'Arun'), m('g', 'Arun', {isGuest: true})])).toEqual({a: 'Arun', g: 'Arun (guest)'});
    const after = memberLabels([m('a', 'Arun'), m('g', 'Arun', {isGuest: true, active: false, mergedInto: 'a'})]);
    expect(after).toEqual({a: 'Arun', g: 'Arun'});
  });

  test('withLabels only changes what is shown', () => {
    const list = [m('a', 'Arun'), m('g', 'Arun', {isGuest: true})];
    expect(withLabels(list).map(x => x.displayName)).toEqual(['Arun', 'Arun (guest)']);
    expect(list[1].displayName).toBe('Arun');
  });
});
