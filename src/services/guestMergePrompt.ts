// src/services/guestMergePrompt.ts
// 2.6.0: when an admin approves a join request and the group already has a
// guest with a matching name ("Arun" the guest, "Arun Kumar" joining with
// Google), ask once whether they're the same person before approving.
// Yes → approveJoinRequest(..., {mergeGuestUid}) folds the guest's past
// expenses into the new member (see services/ledger/guestMerge.ts).

import AppAlert from './appAlert';
import {findGuestMatches} from './ledger/guestMerge';
import {GroupMember} from './ledger/types';

export type GuestAnswer = {merge: string | null} | 'cancel';

/** Resolves {merge: guestUid} (same person), {merge: null} (new person / no similar guest) or 'cancel'. */
export function askSameAsGuest(newcomerName: string, members: GroupMember[]): Promise<GuestAnswer> {
  const matches = findGuestMatches(members, newcomerName).slice(0, 2);
  if (!matches.length) {
    return Promise.resolve({merge: null});
  }
  return new Promise(resolve => {
    const names = matches.map(g => `"${g.displayName}"`).join(' or ');
    AppAlert.alert(
      `Is ${newcomerName} your guest ${names}?`,
      `If it's the same person, the guest's expenses and balance move to ${newcomerName}'s account, so they show up once. You can undo this later in Group settings.`,
      [
        ...matches.map(g => ({
          text: `Yes, same as "${g.displayName}"`,
          onPress: () => resolve({merge: g.uid}),
        })),
        {text: 'No, a different person', onPress: () => resolve({merge: null})},
        {text: 'Cancel', style: 'cancel' as const, onPress: () => resolve('cancel')},
      ],
    );
  });
}
