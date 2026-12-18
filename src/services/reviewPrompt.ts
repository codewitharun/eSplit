// Asks for a Play Store rating at a happy moment, rarely, and never twice in
// a row. Google's in-app review sheet has its own hidden quota on top of this
// (it may silently not show), so these limits are ours, not a guarantee.
//
//   - only after 3 happy moments (settle-ups or new expenses)
//   - at most 2 asks per install, at least 120 days apart
//   - nothing is shown in development builds
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';

const KEY = 'reviewPrompt.v1';
const MIN_MOMENTS = 3;
const MAX_ASKS = 2;
const GAP_MS = 120 * 24 * 60 * 60 * 1000;
// after the success toast / animation, not on top of it
const DELAY_MS = 1500;

type State = {moments: number; asks: number; lastAsk: number};

async function readState(): Promise<State> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as Partial<State>) : {};
    return {moments: s.moments ?? 0, asks: s.asks ?? 0, lastAsk: s.lastAsk ?? 0};
  } catch {
    return {moments: 0, asks: 0, lastAsk: 0};
  }
}

/** Call after a happy moment. Fire and forget: never throws, never blocks. */
export function noteHappyMoment(): void {
  void (async () => {
    try {
      const s = await readState();
      s.moments += 1;
      const due =
        !__DEV__ &&
        s.moments >= MIN_MOMENTS &&
        s.asks < MAX_ASKS &&
        Date.now() - s.lastAsk >= GAP_MS;
      if (due && (await StoreReview.isAvailableAsync()) && (await StoreReview.hasAction())) {
        s.asks += 1;
        s.lastAsk = Date.now();
        s.moments = 0;
        await AsyncStorage.setItem(KEY, JSON.stringify(s));
        setTimeout(() => {
          StoreReview.requestReview().catch(() => {});
        }, DELAY_MS);
        return;
      }
      await AsyncStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      // a rating prompt is never worth an error
    }
  })();
}
