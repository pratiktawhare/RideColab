// ─────────────────────────────────────────────────────────────
// Saved Places & Commute Schedules Screen — Phase 12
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
import { useTripsStore } from '@/store/tripsStore';
import { AppButton } from '@/components/AppButton';
import { PlaceSearch } from '@/components/PlaceSearch';
import {
  savedPlacesApi,
  schedulesApi,
  SavedPlace,
  PlaceType,
  CommuteSchedule,
  ScheduleSuggestion,
  GeoResult,
} from '@/services/api';

const PLACE_TYPES: Array<{ key: PlaceType; icon: string; label: string }> = [
  { key: 'home', icon: '🏠', label: 'Home' },
  { key: 'college', icon: '🎓', label: 'College' },
  { key: 'work', icon: '🏢', label: 'Work' },
  { key: 'transit', icon: '🚉', label: 'Transit' },
  { key: 'custom', icon: '⭐', label: 'Custom' },
];

const WEEKDAYS = [
  { val: 1, short: 'Mon' },
  { val: 2, short: 'Tue' },
  { val: 3, short: 'Wed' },
  { val: 4, short: 'Thu' },
  { val: 5, short: 'Fri' },
  { val: 6, short: 'Sat' },
  { val: 0, short: 'Sun' },
];

export default function SavedPlacesScreen() {
  const router = useRouter();
  const { theme } = useThemeStore();
  const { setOrigin, setDestination } = useTripsStore();
  const c = theme.colors;

  const [tab, setTab] = useState<'places' | 'schedules'>('places');
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [schedules, setSchedules] = useState<CommuteSchedule[]>([]);
  const [suggestions, setSuggestions] = useState<ScheduleSuggestion[]>([]);
  const [loading, setLoading] = useState(true);

  // Add Saved Place modal
  const [showPlaceModal, setShowPlaceModal] = useState(false);
  const [placeType, setPlaceType] = useState<PlaceType>('college');
  const [placeLabel, setPlaceLabel] = useState('');
  const [pickedPlace, setPickedPlace] = useState<GeoResult | null>(null);

  // Add Schedule modal
  const [showSchedModal, setShowSchedModal] = useState(false);
  const [schedLabel, setSchedLabel] = useState('');
  const [schedOrigin, setSchedOrigin] = useState<GeoResult | null>(null);
  const [schedDest, setSchedDest] = useState<GeoResult | null>(null);
  const [schedTime, setSchedTime] = useState('08:30');
  const [schedDays, setSchedDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [pList, sList, sugList] = await Promise.all([
        savedPlacesApi.list(),
        schedulesApi.list(),
        schedulesApi.suggestions(),
      ]);
      setPlaces(pList);
      setSchedules(sList);
      setSuggestions(sugList);
    } catch {
      // ignore initial error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSavePlace = async () => {
    if (!pickedPlace || !placeLabel.trim()) {
      Alert.alert('Missing details', 'Please enter a label and pick a place on the map/search.');
      return;
    }
    setSaving(true);
    try {
      await savedPlacesApi.create({
        label: placeLabel.trim(),
        place_type: placeType,
        address_label: pickedPlace.label,
        lat: pickedPlace.lat,
        lng: pickedPlace.lng,
      });
      setShowPlaceModal(false);
      setPlaceLabel('');
      setPickedPlace(null);
      await loadAll();
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Could not save place');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlace = async (id: string) => {
    try {
      await savedPlacesApi.remove(id);
      setPlaces((prev) => prev.filter((p) => p.id !== id));
    } catch {
      // ignore
    }
  };

  const handleSaveSchedule = async () => {
    if (!schedLabel.trim() || !schedOrigin || !schedDest) {
      Alert.alert('Missing details', 'Please enter a schedule name, origin, and destination.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(schedTime.trim())) {
      Alert.alert('Invalid time', 'Use 24-hour HH:MM format, e.g. 08:30 or 18:15.');
      return;
    }
    if (schedDays.length === 0) {
      Alert.alert('Select days', 'Pick at least one weekday.');
      return;
    }

    setSaving(true);
    try {
      await schedulesApi.create({
        label: schedLabel.trim(),
        role: 'passenger',
        origin_label: schedOrigin.label,
        origin_lat: schedOrigin.lat,
        origin_lng: schedOrigin.lng,
        dest_label: schedDest.label,
        dest_lat: schedDest.lat,
        dest_lng: schedDest.lng,
        depart_time: schedTime.trim(),
        days_of_week: schedDays,
      });
      setShowSchedModal(false);
      setSchedLabel('');
      setSchedOrigin(null);
      setSchedDest(null);
      await loadAll();
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Could not save schedule');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await schedulesApi.remove(id);
      await loadAll();
    } catch {
      // ignore
    }
  };

  const toggleDay = (d: number) => {
    setSchedDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  };

  const openSearchFromSchedule = (s: {
    origin_label: string;
    origin_lat: number;
    origin_lng: number;
    dest_label: string;
    dest_lat: number;
    dest_lng: number;
  }) => {
    setOrigin({ label: s.origin_label, lat: s.origin_lat, lng: s.origin_lng, source: 'landmark' });
    setDestination({ label: s.dest_label, lat: s.dest_lat, lng: s.dest_lng, source: 'landmark' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    router.push('/search-rides' as any);
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: c.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={[styles.backIcon, { color: c.text }]}>←</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: c.text }]}>Commute Shortcuts</Text>
          <Text style={[styles.sub, { color: c.textSecondary }]}>Saved places & daily routines</Text>
        </View>
      </View>

      <View style={[styles.segmentBar, { backgroundColor: c.surface, borderColor: c.border }]}>
        <TouchableOpacity
          style={[styles.segBtn, tab === 'places' && { backgroundColor: c.accentMuted }]}
          onPress={() => setTab('places')}
        >
          <Text style={[styles.segText, { color: tab === 'places' ? c.accent : c.textSecondary }]}>
            ⭐ Saved Places ({places.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.segBtn, tab === 'schedules' && { backgroundColor: c.accentMuted }]}
          onPress={() => setTab('schedules')}
        >
          <Text style={[styles.segText, { color: tab === 'schedules' ? c.accent : c.textSecondary }]}>
            ⏰ Schedules ({schedules.length})
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={c.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {tab === 'places' ? (
            <>
              <AppButton label="+ Add Saved Place" onPress={() => setShowPlaceModal(true)} />
              {places.length === 0 ? (
                <View style={[styles.emptyCard, { backgroundColor: c.surface, borderColor: c.border }]}>
                  <Text style={[styles.emptyText, { color: c.textSecondary }]}>
                    Save your Home, College, or Office pin once so it appears at the top of search and ride publishing!
                  </Text>
                </View>
              ) : (
                places.map((p) => {
                  const meta = PLACE_TYPES.find((t) => t.key === p.place_type) ?? PLACE_TYPES[4]!;
                  return (
                    <View
                      key={p.id}
                      style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[styles.cardTitle, { color: c.text }]}>
                            {meta.icon} {p.label}
                          </Text>
                          <Text style={[styles.cardSub, { color: c.textSecondary }]} numberOfLines={2}>
                            {p.address_label}
                          </Text>
                        </View>
                        <TouchableOpacity onPress={() => void handleDeletePlace(p.id)}>
                          <Text style={{ color: '#EF4444', fontWeight: '700', fontSize: 12 }}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </>
          ) : (
            <>
              <AppButton label="+ Add Daily Schedule" onPress={() => setShowSchedModal(true)} />

              {suggestions.filter((sg) => sg.matching_trips.length > 0).length > 0 && (
                <View style={[styles.sugBanner, { backgroundColor: c.accentMuted, borderColor: c.accent }]}>
                  <Text style={[styles.cardTitle, { color: c.accent }]}>🎯 Today&apos;s Matching Rides</Text>
                  {suggestions
                    .filter((sg) => sg.matching_trips.length > 0)
                    .map((sg) => (
                      <TouchableOpacity
                        key={sg.schedule_id}
                        style={styles.sugRow}
                        onPress={() => openSearchFromSchedule(sg)}
                      >
                        <Text style={[styles.cardSub, { color: c.text, fontWeight: '700' }]}>
                          {sg.matching_trips.length} ride(s) match &quot;{sg.schedule_label}&quot; ({sg.depart_time}) → Find
                        </Text>
                      </TouchableOpacity>
                    ))}
                </View>
              )}

              {schedules.length === 0 ? (
                <View style={[styles.emptyCard, { backgroundColor: c.surface, borderColor: c.border }]}>
                  <Text style={[styles.emptyText, { color: c.textSecondary }]}>
                    Set your daily commute time & weekdays to see matching rides at a glance on Home.
                  </Text>
                </View>
              ) : (
                schedules.map((s) => (
                  <View
                    key={s.id}
                    style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={[styles.cardTitle, { color: c.text }]}>
                        ⏰ {s.label} · {s.depart_time}
                      </Text>
                      <TouchableOpacity onPress={() => void handleDeleteSchedule(s.id)}>
                        <Text style={{ color: '#EF4444', fontWeight: '700', fontSize: 12 }}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={[styles.cardSub, { color: c.text }]}>
                      🟢 {s.origin_label} → 🔴 {s.dest_label}
                    </Text>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.cardSub, { color: c.textSecondary }]}>
                        {s.days_of_week
                          .map((d) => WEEKDAYS.find((w) => w.val === d)?.short ?? '')
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                      <TouchableOpacity onPress={() => openSearchFromSchedule(s)}>
                        <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>Search now →</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </>
          )}
        </ScrollView>
      )}

      {/* Save Place Modal */}
      <Modal visible={showPlaceModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>Save Commuter Pin</Text>
            <View style={styles.chipRow}>
              {PLACE_TYPES.map((pt) => (
                <TouchableOpacity
                  key={pt.key}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: placeType === pt.key ? c.accent : c.inputBg,
                      borderColor: placeType === pt.key ? c.accent : c.border,
                    },
                  ]}
                  onPress={() => {
                    setPlaceType(pt.key);
                    if (!placeLabel.trim()) setPlaceLabel(pt.label);
                  }}
                >
                  <Text style={{ color: placeType === pt.key ? '#fff' : c.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {pt.icon} {pt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Short name (e.g. Home, Zeal Main Gate)"
              placeholderTextColor={c.textMuted}
              value={placeLabel}
              onChangeText={setPlaceLabel}
            />
            <PlaceSearch
              label="Pick exact Pune address"
              value={pickedPlace?.label ?? ''}
              onSelect={setPickedPlace}
              dotColor="⭐"
            />
            <View style={styles.modalActions}>
              <AppButton label="Cancel" variant="secondary" onPress={() => setShowPlaceModal(false)} style={{ flex: 1 }} />
              <AppButton label="Save Pin" onPress={() => void handleSavePlace()} loading={saving} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Save Schedule Modal */}
      <Modal visible={showSchedModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
            <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
              <Text style={[styles.modalTitle, { color: c.text }]}>Add Commute Routine</Text>
              <TextInput
                style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
                placeholder="Name (e.g. Morning College)"
                placeholderTextColor={c.textMuted}
                value={schedLabel}
                onChangeText={setSchedLabel}
              />
              <PlaceSearch label="Pickup location" value={schedOrigin?.label ?? ''} onSelect={setSchedOrigin} dotColor="🟢" />
              <PlaceSearch label="Destination" value={schedDest?.label ?? ''} onSelect={setSchedDest} dotColor="🔴" />
              <TextInput
                style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
                placeholder="Departure time HH:MM (e.g. 08:30)"
                placeholderTextColor={c.textMuted}
                value={schedTime}
                onChangeText={setSchedTime}
              />
              <View style={styles.chipRow}>
                {WEEKDAYS.map((w) => {
                  const selected = schedDays.includes(w.val);
                  return (
                    <TouchableOpacity
                      key={w.val}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? c.accent : c.inputBg,
                          borderColor: selected ? c.accent : c.border,
                        },
                      ]}
                      onPress={() => toggleDay(w.val)}
                    >
                      <Text style={{ color: selected ? '#fff' : c.textSecondary, fontSize: 12, fontWeight: '600' }}>
                        {w.short}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={styles.modalActions}>
                <AppButton label="Cancel" variant="secondary" onPress={() => setShowSchedModal(false)} style={{ flex: 1 }} />
                <AppButton label="Save Routine" onPress={() => void handleSaveSchedule()} loading={saving} style={{ flex: 1 }} />
              </View>
            </View>
          </ScrollView>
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
    gap: 10,
  },
  backBtn: { padding: 4 },
  backIcon: { fontSize: 20 },
  title: { fontSize: 18, fontWeight: '800' },
  sub: { fontSize: 12 },
  segmentBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segBtn: { flex: 1, borderRadius: 8, paddingVertical: 8, alignItems: 'center' },
  segText: { fontSize: 12, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 16, gap: 10, paddingBottom: 36 },
  emptyCard: { borderWidth: 1, borderRadius: 12, padding: 18 },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  cardSub: { fontSize: 12, lineHeight: 17 },
  sugBanner: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 6 },
  sugRow: { paddingVertical: 4 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { borderRadius: 16, padding: 16, gap: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
});
