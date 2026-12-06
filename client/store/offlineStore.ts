// ─────────────────────────────────────────────────────────────
// offlineStore — Persistent action queue & reachability tracking
// Automatically flushes queued ratings, cash-ack & safe-arrival actions
// ─────────────────────────────────────────────────────────────
import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { bookingApi, liveApi, ratingsApi, healthApi } from '@/services/api';

const QUEUE_KEY = 'rc_offline_queue_v1';

export type NewQueuedAction =
  | {
      type: 'rate_booking';
      bookingId: string;
      payload: { rating: number; tags: string[]; comment?: string };
    }
  | {
      type: 'cash_ack';
      bookingId: string;
    }
  | {
      type: 'safe_arrival';
      bookingId: string;
    };

export type QueuedAction = NewQueuedAction & { id: string; createdAt: string };

export function isNetworkFailure(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('network error') ||
    msg.includes('timed out') ||
    msg.includes('abort')
  );
}

interface OfflineState {
  isOffline: boolean;
  isFlushing: boolean;
  pendingActions: QueuedAction[];
  setOffline: (val: boolean) => void;
  enqueue: (action: NewQueuedAction) => Promise<void>;
  hydrate: () => Promise<void>;
  checkAndFlush: () => Promise<number>;
}

async function persistQueue(actions: QueuedAction[]): Promise<void> {
  try {
    await SecureStore.setItemAsync(QUEUE_KEY, JSON.stringify(actions));
  } catch {
    // fallback silently
  }
}

export const useOfflineStore = create<OfflineState>((set, get) => ({
  isOffline: false,
  isFlushing: false,
  pendingActions: [],

  setOffline: (val) => set({ isOffline: val }),

  hydrate: async () => {
    try {
      const raw = await SecureStore.getItemAsync(QUEUE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as QueuedAction[];
        if (Array.isArray(parsed)) set({ pendingActions: parsed });
      }
    } catch {
      // ignore corrupt store
    }
  },

  enqueue: async (action) => {
    const entry = {
      ...action,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
    } as QueuedAction;
    const next = [...get().pendingActions, entry];
    set({ pendingActions: next, isOffline: true });
    await persistQueue(next);
  },

  checkAndFlush: async () => {
    try {
      await healthApi.check();
      set({ isOffline: false });
    } catch {
      set({ isOffline: true });
      return 0;
    }

    const current = get().pendingActions;
    if (current.length === 0 || get().isFlushing) return 0;

    set({ isFlushing: true });
    const remaining: QueuedAction[] = [];
    let syncedCount = 0;

    for (const item of current) {
      try {
        if (item.type === 'rate_booking') {
          await ratingsApi.rate(item.bookingId, item.payload);
        } else if (item.type === 'cash_ack') {
          await bookingApi.acknowledgeCash(item.bookingId);
        } else if (item.type === 'safe_arrival') {
          await liveApi.safeArrival(item.bookingId);
        }
        syncedCount += 1;
      } catch (err) {
        if (isNetworkFailure(err)) {
          remaining.push(item);
          set({ isOffline: true });
        }
        // 4xx domain errors (e.g. ALREADY_RATED) are discarded so queue does not loop forever
      }
    }

    set({ pendingActions: remaining, isFlushing: false });
    await persistQueue(remaining);
    return syncedCount;
  },
}));
