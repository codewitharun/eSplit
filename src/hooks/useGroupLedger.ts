// src/hooks/useGroupLedger.ts
// Live view of one group's ledger: members, expenses, settlements, and the
// derived net balances + minimum settle-up transfers. Every screen that
// shows "who owes what" (Activity, Balances, the group card in Groups)
// reads from this single hook instead of recomputing balances inline the
// way the old ExpenseTracker.js did.

import {useEffect, useMemo, useState} from 'react';
import {
  subscribeDeletedExpenses,
  subscribeExpenses,
  subscribeGroup,
  subscribeGroupMembers,
  subscribeSettlements,
} from '../data/ledger';
import {
  computeNetBalances,
  computePairwiseLedger,
} from '../services/ledger/debtSimplifier';
import {
  DeletedExpense,
  Expense,
  Group,
  GroupMember,
  Settlement,
  SimplifiedTransfer,
} from '../services/ledger/types';
import {applyGuestMerges, memberLabels, withLabels} from '../services/ledger/guestMerge';

export interface GroupLedger {
  loading: boolean;
  group: Group | null;
  members: GroupMember[];
  // Members who left (active: false on their groups/{id}/members/{uid}
  // doc) - kept separate from `members` so counts/balances/split pickers
  // only ever see current members, while the UI can still surface who's
  // gone (see Activity's "N people, M left").
  pastMembers: GroupMember[];
  // 2.6.0: guests folded into a member (shown with an Undo in settings)
  mergedGuests: GroupMember[];
  expenses: Expense[];
  settlements: Settlement[];
  // Expenses deleted by app versions that log deletions (newest first).
  deletedExpenses: DeletedExpense[];
  totalSpent: number;
  netBalances: Record<string, number>;
  transfers: SimplifiedTransfer[];
  memberName: (uid: string) => string;
}

export function useGroupLedger(groupId: string | null): GroupLedger {
  const [group, setGroup] = useState<Group | null>(null);
  // Raw subcollection contents - both current and departed members, since
  // memberName() needs to resolve names for both (an old expense can still
  // be `paidBy` someone who's since left).
  const [rawMembers, setAllMembers] = useState<GroupMember[]>([]);
  const [rawExpenses, setExpenses] = useState<Expense[]>([]);
  const [rawSettlements, setSettlements] = useState<Settlement[]>([]);
  const [rawDeleted, setDeletedExpenses] = useState<DeletedExpense[]>([]);
  // 2.6.0: guests merged into a member count as that member everywhere
  // (in memory only - see services/ledger/guestMerge.ts), and members who
  // share a name get told apart ("Arun Kumar 1/2", "Arun (guest)").
  const {expenses, settlements, deletedExpenses} = useMemo(
    () =>
      applyGuestMerges({
        members: rawMembers,
        expenses: rawExpenses,
        settlements: rawSettlements,
        deletedExpenses: rawDeleted,
      }),
    [rawMembers, rawExpenses, rawSettlements, rawDeleted],
  );
  const allMembers = useMemo(() => withLabels(rawMembers), [rawMembers]);
  const labels = useMemo(() => memberLabels(rawMembers), [rawMembers]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!groupId) {
      setGroup(null);
      setAllMembers([]);
      setExpenses([]);
      setSettlements([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsubGroup = subscribeGroup(groupId, setGroup);
    const unsubMembers = subscribeGroupMembers(groupId, setAllMembers);
    const unsubExpenses = subscribeExpenses(groupId, list => {
      setExpenses(list);
      setLoading(false);
    });
    const unsubSettlements = subscribeSettlements(groupId, setSettlements);
    const unsubDeleted = subscribeDeletedExpenses(groupId, setDeletedExpenses);
    return () => {
      unsubGroup();
      unsubMembers();
      unsubExpenses();
      unsubSettlements();
      unsubDeleted();
    };
  }, [groupId]);

  const members = useMemo(
    () => allMembers.filter(m => m.active !== false),
    [allMembers],
  );
  const pastMembers = useMemo(
    () => allMembers.filter(m => m.active === false && !m.mergedInto), // merged guests didn't "leave"
    [allMembers],
  );

  const mergedGuests = useMemo(() => rawMembers.filter(m => m.mergedInto), [rawMembers]);

  const memberIds = useMemo(() => members.map(m => m.uid), [members]);

  const netBalances = useMemo(
    () =>
      computeNetBalances(
        memberIds,
        expenses.map(e => ({
          paidBy: e.paidBy,
          amount: e.amount,
          splits: e.shares,
        })),
        settlements.map(s => ({
          fromUid: s.fromUid,
          toUid: s.toUid,
          amount: s.amount,
        })),
      ),
    [memberIds, expenses, settlements],
  );

  // "Who owes whom" now shows the direct, pair-by-pair ledger rather than
  // the old minimum-transaction simplification - users found the latter
  // confusing (a settle-up payment that didn't trace back to any shared
  // bill between that specific pair). netBalances above is UNCHANGED and
  // still drives every "you owe / you're owed" summary number - only the
  // transfer list shown here changes.
  const transfers = useMemo(
    () => computePairwiseLedger(expenses, settlements),
    [expenses, settlements],
  );

  const totalSpent = useMemo(
    () => expenses.reduce((sum, e) => sum + e.amount, 0),
    [expenses],
  );

  const memberName = (uid: string) =>
    labels[uid] || allMembers.find(m => m.uid === uid)?.displayName || 'Someone';

  return {
    loading,
    group,
    members,
    pastMembers,
    mergedGuests,
    expenses,
    settlements,
    deletedExpenses,
    totalSpent,
    netBalances,
    transfers,
    memberName,
  };
}
