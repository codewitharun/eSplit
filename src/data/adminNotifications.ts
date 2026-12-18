// src/data/adminNotifications.ts
// Read-only access to users/{uid}/notifications - personal messages sent
// from the admin panel's "Send a notification" page
// (esplit-backend/routes/admin.js), persisted there specifically so they
// show up here even on a device where the push itself never arrived
// (missing/stale token, app killed, etc). Purely additive read access;
// nothing on the mobile side ever writes to this subcollection.

import {
  collection,
  limit,
  orderBy,
  query,
  type Timestamp,
} from '@react-native-firebase/firestore';
import {db} from './firebase';
import {listenQuery} from './realtime';

export interface AdminNotification {
  id: string;
  title: string;
  body: string;
  type: string;
  createdAt: string; // ISO timestamp, converted from Firestore's Timestamp
}

// Messages are shown for 7 days. The backend deletes older ones daily
// (esplit-backend /cron/cleanup-notifications); hiding them here too means
// they disappear on time even before that job has run.
const SHOW_DAYS = 7;

function toIso(value: Timestamp | undefined): string {
  return value ? value.toDate().toISOString() : new Date(0).toISOString();
}

export function subscribeAdminNotifications(
  uid: string,
  onChange: (notifications: AdminNotification[]) => void,
  onError?: (error: Error) => void,
): () => void {
  return listenQuery(
    query(
      collection(db(), 'users', uid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(50),
    ),
      snap => {
        const since = Date.now() - SHOW_DAYS * 86_400_000;
        onChange(
          snap.docs
            .map(d => {
              const data = d.data();
              return {
                id: d.id,
                title: data.title,
                body: data.body,
                type: data.type || 'admin',
                createdAt: toIso(data.createdAt),
              } as AdminNotification;
            })
            // a just-sent message has no server time yet (epoch): keep it
            .filter(n => {
              const t = Date.parse(n.createdAt);
              return t === 0 || t >= since;
            }),
        );
      },
    err => onError?.(err as unknown as Error),
  );
}
