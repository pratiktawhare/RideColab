// ─────────────────────────────────────────────────────────────
// My Vehicles screen — Clean cards + Catalog/Custom vehicle registration
// Validates Indian RTO/BH plates, captures color & seats, prevents overlap
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  Alert,
  RefreshControl,
  Modal,
  ScrollView,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import {
  catalogApi,
  vehiclesApi,
  VehicleCatalogItem,
  MyVehicle,
} from '@/services/api';

const INDIAN_PLATE_RE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

const COLOR_OPTIONS: Array<{ name: string; hex: string }> = [
  { name: 'White', hex: '#F8FAFC' },
  { name: 'Silver', hex: '#CBD5E1' },
  { name: 'Grey', hex: '#64748B' },
  { name: 'Black', hex: '#1E293B' },
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Red', hex: '#DC2626' },
  { name: 'Other', hex: '#0E9384' },
];

const FUEL_META: Record<string, { icon: string; label: string }> = {
  petrol: { icon: '⛽', label: 'Petrol' },
  diesel: { icon: '🛢️', label: 'Diesel' },
  electric: { icon: '⚡', label: 'Electric' },
  cng: { icon: '🟢', label: 'CNG' },
};

function normalizePlate(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

function formatEfficiency(item: {
  fuel_type: string;
  claimed_kmpl: number | null;
  kwh_per_100km: number | null;
}): string {
  if (item.fuel_type === 'electric' && item.kwh_per_100km) {
    return `${item.kwh_per_100km} kWh/100km`;
  }
  if (item.claimed_kmpl) {
    return `${item.claimed_kmpl} km/l`;
  }
  return 'Standard mileage';
}

export default function MyVehiclesScreen() {
  const router = useRouter();
  const { theme } = useThemeStore();
  const c = theme.colors;

  const [vehicles, setVehicles] = useState<MyVehicle[]>([]);
  const [catalog, setCatalog] = useState<VehicleCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Add modal state
  const [addModal, setAddModal] = useState(false);
  const [entryMode, setEntryMode] = useState<'catalog' | 'custom'>('catalog');
  const [filterType, setFilterType] = useState<'all' | 'car' | 'bike' | 'ev'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [color, setColor] = useState('White');
  const [isPrivatePlate, setIsPrivatePlate] = useState(true);

  // Custom vehicle state
  const [customType, setCustomType] = useState<'car' | 'bike' | 'ev'>('car');
  const [customMake, setCustomMake] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [customFuel, setCustomFuel] = useState<'petrol' | 'diesel' | 'cng' | 'electric'>('petrol');
  const [customSeats, setCustomSeats] = useState(4);
  const [adding, setAdding] = useState(false);

  // Edit modal state
  const [editVehicle, setEditVehicle] = useState<MyVehicle | null>(null);
  const [editPlate, setEditPlate] = useState('');
  const [editColor, setEditColor] = useState('White');
  const [editSeats, setEditSeats] = useState(3);
  const [saving, setSaving] = useState(false);

  const fetchVehicles = useCallback(async () => {
    try {
      const [myList, catList] = await Promise.all([
        vehiclesApi.mine(),
        catalogApi.vehicles(),
      ]);
      setVehicles(myList);
      setCatalog(catList);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchVehicles();
  }, [fetchVehicles]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (filterType !== 'all' && item.type !== filterType) return false;
      if (!q) return true;
      return (
        item.make.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        (item.variant ?? '').toLowerCase().includes(q)
      );
    });
  }, [catalog, filterType, searchQuery]);

  const normalizedAddPlate = normalizePlate(plateNumber);
  const isPlateValid = INDIAN_PLATE_RE.test(normalizedAddPlate);

  const resetAddForm = () => {
    setAddModal(false);
    setEntryMode('catalog');
    setSearchQuery('');
    setSelectedCatalogId('');
    setPlateNumber('');
    setColor('White');
    setIsPrivatePlate(true);
    setCustomMake('');
    setCustomModel('');
  };

  const handleAdd = async () => {
    if (!isPlateValid) {
      Alert.alert(
        'Invalid Registration Number',
        'Please enter a valid Indian vehicle number (e.g. MH12AB1234 or 22BH1234AB).',
      );
      return;
    }
    if (!isPrivatePlate) {
      Alert.alert(
        'Private Vehicles Only',
        'RideColab is strictly for peer-to-peer sharing in private white-plate vehicles.',
      );
      return;
    }

    if (entryMode === 'catalog' && !selectedCatalogId) {
      Alert.alert('Select Vehicle Model', 'Pick your make & model from the list or switch to Custom.');
      return;
    }
    if (entryMode === 'custom' && (customMake.trim().length < 2 || customModel.trim().length < 1)) {
      Alert.alert('Enter Make & Model', 'Please enter both vehicle make and model.');
      return;
    }

    setAdding(true);
    try {
      await vehiclesApi.add(
        entryMode === 'catalog'
          ? {
              catalog_id: selectedCatalogId,
              plate_number: normalizedAddPlate,
              color,
              is_private_plate: isPrivatePlate,
            }
          : {
              custom: {
                type: customType,
                make: customMake.trim(),
                model: customModel.trim(),
                fuel_type: customType === 'ev' ? 'electric' : customType === 'bike' ? 'petrol' : customFuel,
                seats: customType === 'bike' ? 1 : customSeats,
              },
              plate_number: normalizedAddPlate,
              color,
              seats_offered: customType === 'bike' ? 1 : customSeats,
              is_private_plate: isPrivatePlate,
            },
      );
      resetAddForm();
      await fetchVehicles();
    } catch (e) {
      Alert.alert('Could Not Add Vehicle', e instanceof Error ? e.message : 'Please check details');
    } finally {
      setAdding(false);
    }
  };

  const handleRemove = (v: MyVehicle) => {
    Alert.alert(
      'Remove vehicle?',
      `Remove "${v.make} ${v.model} (${v.plate_number})" from your account?`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await vehiclesApi.remove(v.id);
              setVehicles((prev) => prev.filter((x) => x.id !== v.id));
            } catch {
              Alert.alert('Error', 'Failed to remove vehicle');
            }
          },
        },
      ],
    );
  };

  const openEdit = (vehicle: MyVehicle) => {
    setEditVehicle(vehicle);
    setEditPlate(vehicle.plate_number);
    setEditColor(vehicle.color || 'White');
    setEditSeats(vehicle.seats_offered || vehicle.seats || 3);
  };

  const handleSaveEdit = async () => {
    if (!editVehicle) return;
    const plate = normalizePlate(editPlate);
    if (!INDIAN_PLATE_RE.test(plate)) {
      Alert.alert('Invalid Plate', 'Enter a valid Indian registration number (e.g. MH12AB1234).');
      return;
    }
    setSaving(true);
    try {
      await vehiclesApi.update(editVehicle.id, {
        plate_number: plate,
        color: editColor,
        seats_offered: editVehicle.type === 'bike' ? 1 : editSeats,
      });
      setEditVehicle(null);
      await fetchVehicles();
    } catch (e) {
      Alert.alert('Update Failed', e instanceof Error ? e.message : 'Failed to update vehicle');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: c.border }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={[styles.back, { color: c.accent }]}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: c.text }]}>My Vehicles</Text>
        <TouchableOpacity
          style={[styles.headerAddPill, { backgroundColor: c.accentMuted, borderColor: c.accent }]}
          onPress={() => setAddModal(true)}
        >
          <Text style={[styles.addBtn, { color: c.accent }]}>+ Add</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={c.accent} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={vehicles}
          keyExtractor={(v) => v.id}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 60 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await fetchVehicles();
                setRefreshing(false);
              }}
              tintColor={c.accent}
            />
          }
          ListHeaderComponent={
            vehicles.length > 0 ? (
              <View style={[styles.infoBanner, { backgroundColor: c.surface, borderColor: c.border }]}>
                <Text style={[styles.infoText, { color: c.textSecondary }]}>
                  🚘 Co-passengers see your <Text style={{ fontWeight: '700', color: c.text }}>Make, Model, Color & Plate</Text> at pickup. Fare caps are automatically calculated from official vehicle mileage.
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyIcon}>🚗</Text>
              <Text style={[styles.emptyTitle, { color: c.text }]}>No vehicles registered</Text>
              <Text style={[styles.emptySubtitle, { color: c.textSecondary }]}>
                Add your private car, bike, scooter, or EV to start sharing rides.
              </Text>
              <TouchableOpacity
                style={[styles.emptyBtn, { backgroundColor: c.accent }]}
                onPress={() => setAddModal(true)}
              >
                <Text style={styles.emptyBtnText}>+ Register Vehicle</Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item }) => {
            const fuel = FUEL_META[item.fuel_type] ?? { icon: '🚗', label: item.fuel_type };
            const swatch = COLOR_OPTIONS.find((co) => co.name.toLowerCase() === (item.color ?? '').toLowerCase())?.hex ?? '#CBD5E1';
            const seatCount = item.seats_offered || item.seats || (item.type === 'bike' ? 1 : 4);

            return (
              <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                {/* Top row: Icon + Wrapped Details + Plate Pill */}
                <View style={styles.cardTop}>
                  <View style={[styles.iconBox, { backgroundColor: c.inputBg }]}>
                    <Text style={styles.fuelIcon}>
                      {item.type === 'bike' ? '🏍️' : fuel.icon}
                    </Text>
                  </View>
                  <View style={styles.cardTextCol}>
                    <Text style={[styles.vehicleName, { color: c.text }]} numberOfLines={2}>
                      {item.make} {item.model}{item.variant ? ` · ${item.variant}` : ''}
                    </Text>
                    <View style={styles.metaRow}>
                      <View style={[styles.colorDot, { backgroundColor: swatch, borderColor: c.border }]} />
                      <Text style={[styles.vehicleMeta, { color: c.textSecondary }]} numberOfLines={1}>
                        {item.color || 'White'} · {fuel.label} · {formatEfficiency(item)}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Middle pills row: Plate + Seats + Verification status */}
                <View style={styles.pillsRow}>
                  <View style={[styles.platePill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                    <Text style={[styles.platePillText, { color: c.text }]}>{item.plate_number}</Text>
                  </View>
                  <View style={[styles.metaChip, { backgroundColor: c.inputBg }]}>
                    <Text style={[styles.metaChipText, { color: c.textSecondary }]}>
                      💺 {seatCount} seat{seatCount > 1 ? 's' : ''}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.metaChip,
                      {
                        backgroundColor:
                          item.verification_status === 'verified' ? '#DCFCE7' : c.accentMuted,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.metaChipText,
                        { color: item.verification_status === 'verified' ? '#166534' : c.accent },
                      ]}
                    >
                      {item.verification_status === 'verified' ? '✓ Verified' : 'White-Plate Private'}
                    </Text>
                  </View>
                </View>

                {/* Bottom actions row: Zero overlap */}
                <View style={[styles.cardActions, { borderTopColor: c.border }]}>
                  <TouchableOpacity
                    onPress={() => openEdit(item)}
                    style={[styles.actionBtn, { borderColor: c.border, backgroundColor: c.inputBg }]}
                  >
                    <Text style={[styles.actionBtnText, { color: c.text }]}>✏️ Edit Details</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleRemove(item)}
                    style={[styles.actionBtn, { borderColor: c.danger }]}
                  >
                    <Text style={[styles.actionBtnText, { color: c.danger }]}>Remove</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
      )}

      {/* Guided Add Vehicle Modal */}
      <Modal visible={addModal} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={[styles.modal, { backgroundColor: c.background }]} edges={['top', 'bottom']}>
          <View style={[styles.modalHeader, { borderBottomColor: c.border }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>Register Vehicle</Text>
            <TouchableOpacity onPress={resetAddForm}>
              <Text style={[styles.modalClose, { color: c.textSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView
              contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
              keyboardShouldPersistTaps="handled"
            >
              {/* Step 1: Registration Plate, Color & Private Check */}
              <View style={[styles.formSection, { backgroundColor: c.surface, borderColor: c.border }]}>
                <Text style={[styles.sectionLabel, { color: c.text }]}>1. Plate & Identification</Text>

                <View style={[styles.plateInput, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                  <Text style={[styles.plateLabel, { color: c.textMuted }]}>
                    REGISTRATION PLATE (RTO / BH-SERIES)
                  </Text>
                  <TextInput
                    style={[styles.plateText, { color: c.text }]}
                    value={plateNumber}
                    onChangeText={(t) => setPlateNumber(t.toUpperCase())}
                    placeholder="e.g. MH12AB1234"
                    placeholderTextColor={c.textMuted}
                    autoCapitalize="characters"
                    maxLength={14}
                  />
                </View>
                {plateNumber.trim().length > 0 && (
                  <Text style={{ fontSize: 12, fontWeight: '600', color: isPlateValid ? '#10B981' : '#F59E0B' }}>
                    {isPlateValid
                      ? `✓ Valid Indian format (${normalizedAddPlate})`
                      : 'Use Indian format e.g. MH12AB1234 or 22BH1234AB'}
                  </Text>
                )}

                <Text style={[styles.fieldSub, { color: c.textSecondary }]}>Vehicle Color (for pickup spotting)</Text>
                <View style={styles.colorGrid}>
                  {COLOR_OPTIONS.map((co) => {
                    const active = color === co.name;
                    return (
                      <TouchableOpacity
                        key={co.name}
                        style={[
                          styles.colorChip,
                          {
                            backgroundColor: active ? c.accentMuted : c.inputBg,
                            borderColor: active ? c.accent : c.border,
                          },
                        ]}
                        onPress={() => setColor(co.name)}
                      >
                        <View style={[styles.colorDot, { backgroundColor: co.hex, borderColor: c.border }]} />
                        <Text style={{ color: active ? c.accent : c.text, fontSize: 12, fontWeight: '600' }}>
                          {co.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.switchLabel, { color: c.text }]}>Private white-plate vehicle</Text>
                    <Text style={{ fontSize: 11, color: c.textMuted }}>
                      Commercial yellow-plate taxis are not allowed on RideColab.
                    </Text>
                  </View>
                  <Switch
                    value={isPrivatePlate}
                    onValueChange={setIsPrivatePlate}
                    trackColor={{ false: c.border, true: c.accent }}
                    thumbColor="#fff"
                  />
                </View>
              </View>

              {/* Step 2: Catalog Picker or Custom Entry */}
              <View style={[styles.formSection, { backgroundColor: c.surface, borderColor: c.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.sectionLabel, { color: c.text }]}>2. Make & Model</Text>
                  <TouchableOpacity
                    onPress={() => setEntryMode((m) => (m === 'catalog' ? 'custom' : 'catalog'))}
                  >
                    <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>
                      {entryMode === 'catalog' ? '+ Model not listed?' : '← Back to Catalog'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {entryMode === 'catalog' ? (
                  <>
                    <TextInput
                      style={[styles.searchInput, { color: c.text, backgroundColor: c.inputBg, borderColor: c.border }]}
                      placeholder="Search make or model (e.g. Swift, Punch, Activa, Ather)..."
                      placeholderTextColor={c.textMuted}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                    />

                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {([
                        { key: 'all', label: 'All' },
                        { key: 'car', label: '🚗 Cars' },
                        { key: 'bike', label: '🏍️ Bikes/Scooters' },
                        { key: 'ev', label: '⚡ EVs' },
                      ] as const).map((t) => (
                        <TouchableOpacity
                          key={t.key}
                          style={[
                            styles.filterChip,
                            {
                              backgroundColor: filterType === t.key ? c.accent : c.inputBg,
                              borderColor: filterType === t.key ? c.accent : c.border,
                            },
                          ]}
                          onPress={() => setFilterType(t.key)}
                        >
                          <Text style={[styles.filterChipText, { color: filterType === t.key ? '#fff' : c.text }]}>
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>

                    <View style={{ gap: 8 }}>
                      {filteredCatalog.slice(0, 40).map((item) => {
                        const fuel = FUEL_META[item.fuel_type] ?? { icon: '🚗', label: item.fuel_type };
                        const selected = selectedCatalogId === item.id;
                        return (
                          <TouchableOpacity
                            key={item.id}
                            style={[
                              styles.catalogItem,
                              {
                                backgroundColor: selected ? c.accentMuted : c.inputBg,
                                borderColor: selected ? c.accent : c.border,
                              },
                            ]}
                            onPress={() => setSelectedCatalogId(item.id)}
                          >
                            <Text style={styles.catalogIcon}>{item.type === 'bike' ? '🏍️' : fuel.icon}</Text>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={[styles.catalogName, { color: c.text }]} numberOfLines={1}>
                                {item.make} {item.model}{item.variant ? ` · ${item.variant}` : ''}
                              </Text>
                              <Text style={[styles.catalogMeta, { color: c.textSecondary }]} numberOfLines={1}>
                                {fuel.label} · {formatEfficiency(item)} · {item.seats} seat{item.seats > 1 ? 's' : ''}
                              </Text>
                            </View>
                            {selected && <Text style={{ color: c.accent, fontSize: 18, fontWeight: '800' }}>✓</Text>}
                          </TouchableOpacity>
                        );
                      })}
                      {filteredCatalog.length === 0 && (
                        <TouchableOpacity
                          style={[styles.customFallbackBtn, { borderColor: c.accent }]}
                          onPress={() => setEntryMode('custom')}
                        >
                          <Text style={{ color: c.accent, fontWeight: '700', fontSize: 13 }}>
                            No catalog match — Tap to enter custom vehicle →
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </>
                ) : (
                  <View style={{ gap: 10 }}>
                    <Text style={{ fontSize: 12, color: c.textSecondary, lineHeight: 17 }}>
                      Enter your make & model. Fair cost-sharing limits are automatically computed using standard segment mileage.
                    </Text>

                    <View style={styles.colorGrid}>
                      {([
                        { key: 'car', label: '🚗 Car' },
                        { key: 'bike', label: '🏍️ Bike / Scooter' },
                        { key: 'ev', label: '⚡ EV' },
                      ] as const).map((t) => (
                        <TouchableOpacity
                          key={t.key}
                          style={[
                            styles.filterChip,
                            {
                              backgroundColor: customType === t.key ? c.accent : c.inputBg,
                              borderColor: customType === t.key ? c.accent : c.border,
                            },
                          ]}
                          onPress={() => {
                            setCustomType(t.key);
                            if (t.key === 'bike') setCustomSeats(1);
                            else if (customSeats < 2) setCustomSeats(4);
                          }}
                        >
                          <Text style={{ color: customType === t.key ? '#fff' : c.text, fontSize: 12, fontWeight: '700' }}>
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    <TextInput
                      style={[styles.searchInput, { color: c.text, backgroundColor: c.inputBg, borderColor: c.border }]}
                      placeholder="Make (e.g. Tata, Maruti Suzuki, Honda)"
                      placeholderTextColor={c.textMuted}
                      value={customMake}
                      onChangeText={setCustomMake}
                    />
                    <TextInput
                      style={[styles.searchInput, { color: c.text, backgroundColor: c.inputBg, borderColor: c.border }]}
                      placeholder="Model (e.g. Altroz, Dio 125, Curvv EV)"
                      placeholderTextColor={c.textMuted}
                      value={customModel}
                      onChangeText={setCustomModel}
                    />

                    {customType === 'car' && (
                      <View style={styles.colorGrid}>
                        {(['petrol', 'diesel', 'cng'] as const).map((f) => (
                          <TouchableOpacity
                            key={f}
                            style={[
                              styles.filterChip,
                              {
                                backgroundColor: customFuel === f ? c.accent : c.inputBg,
                                borderColor: customFuel === f ? c.accent : c.border,
                              },
                            ]}
                            onPress={() => setCustomFuel(f)}
                          >
                            <Text style={{ color: customFuel === f ? '#fff' : c.text, fontSize: 12, fontWeight: '700' }}>
                              {FUEL_META[f]?.label ?? f}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {customType !== 'bike' && (
                      <View style={styles.switchRow}>
                        <Text style={[styles.switchLabel, { color: c.text }]}>Passenger seats offered</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <TouchableOpacity
                            style={[styles.stepBtn, { borderColor: c.border }]}
                            onPress={() => setCustomSeats((s) => Math.max(1, s - 1))}
                          >
                            <Text style={{ color: c.text, fontWeight: '800' }}>−</Text>
                          </TouchableOpacity>
                          <Text style={{ color: c.text, fontWeight: '800', minWidth: 18, textAlign: 'center' }}>
                            {customSeats}
                          </Text>
                          <TouchableOpacity
                            style={[styles.stepBtn, { borderColor: c.border }]}
                            onPress={() => setCustomSeats((s) => Math.min(6, s + 1))}
                          >
                            <Text style={{ color: c.text, fontWeight: '800' }}>+</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                )}
              </View>

              <TouchableOpacity
                style={[
                  styles.addConfirmBtn,
                  {
                    backgroundColor:
                      isPlateValid &&
                      isPrivatePlate &&
                      ((entryMode === 'catalog' && selectedCatalogId) ||
                        (entryMode === 'custom' && customMake.trim().length >= 2 && customModel.trim().length >= 1))
                        ? c.accent
                        : c.border,
                  },
                ]}
                onPress={() => void handleAdd()}
                disabled={adding}
              >
                {adding ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.addConfirmText}>Save Vehicle</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* Edit Vehicle Modal */}
      <Modal visible={!!editVehicle} animationType="fade" transparent>
        <View style={styles.editOverlay}>
          <View style={[styles.editSheet, { backgroundColor: c.surface }]}>
            <Text style={[styles.editTitle, { color: c.text }]}>
              Edit {editVehicle?.make} {editVehicle?.model}
            </Text>

            <View style={[styles.plateInput, { backgroundColor: c.inputBg, borderColor: c.border }]}>
              <Text style={[styles.plateLabel, { color: c.textMuted }]}>REGISTRATION PLATE</Text>
              <TextInput
                style={[styles.plateText, { color: c.text }]}
                value={editPlate}
                onChangeText={(t) => setEditPlate(t.toUpperCase())}
                placeholder="e.g. MH12AB1234"
                placeholderTextColor={c.textMuted}
                autoCapitalize="characters"
                maxLength={14}
              />
            </View>

            <View style={styles.colorGrid}>
              {COLOR_OPTIONS.map((co) => {
                const active = editColor === co.name;
                return (
                  <TouchableOpacity
                    key={co.name}
                    style={[
                      styles.colorChip,
                      {
                        backgroundColor: active ? c.accentMuted : c.inputBg,
                        borderColor: active ? c.accent : c.border,
                      },
                    ]}
                    onPress={() => setEditColor(co.name)}
                  >
                    <View style={[styles.colorDot, { backgroundColor: co.hex, borderColor: c.border }]} />
                    <Text style={{ color: active ? c.accent : c.text, fontSize: 12, fontWeight: '600' }}>
                      {co.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {editVehicle?.type !== 'bike' && (
              <View style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: c.text }]}>Passenger seats</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <TouchableOpacity
                    style={[styles.stepBtn, { borderColor: c.border }]}
                    onPress={() => setEditSeats((s) => Math.max(1, s - 1))}
                  >
                    <Text style={{ color: c.text, fontWeight: '800' }}>−</Text>
                  </TouchableOpacity>
                  <Text style={{ color: c.text, fontWeight: '800', minWidth: 18, textAlign: 'center' }}>
                    {editSeats}
                  </Text>
                  <TouchableOpacity
                    style={[styles.stepBtn, { borderColor: c.border }]}
                    onPress={() => setEditSeats((s) => Math.min(6, s + 1))}
                  >
                    <Text style={{ color: c.text, fontWeight: '800' }}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.editBtns}>
              <TouchableOpacity
                style={[styles.editCancelBtn, { borderColor: c.border }]}
                onPress={() => setEditVehicle(null)}
              >
                <Text style={{ color: c.text, fontWeight: '600', fontSize: 15 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSaveBtn, { backgroundColor: c.accent }]}
                onPress={() => void handleSaveEdit()}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Save</Text>
                )}
              </TouchableOpacity>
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
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  back: { fontSize: 15, fontWeight: '700' },
  title: { fontSize: 18, fontWeight: '800' },
  headerAddPill: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  addBtn: { fontSize: 13, fontWeight: '700' },
  infoBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  infoText: { fontSize: 12, lineHeight: 18 },
  card: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  fuelIcon: { fontSize: 22 },
  cardTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  vehicleName: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  vehicleMeta: { fontSize: 12, flex: 1 },
  colorDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 1,
    flexShrink: 0,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  platePill: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  platePillText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  metaChip: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  metaChipText: { fontSize: 11, fontWeight: '700' },
  cardActions: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  actionBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  actionBtnText: { fontSize: 13, fontWeight: '700' },
  empty: { alignItems: 'center', gap: 10, paddingTop: 60, paddingHorizontal: 24 },
  emptyIcon: { fontSize: 52 },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySubtitle: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  emptyBtn: { marginTop: 8, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 12 },
  emptyBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },

  modal: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalClose: { fontSize: 20, paddingHorizontal: 4 },
  formSection: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  sectionLabel: { fontSize: 15, fontWeight: '800' },
  fieldSub: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  colorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  colorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  switchLabel: { fontSize: 13, fontWeight: '700' },
  searchInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  filterChip: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipText: { fontSize: 12, fontWeight: '700' },
  catalogItem: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  catalogIcon: { fontSize: 20 },
  catalogName: { fontSize: 14, fontWeight: '700' },
  catalogMeta: { fontSize: 12, marginTop: 2 },
  customFallbackBtn: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addConfirmBtn: {
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addConfirmText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  plateInput: { borderRadius: 12, borderWidth: 1, padding: 12 },
  plateLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
  plateText: { fontSize: 16, fontWeight: '700', letterSpacing: 1.5 },

  editOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  editSheet: {
    borderRadius: 20,
    padding: 20,
    width: '100%',
    gap: 14,
  },
  editTitle: { fontSize: 17, fontWeight: '800' },
  editBtns: { flexDirection: 'row', gap: 10, marginTop: 4 },
  editCancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editSaveBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
