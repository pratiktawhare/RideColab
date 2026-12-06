// ─────────────────────────────────────────────────────────────
// Carpool Pools & Ride-Turn Tally Screen — Phase 12
// Informal buddy groups; tracks turns cleanly with ₹0 handled by app
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { AppButton } from '@/components/AppButton';
import { poolsApi, PoolSummary, PoolDetail } from '@/services/api';

export default function PoolsScreen() {
  const router = useRouter();
  const { theme } = useThemeStore();
  const c = theme.colors;

  const [pools, setPools] = useState<PoolSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PoolDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [poolName, setPoolName] = useState('');
  const [poolDesc, setPoolDesc] = useState('');

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinCode, setJoinCode] = useState('');

  const [turnNote, setTurnNote] = useState('');

  const loadPools = useCallback(async () => {
    try {
      const list = await poolsApi.list();
      setPools(list);
      setSelectedId((prev) => (prev && list.some((p) => p.id === prev) ? prev : list[0]?.id ?? null));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPools();
  }, [loadPools]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    poolsApi.detail(selectedId).then(setDetail).catch(() => {});
  }, [selectedId, pools]);

  const handleCreate = async () => {
    if (poolName.trim().length < 2) {
      Alert.alert('Name required', 'Enter at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      const created = await poolsApi.create({ name: poolName.trim(), description: poolDesc.trim() || undefined });
      setShowCreateModal(false);
      setPoolName('');
      setPoolDesc('');
      await loadPools();
      setSelectedId(created.id);
    } catch (e) {
      Alert.alert('Failed', e instanceof Error ? e.message : 'Could not create pool');
    } finally {
      setSaving(false);
    }
  };

  const handleJoinCode = async () => {
    if (!joinCode.trim()) return;
    setSaving(true);
    try {
      const joined = await poolsApi.joinByCode(joinCode.trim());
      setShowJoinModal(false);
      setJoinCode('');
      await loadPools();
      setSelectedId(joined.id);
    } catch (e) {
      Alert.alert('Not found', e instanceof Error ? e.message : 'Invalid invite code');
    } finally {
      setSaving(false);
    }
  };

  const handleLogMyTurn = async (driverId?: string) => {
    if (!selectedId) return;
    setSaving(true);
    try {
      await poolsApi.logTurn(selectedId, {
        driver_id: driverId,
        notes: turnNote.trim() || 'Shared commute turn',
        settled_in_person: true,
      });
      setTurnNote('');
      const refreshed = await poolsApi.detail(selectedId);
      setDetail(refreshed);
      await loadPools();
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Could not log turn');
    } finally {
      setSaving(false);
    }
  };

  const handleLeave = (pool: PoolSummary) => {
    Alert.alert(`Leave ${pool.name}?`, 'You can rejoin anytime with its invite code.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          await poolsApi.leave(pool.id);
          await loadPools();
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: c.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={[styles.backIcon, { color: c.text }]}>←</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: c.text }]}>Buddy Carpool Pools</Text>
          <Text style={[styles.sub, { color: c.textSecondary }]}>Turn-based sharing · ₹0 handled in app</Text>
        </View>
        <TouchableOpacity
          style={[styles.chipBtn, { backgroundColor: c.surface, borderColor: c.border }]}
          onPress={() => setShowJoinModal(true)}
        >
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 12 }}># Code</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.chipBtn, { backgroundColor: c.accentMuted, borderColor: c.accent }]}
          onPress={() => setShowCreateModal(true)}
        >
          <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>+ Pool</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={c.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {pools.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={{ fontSize: 38 }}>🚘</Text>
              <Text style={[styles.cardTitle, { color: c.text }]}>Start a Carpool Buddy Pool</Text>
              <Text style={[styles.emptyText, { color: c.textSecondary }]}>
                Rotate driving turns with classmates or office teammates cleanly. Settle any fuel share directly in cash/person.
              </Text>
            </View>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {pools.map((p) => {
                  const active = p.id === selectedId;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[
                        styles.poolPill,
                        {
                          backgroundColor: active ? c.accent : c.surface,
                          borderColor: active ? c.accent : c.border,
                        },
                      ]}
                      onPress={() => setSelectedId(p.id)}
                    >
                      <Text style={{ color: active ? '#fff' : c.text, fontWeight: '700', fontSize: 13 }}>
                        🚘 {p.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {detail && (
                <>
                  <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: c.text }]}>{detail.pool.name}</Text>
                        <Text style={[styles.sub, { color: c.textSecondary }]}>
                          {detail.pool.member_count} buddies · Code:{' '}
                          <Text style={{ color: c.accent, fontWeight: '800' }}>{detail.pool.invite_code}</Text>
                        </Text>
                      </View>
                      <TouchableOpacity onPress={() => handleLeave(detail.pool)}>
                        <Text style={{ color: c.textSecondary, fontWeight: '600', fontSize: 12 }}>Leave</Text>
                      </TouchableOpacity>
                    </View>
                    {detail.pool.description ? (
                      <Text style={[styles.sub, { color: c.textSecondary }]}>{detail.pool.description}</Text>
                    ) : null}
                  </View>

                  {/* Non-monetary Turn Tally */}
                  <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                    <Text style={[styles.cardTitle, { color: c.text }]}>🔄 Driving Turn Tally</Text>
                    {detail.members.map((m) => (
                      <View key={m.user_id} style={[styles.memberRow, { borderTopColor: c.border }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.memberName, { color: c.text }]}>{m.name}</Text>
                          <Text style={[styles.sub, { color: c.textSecondary }]}>
                            {m.turns_driven} drive{m.turns_driven === 1 ? '' : 's'} logged
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={[styles.turnBtn, { backgroundColor: c.accentMuted }]}
                          onPress={() => void handleLogMyTurn(m.user_id)}
                          disabled={saving}
                        >
                          <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>+1 Turn</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>

                  <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                    <Text style={[styles.cardTitle, { color: c.text }]}>Log Today&apos;s Shared Drive</Text>
                    <TextInput
                      style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
                      placeholder="Note (e.g. Morning pickup, settled in person)"
                      placeholderTextColor={c.textMuted}
                      value={turnNote}
                      onChangeText={setTurnNote}
                    />
                    <AppButton
                      label="✓ Log I Drove Today"
                      onPress={() => void handleLogMyTurn()}
                      loading={saving}
                    />
                  </View>

                  {detail.recent_turns.length > 0 && (
                    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                      <Text style={[styles.cardTitle, { color: c.text }]}>Recent Turn History</Text>
                      {detail.recent_turns.map((t) => (
                        <View key={t.id} style={[styles.memberRow, { borderTopColor: c.border }]}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.memberName, { color: c.text }]}>
                              🚗 {t.driver_name} · {t.trip_date}
                            </Text>
                            {t.notes ? <Text style={[styles.sub, { color: c.textSecondary }]}>{t.notes}</Text> : null}
                          </View>
                          <Text style={{ color: '#10B981', fontWeight: '700', fontSize: 11 }}>Settled</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
            </>
          )}
        </ScrollView>
      )}

      {/* Create Pool Modal */}
      <Modal visible={showCreateModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.cardTitle, { color: c.text }]}>Create Carpool Buddy Pool</Text>
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Pool name (e.g. Narhe Hostel Carpool)"
              placeholderTextColor={c.textMuted}
              value={poolName}
              onChangeText={setPoolName}
            />
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Route or schedule note (optional)"
              placeholderTextColor={c.textMuted}
              value={poolDesc}
              onChangeText={setPoolDesc}
            />
            <View style={styles.modalActions}>
              <AppButton label="Cancel" variant="secondary" onPress={() => setShowCreateModal(false)} style={{ flex: 1 }} />
              <AppButton label="Create" onPress={() => void handleCreate()} loading={saving} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Join Pool Code Modal */}
      <Modal visible={showJoinModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.cardTitle, { color: c.text }]}>Join Pool by Code</Text>
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="6-character invite code"
              placeholderTextColor={c.textMuted}
              autoCapitalize="characters"
              value={joinCode}
              onChangeText={setJoinCode}
            />
            <View style={styles.modalActions}>
              <AppButton label="Cancel" variant="secondary" onPress={() => setShowJoinModal(false)} style={{ flex: 1 }} />
              <AppButton label="Join" onPress={() => void handleJoinCode()} loading={saving} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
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
  title: { fontSize: 17, fontWeight: '800' },
  sub: { fontSize: 12 },
  chipBtn: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 16, gap: 12, paddingBottom: 36 },
  emptyCard: { borderWidth: 1, borderRadius: 16, padding: 24, alignItems: 'center', gap: 8, marginTop: 12 },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  poolPill: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  memberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTopWidth: 1 },
  memberName: { fontSize: 14, fontWeight: '700' },
  turnBtn: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { borderRadius: 16, padding: 16, gap: 12 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
});
