// ─────────────────────────────────────────────────────────────
// OfflineBanner — Displays connectivity state & syncs queued actions
// ─────────────────────────────────────────────────────────────
import React, { useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, AppState } from 'react-native';
import { useOfflineStore } from '@/store/offlineStore';

export function OfflineBanner() {
  const { isOffline, isFlushing, pendingActions, checkAndFlush } = useOfflineStore();

  useEffect(() => {
    void checkAndFlush();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void checkAndFlush();
      }
    });

    const interval = setInterval(() => {
      const s = useOfflineStore.getState();
      if (s.isOffline || s.pendingActions.length > 0) {
        void s.checkAndFlush();
      }
    }, 15_000);

    return () => {
      sub.remove();
      clearInterval(interval);
    };
  }, [checkAndFlush]);

  if (!isOffline && pendingActions.length === 0) return null;

  return (
    <View style={[styles.banner, { backgroundColor: isOffline ? '#FEF3C7' : '#DCFCE7' }]}>
      <Text style={[styles.text, { color: isOffline ? '#92400E' : '#166534' }]}>
        {isOffline
          ? `📡 Offline mode${pendingActions.length > 0 ? ` · ${pendingActions.length} action(s) queued` : ''}`
          : isFlushing
          ? `🔄 Syncing ${pendingActions.length} queued action(s)…`
          : `✅ Back online · ${pendingActions.length} queued action(s) ready`}
      </Text>
      {pendingActions.length > 0 && !isFlushing && (
        <TouchableOpacity onPress={() => void checkAndFlush()} style={styles.retryBtn}>
          <Text style={styles.retryText}>Sync now</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  text: { fontSize: 12, fontWeight: '700', flex: 1 },
  retryBtn: {
    backgroundColor: 'rgba(0,0,0,0.08)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  retryText: { fontSize: 11, fontWeight: '800', color: '#111827' },
});
