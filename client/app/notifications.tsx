// ─────────────────────────────────────────────────────────────
// Notification Inbox — Phase 11
// Displays Ride Alert matches, community approvals & trip updates
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { notificationsApi, UserNotification } from '@/services/api';

function iconForType(type: string): string {
  switch (type) {
    case 'ride_alert_match':
      return '🔔';
    case 'community_approved':
      return '🎉';
    case 'community_rejected':
      return 'ℹ️';
    case 'sos':
      return '🚨';
    default:
      return '📩';
  }
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { theme } = useThemeStore();
  const c = theme.colors;

  const [items, setItems] = useState<UserNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadInbox = useCallback(async () => {
    try {
      const res = await notificationsApi.list(40);
      setItems(res.items);
      setUnreadCount(res.unread_count);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  const handleMarkAll = async () => {
    try {
      await notificationsApi.markAllRead();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const handleOpenItem = async (item: UserNotification) => {
    if (!item.is_read) {
      notificationsApi.markRead(item.id).catch(() => {});
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)));
      setUnreadCount((cnt) => Math.max(0, cnt - 1));
    }

    if (item.type === 'ride_alert_match') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      router.push('/search-rides' as any);
    } else if (item.type === 'community_approved') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      router.push('/(tabs)/community' as any);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: c.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={[styles.backIcon, { color: c.text }]}>←</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: c.text }]}>Notifications</Text>
          <Text style={[styles.headerSub, { color: c.textSecondary }]}>
            {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
          </Text>
        </View>
        {unreadCount > 0 && (
          <TouchableOpacity
            style={[styles.readAllBtn, { backgroundColor: c.accentMuted }]}
            onPress={() => void handleMarkAll()}
          >
            <Text style={[styles.readAllText, { color: c.accent }]}>Mark all read</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={c.accent} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadInbox();
              }}
              tintColor={c.accent}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          {items.length === 0 ? (
            <View style={[styles.emptyBox, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={{ fontSize: 38 }}>🔔</Text>
              <Text style={[styles.emptyTitle, { color: c.text }]}>No notifications yet</Text>
              <Text style={[styles.emptySub, { color: c.textSecondary }]}>
                Create a Ride Alert when no rides match your route and we will notify you right away when a driver publishes one.
              </Text>
            </View>
          ) : (
            items.map((item) => (
              <TouchableOpacity
                key={item.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: item.is_read ? c.surface : c.accentMuted,
                    borderColor: item.is_read ? c.border : c.accent,
                  },
                ]}
                onPress={() => void handleOpenItem(item)}
                activeOpacity={0.8}
              >
                <View style={styles.cardRow}>
                  <Text style={styles.icon}>{iconForType(item.type)}</Text>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.title, { color: c.text }]}>{item.title}</Text>
                      {!item.is_read && <View style={[styles.unreadDot, { backgroundColor: c.accent }]} />}
                    </View>
                    <Text style={[styles.body, { color: c.textSecondary }]}>{item.body}</Text>
                    <Text style={[styles.time, { color: c.textMuted }]}>
                      {new Date(item.created_at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: { padding: 4 },
  backIcon: { fontSize: 20 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSub: { fontSize: 12 },
  readAllBtn: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  readAllText: { fontSize: 12, fontWeight: '700' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 16, gap: 10 },
  emptyBox: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    gap: 8,
    marginTop: 20,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 20 },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
  },
  cardRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: { fontSize: 22, marginTop: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 14, fontWeight: '700', flex: 1 },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  body: { fontSize: 13, lineHeight: 19 },
  time: { fontSize: 11, marginTop: 2 },
});
