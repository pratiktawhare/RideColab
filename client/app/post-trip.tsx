// ─────────────────────────────────────────────────────────────
// Post-Trip screen — BlaBlaCar-Style "Publish a Ride" flow
// Includes: Stopovers, Return Trip, Max 2 in Back, Per-Seat
// Price Stepper + Green/Amber/Red Booking Chance Meter,
// Instant Booking vs Manual Approval, & Structured Preferences
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useMemo } from 'react';
import {
  View, Text, TextInput, ScrollView, StyleSheet, Modal,
  TouchableOpacity, Switch, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { useTripsStore } from '@/store/tripsStore';
import { AppButton } from '@/components/AppButton';
import { PlaceSearch } from '@/components/PlaceSearch';
import {
  tripsApi,
  fareApi,
  communitiesApi,
  GeoResult,
  FareEstimate,
  Stopover,
  TripPreferences,
  Community,
} from '@/services/api';
import type { CreateTripPayload } from '@/services/api';

interface VehicleOption {
  id: string;
  label: string;
  type: string;
  seats_offered: number;
}

export default function PostTripScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    originLabel?: string;
    originLat?: string;
    originLng?: string;
    destLabel?: string;
    destLat?: string;
    destLng?: string;
    communityId?: string;
  }>();
  const { theme } = useThemeStore();
  const {
    prependTrip,
    search: storeSearch,
    setOrigin: setStoreOrigin,
    setDestination: setStoreDest,
  } = useTripsStore();
  const c = theme.colors;

  const [origin, setOrigin] = useState<GeoResult | null>(() => {
    if (params.originLabel && params.originLat && params.originLng) {
      return {
        label: params.originLabel,
        lat: parseFloat(params.originLat),
        lng: parseFloat(params.originLng),
        source: 'landmark',
      };
    }
    return storeSearch.origin;
  });
  const [destination, setDestination] = useState<GeoResult | null>(() => {
    if (params.destLabel && params.destLat && params.destLng) {
      return {
        label: params.destLabel,
        lat: parseFloat(params.destLat),
        lng: parseFloat(params.destLng),
        source: 'landmark',
      };
    }
    return storeSearch.destination;
  });

  const [joinedCommunities, setJoinedCommunities] = useState<Community[]>([]);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(params.communityId ?? null);

  useEffect(() => {
    if (!params.originLabel && storeSearch.origin) setOrigin(storeSearch.origin);
    if (!params.destLabel && storeSearch.destination) setDestination(storeSearch.destination);
  }, [storeSearch.origin, storeSearch.destination, params.originLabel, params.destLabel]);

  useEffect(() => {
    communitiesApi
      .list()
      .then((list) => setJoinedCommunities(list.filter((cm) => cm.is_member && cm.status === 'approved')))
      .catch(() => {});
  }, []);

  const handleOriginSelect = (r: GeoResult) => {
    setOrigin(r);
    setStoreOrigin(r);
  };

  const handleDestinationSelect = (r: GeoResult) => {
    setDestination(r);
    setStoreDest(r);
  };

  // Schedule & Return trip
  const [departAt, setDepartAt] = useState<Date>(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 30, 0, 0);
    return d;
  });
  const [addReturnTrip, setAddReturnTrip] = useState(false);
  const [returnDepartAt, setReturnDepartAt] = useState<Date>(() => {
    const d = new Date();
    d.setHours(d.getHours() + 8, 0, 0, 0);
    return d;
  });

  // Picker modal target
  const [showPicker, setShowPicker] = useState<'date' | 'time' | 'ret_date' | 'ret_time' | null>(null);
  const [tmpDate, setTmpDate] = useState(new Date());

  // Vehicle & seats
  const [vehicleId, setVehicleId] = useState('');
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === vehicleId) ?? null,
    [vehicles, vehicleId],
  );
  const isTwoWheeler = selectedVehicle?.type === 'bike' || selectedVehicle?.type === 'scooter';

  const [seats, setSeats] = useState<number>(1);
  const [maxTwoInBack, setMaxTwoInBack] = useState<boolean>(false);

  // Per-seat price & fare estimate
  const [pricePerSeat, setPricePerSeat] = useState<number>(0);
  const [fareEstimate, setFareEstimate] = useState<FareEstimate | null>(null);
  const [fareLoading, setFareLoading] = useState(false);

  // Booking mode & preferences
  const [instantBook, setInstantBook] = useState<boolean>(true);
  const [allowEnRoutePickup, setAllowEnRoutePickup] = useState<boolean>(true);
  const [prefs, setPrefs] = useState<TripPreferences>({
    chat: 'friendly',
    smoking: false,
    pets: false,
    music: true,
    luggage: 'medium',
    spare_helmet: false,
  });

  const [isRecurring, setIsRecurring] = useState(false);
  const [isWomenOnly, setIsWomenOnly] = useState(false);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  // Stopovers along route
  const [stopovers, setStopovers] = useState<Stopover[]>([]);
  const [suggestedStops, setSuggestedStops] = useState<Array<{ name: string; lat: number; lng: number }>>([]);

  // Auto-suggest popular junctions when origin & destination are selected
  useEffect(() => {
    if (!origin || !destination) {
      setSuggestedStops([]);
      return;
    }
    let cancelled = false;
    tripsApi
      .suggestStopovers({
        origin_lat: origin.lat,
        origin_lng: origin.lng,
        dest_lat: destination.lat,
        dest_lng: destination.lng,
      })
      .then((stops) => {
        if (!cancelled) setSuggestedStops(stops);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [origin, destination]);

  const handleAddSuggestedStop = (stop: { name: string; lat: number; lng: number }) => {
    if (stopovers.some((s) => s.label === stop.name)) return;
    setStopovers((prev) => [
      ...prev,
      { order: prev.length + 1, label: stop.name, lat: stop.lat, lng: stop.lng },
    ]);
  };

  const handleAddStopover = (s: Stopover) => {
    if (stopovers.some((item) => item.label === s.label)) return;
    setStopovers((prev) => [...prev, s]);
  };

  const handleRemoveStopover = (index: number) => {
    setStopovers((prev) =>
      prev.filter((_, i) => i !== index).map((s, i) => ({ ...s, order: i + 1 })),
    );
  };

  // Load user vehicles
  useEffect(() => {
    (async () => {
      try {
        const myVehicles = await fetch(
          `${require('@/constants/env').env.API_URL}/users/me/vehicles`,
          {
            headers: { Authorization: `Bearer ${require('@/store/authStore').useAuthStore.getState().accessToken}` },
          },
        ).then((r) => r.json()) as {
          success: boolean;
          data: Array<{ id: string; make: string; model: string; type?: string; plate_number: string; seats_offered?: number }>;
        };

        if (myVehicles.success && myVehicles.data.length > 0) {
          const opts: VehicleOption[] = myVehicles.data.map((v) => ({
            id: v.id,
            label: `${v.make} ${v.model} · ${v.plate_number}`,
            type: v.type ?? 'car',
            seats_offered: v.seats_offered ?? (v.type === 'bike' || v.type === 'scooter' ? 1 : 3),
          }));
          setVehicles(opts);
          if (opts[0]) {
            setVehicleId(opts[0].id);
            setSeats(opts[0].type === 'bike' || opts[0].type === 'scooter' ? 1 : Math.min(2, opts[0].seats_offered));
          }
        }
      } catch {
        // silent
      }
    })();
  }, []);

  // Keep seats valid when switching vehicle or toggling maxTwoInBack
  useEffect(() => {
    if (isTwoWheeler) {
      setSeats(1);
      setMaxTwoInBack(false);
    } else if (maxTwoInBack && seats > 3) {
      setSeats(3);
    }
  }, [isTwoWheeler, maxTwoInBack, seats]);

  // Live fare estimate — refetch whenever vehicle, seats, or route changes
  useEffect(() => {
    if (!vehicleId) { setFareEstimate(null); return; }
    let cancelled = false;
    const fetchEstimate = async () => {
      setFareLoading(true);
      try {
        let distM = 15_000;
        if (origin && destination) {
          const R = 6371e3;
          const toRad = (deg: number) => (deg * Math.PI) / 180;
          const dLat = toRad(destination.lat - origin.lat);
          const dLng = toRad(destination.lng - origin.lng);
          const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(origin.lat)) *
              Math.cos(toRad(destination.lat)) *
              Math.sin(dLng / 2) *
              Math.sin(dLng / 2);
          const cVal = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          distM = Math.max(1000, Math.round(R * cVal * 1.35));
        }

        const est = await fareApi.estimate(vehicleId, distM, seats);
        if (!cancelled) {
          setFareEstimate(est);
          // Pre-fill to BlaBlaCar Green zone optimal default
          setPricePerSeat(est.per_seat_default);
        }
      } catch {
        // silent
      } finally {
        if (!cancelled) setFareLoading(false);
      }
    };
    void fetchEstimate();
    return () => { cancelled = true; };
  }, [vehicleId, seats, origin, destination]);

  // Price Zone evaluation (Green / Amber / Red)
  const priceZone = useMemo(() => {
    if (!fareEstimate) {
      return {
        zone: 'green' as const,
        color: '#10B981',
        bg: '#ECFDF5',
        label: 'Optimal cost-sharing price',
      };
    }
    const maxCap = Math.floor(fareEstimate.per_seat_cap);
    if (pricePerSeat > fareEstimate.per_seat_cap) {
      return {
        zone: 'red' as const,
        color: '#EF4444',
        bg: '#FEF2F2',
        label: `Exceeds real cost ceiling (max ₹${maxCap}/seat). Reduce price to publish.`,
      };
    }
    if (pricePerSeat <= fareEstimate.per_seat_recommended_high) {
      return {
        zone: 'green' as const,
        color: '#059669',
        bg: '#ECFDF5',
        label: `Recommended range (₹${fareEstimate.per_seat_recommended_low}–₹${fareEstimate.per_seat_recommended_high}) · High chance of getting passengers!`,
      };
    }
    return {
      zone: 'amber' as const,
      color: '#D97706',
      bg: '#FFFBEB',
      label: `Higher end (limit ₹${maxCap}) · Fair share, may take slightly longer to book.`,
    };
  }, [fareEstimate, pricePerSeat]);

  const adjustPrice = (delta: number) => {
    const minP = fareEstimate?.per_seat_min ?? 5;
    const maxP = Math.max(minP, Math.floor(fareEstimate?.per_seat_cap ?? 500));
    setPricePerSeat((prev) => Math.max(minP, Math.min(maxP, Math.round(prev + delta))));
  };

  // Date/Time picker helpers
  const openPicker = (mode: 'date' | 'time' | 'ret_date' | 'ret_time') => {
    setTmpDate(new Date(mode.startsWith('ret_') ? returnDepartAt : departAt));
    setShowPicker(mode);
  };

  const adjustDate = (days: number) => {
    setTmpDate((d) => { const n = new Date(d); n.setDate(n.getDate() + days); return n; });
  };
  const adjustHour = (h: number) => {
    setTmpDate((d) => { const n = new Date(d); n.setHours((n.getHours() + h + 24) % 24); return n; });
  };
  const adjustMinute = (m: number) => {
    setTmpDate((d) => { const n = new Date(d); n.setMinutes((n.getMinutes() + m + 60) % 60); return n; });
  };
  const confirmPicker = () => {
    if (showPicker?.startsWith('ret_')) {
      setReturnDepartAt(new Date(tmpDate));
    } else {
      setDepartAt(new Date(tmpDate));
    }
    setShowPicker(null);
  };

  const formatDate = (d: Date) =>
    d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const formatTime = (d: Date) =>
    d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

  const handlePost = async () => {
    if (!origin || !destination) {
      Alert.alert('Missing location', 'Please select both pickup and destination.');
      return;
    }
    if (departAt <= new Date()) {
      Alert.alert('Invalid time', 'Departure must be in the future.');
      return;
    }
    if (addReturnTrip && returnDepartAt <= departAt) {
      Alert.alert('Invalid return time', 'Return departure must be after your outbound trip.');
      return;
    }
    if (!vehicleId) {
      Alert.alert('No vehicle', 'Please add a vehicle first in Account → My Vehicles.');
      return;
    }
    if (pricePerSeat <= 0) {
      Alert.alert('Invalid contribution', 'Please set a valid per-seat contribution.');
      return;
    }
    if (fareEstimate && pricePerSeat > fareEstimate.per_seat_cap) {
      Alert.alert('Exceeds Cost Ceiling', `Maximum allowed per seat is ₹${Math.floor(fareEstimate.per_seat_cap)}.`);
      return;
    }

    setLoading(true);
    try {
      const payload: CreateTripPayload = {
        origin_label: origin.label,
        origin_lat: origin.lat,
        origin_lng: origin.lng,
        dest_label: destination.label,
        dest_lat: destination.lat,
        dest_lng: destination.lng,
        depart_at: departAt.toISOString(),
        seats_total: seats,
        fare_per_seat: pricePerSeat,
        fare_set: Math.round(pricePerSeat * seats * 100) / 100,
        vehicle_id: vehicleId,
        community_id: selectedCommunityId ?? undefined,
        is_recurring: isRecurring,
        rrule: isRecurring ? 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' : undefined,
        is_women_only: isWomenOnly,
        instant_book: instantBook,
        allow_enroute_pickup: allowEnRoutePickup,
        max_two_in_back: maxTwoInBack,
        prefs,
        notes: notes.trim() || undefined,
        stopovers: stopovers.length > 0 ? stopovers : undefined,
        return_depart_at: addReturnTrip ? returnDepartAt.toISOString() : undefined,
      };

      const trip = await tripsApi.create(payload);
      prependTrip(trip);
      Alert.alert(
        addReturnTrip ? 'Outbound & Return Rides Published! 🎉' : 'Ride Published! 🎉',
        `${origin.label} → ${destination.label}\nContribution: ₹${pricePerSeat}/seat (Direct cash in vehicle)\n${instantBook ? '⚡ Instant Booking enabled' : '📩 Manual passenger approval'}`,
        [
          {
            text: 'View in Activity',
            onPress: () => router.replace('/(tabs)/activity'),
          },
        ],
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to publish ride';
      Alert.alert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()}>
              <Text style={[styles.back, { color: c.accent }]}>← Back</Text>
            </TouchableOpacity>
            <Text style={[styles.title, { color: c.text }]}>Publish a Ride</Text>
            <View style={{ width: 50 }} />
          </View>

          <Text style={[styles.disclaimer, { color: c.textSecondary, backgroundColor: c.accentMuted }]}>
            ⚖️ Pure cost-sharing: passengers settle directly with you in cash/person. 0% platform commission.
          </Text>

          {/* ── 1. Route ── */}
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border, zIndex: 30 }]}>
            <Text style={[styles.sectionLabel, { color: c.text }]}>1. Route</Text>
            <View style={{ gap: 8, zIndex: 20 }}>
              <PlaceSearch
                label="Leaving from"
                value={origin?.label ?? ''}
                onSelect={handleOriginSelect}
                dotColor="🟢"
              />
              <View style={[styles.routeConnector, { backgroundColor: c.border }]} />
              <PlaceSearch
                label="Going to"
                value={destination?.label ?? ''}
                onSelect={handleDestinationSelect}
                dotColor="🔴"
              />
            </View>
          </View>

          {/* ── 2. Stopovers ── */}
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border, zIndex: 20 }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[styles.sectionLabel, { color: c.text }]}>2. Stopovers (Optional)</Text>
              <Text style={{ fontSize: 11, color: c.textMuted }}>Boosts ride matches</Text>
            </View>
            <Text style={{ fontSize: 12, color: c.textSecondary }}>
              Add highway junctions or stops where co-travelers can hop on or off.
            </Text>

            {stopovers.length > 0 && (
              <View style={{ gap: 6, marginVertical: 4 }}>
                {stopovers.map((s, idx) => (
                  <View
                    key={idx}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: c.inputBg,
                      borderColor: c.border,
                      borderWidth: 1,
                      borderRadius: 8,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }}
                  >
                    <Text style={{ fontSize: 13, color: c.text, flex: 1 }}>
                      📍 Stop #{idx + 1}: <Text style={{ fontWeight: '700' }}>{s.label}</Text>
                    </Text>
                    <TouchableOpacity onPress={() => handleRemoveStopover(idx)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Text style={{ color: '#EF4444', fontSize: 16, fontWeight: '700' }}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {suggestedStops.length > 0 && (
              <View style={{ marginTop: 2 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: c.textSecondary, marginBottom: 6 }}>
                  Popular junctions along your route:
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {suggestedStops.map((stop, idx) => {
                    const alreadyAdded = stopovers.some((s) => s.label === stop.name);
                    return (
                      <TouchableOpacity
                        key={idx}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 8,
                          borderWidth: 1,
                          backgroundColor: alreadyAdded ? c.inputBg : c.accentMuted,
                          borderColor: alreadyAdded ? c.border : c.accent,
                          opacity: alreadyAdded ? 0.6 : 1,
                        }}
                        onPress={() => handleAddSuggestedStop(stop)}
                        disabled={alreadyAdded}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: alreadyAdded ? c.textMuted : c.accent }}>
                          {alreadyAdded ? `✓ ${stop.name}` : `+ ${stop.name}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            <View style={{ zIndex: 10, marginTop: 4 }}>
              <PlaceSearch
                label="+ Add custom via stop"
                value=""
                onSelect={(r) => {
                  if (r && r.label) {
                    handleAddStopover({
                      order: stopovers.length + 1,
                      label: r.label,
                      lat: r.lat,
                      lng: r.lng,
                    });
                  }
                }}
                dotColor="🟡"
              />
            </View>
          </View>

          {/* ── 3. Schedule & Return Trip ── */}
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={[styles.sectionLabel, { color: c.text }]}>3. When are you going?</Text>
            <View style={styles.row}>
              <TouchableOpacity
                style={[styles.pickerBtn, { backgroundColor: c.inputBg, borderColor: c.border, flex: 1 }]}
                onPress={() => openPicker('date')}
              >
                <Text style={[styles.inputLabel, { color: c.textMuted }]}>📅 Date</Text>
                <Text style={[styles.pickerValue, { color: c.text }]}>{formatDate(departAt)}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.pickerBtn, { backgroundColor: c.inputBg, borderColor: c.border, flex: 1 }]}
                onPress={() => openPicker('time')}
              >
                <Text style={[styles.inputLabel, { color: c.textMuted }]}>🕐 Time</Text>
                <Text style={[styles.pickerValue, { color: c.text }]}>{formatTime(departAt)}</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.toggleRow, { paddingTop: 6, borderTopWidth: 1, borderTopColor: c.border }]}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={[styles.toggleLabel, { color: c.text }]}>🔄 Also publish return ride?</Text>
                <Text style={[styles.hint, { color: c.textMuted }]}>
                  Auto-publishes the reverse route back
                </Text>
              </View>
              <Switch
                value={addReturnTrip}
                onValueChange={setAddReturnTrip}
                trackColor={{ false: c.border, true: c.accent }}
                thumbColor="#fff"
              />
            </View>

            {addReturnTrip && (
              <View style={styles.row}>
                <TouchableOpacity
                  style={[styles.pickerBtn, { backgroundColor: c.inputBg, borderColor: c.accent, flex: 1 }]}
                  onPress={() => openPicker('ret_date')}
                >
                  <Text style={[styles.inputLabel, { color: c.accent }]}>📅 Return Date</Text>
                  <Text style={[styles.pickerValue, { color: c.text }]}>{formatDate(returnDepartAt)}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pickerBtn, { backgroundColor: c.inputBg, borderColor: c.accent, flex: 1 }]}
                  onPress={() => openPicker('ret_time')}
                >
                  <Text style={[styles.inputLabel, { color: c.accent }]}>🕐 Return Time</Text>
                  <Text style={[styles.pickerValue, { color: c.text }]}>{formatTime(returnDepartAt)}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* ── 4. Vehicle, Seats & Comfort ── */}
          {vehicles.length > 0 ? (
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={[styles.sectionLabel, { color: c.text }]}>4. Vehicle &amp; Seats</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {vehicles.map((v) => (
                  <TouchableOpacity
                    key={v.id}
                    style={[
                      styles.vehicleChip,
                      {
                        backgroundColor: vehicleId === v.id ? c.accent : c.inputBg,
                        borderColor: vehicleId === v.id ? c.accent : c.border,
                      },
                    ]}
                    onPress={() => setVehicleId(v.id)}
                  >
                    <Text style={[styles.vehicleChipText, { color: vehicleId === v.id ? '#fff' : c.text }]}>
                      {v.type === 'bike' || v.type === 'scooter' ? '🏍️' : '🚗'} {v.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Seat count stepper */}
              <View style={[styles.toggleRow, { marginTop: 4 }]}>
                <Text style={[styles.toggleLabel, { color: c.text }]}>Passenger seats offered</Text>
                <View style={styles.seatPills}>
                  {(isTwoWheeler ? [1] : [1, 2, 3, 4]).map((n) => (
                    <TouchableOpacity
                      key={n}
                      style={[
                        styles.seatPill,
                        {
                          backgroundColor: seats === n ? c.accent : c.inputBg,
                          borderColor: seats === n ? c.accent : c.border,
                        },
                      ]}
                      onPress={() => setSeats(n)}
                    >
                      <Text style={{ color: seats === n ? '#fff' : c.text, fontWeight: '700' }}>{n}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Max 2 in the back comfort option for cars */}
              {!isTwoWheeler && (
                <View style={[styles.toggleRow, { paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border }]}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={[styles.toggleLabel, { color: c.text }]}>🪑 Max 2 in the back</Text>
                    <Text style={[styles.hint, { color: c.textMuted }]}>
                      Keep the middle rear seat empty for extra passenger comfort
                    </Text>
                  </View>
                  <Switch
                    value={maxTwoInBack}
                    onValueChange={setMaxTwoInBack}
                    trackColor={{ false: c.border, true: c.accent }}
                    thumbColor="#fff"
                  />
                </View>
              )}
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.card, { backgroundColor: c.surface, borderColor: c.warning }]}
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              onPress={() => router.push('/my-vehicles' as any)}
            >
              <Text style={[styles.noVehicleText, { color: c.warning }]}>
                ⚠️ No vehicles found. Add one in Account → My Vehicles.
              </Text>
            </TouchableOpacity>
          )}

          {/* ── 5. BlaBlaCar Per-Seat Contribution & Price Guide ── */}
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[styles.sectionLabel, { color: c.text }]}>5. Set Price Per Seat</Text>
              {fareEstimate && (
                <Text style={{ fontSize: 11, color: c.textMuted }}>
                  ~{fareEstimate.breakdown.distance_km} km · Max ₹{Math.floor(fareEstimate.per_seat_cap)}
                </Text>
              )}
            </View>

            {fareLoading ? (
              <Text style={[styles.hint, { color: c.textMuted }]}>⏳ Calculating recommended range…</Text>
            ) : (
              <>
                {/* Large - / + Stepper */}
                <View style={styles.priceStepperRow}>
                  <TouchableOpacity
                    style={[styles.priceStepBtn, { borderColor: c.border, backgroundColor: c.inputBg }]}
                    onPress={() => adjustPrice(-5)}
                  >
                    <Text style={[styles.priceStepText, { color: c.text }]}>− ₹5</Text>
                  </TouchableOpacity>

                  <View style={styles.priceCenterBox}>
                    <Text style={[styles.priceBig, { color: priceZone.color }]}>₹{pricePerSeat}</Text>
                    <Text style={[styles.hint, { color: c.textMuted }]}>per seat (cash/direct)</Text>
                  </View>

                  <TouchableOpacity
                    style={[styles.priceStepBtn, { borderColor: c.border, backgroundColor: c.inputBg }]}
                    onPress={() => adjustPrice(5)}
                  >
                    <Text style={[styles.priceStepText, { color: c.text }]}>+ ₹5</Text>
                  </TouchableOpacity>
                </View>

                {/* Zone Guidance Pill */}
                <View style={[styles.zoneBanner, { backgroundColor: priceZone.bg, borderColor: priceZone.color }]}>
                  <Text style={[styles.zoneText, { color: priceZone.color }]}>{priceZone.label}</Text>
                </View>

                {/* Range Breakdown Row */}
                {fareEstimate && (
                  <View style={[styles.rangeRow, { backgroundColor: c.inputBg }]}>
                    <View style={styles.rangeCol}>
                      <Text style={[styles.rangeAmt, { color: c.text }]}>₹{fareEstimate.per_seat_min}</Text>
                      <Text style={[styles.rangeLbl, { color: c.textMuted }]}>Min</Text>
                    </View>
                    <View style={styles.rangeCol}>
                      <Text style={[styles.rangeAmt, { color: '#059669' }]}>
                        ₹{fareEstimate.per_seat_recommended_low}–₹{fareEstimate.per_seat_recommended_high}
                      </Text>
                      <Text style={[styles.rangeLbl, { color: '#059669' }]}>Best Chance</Text>
                    </View>
                    <View style={styles.rangeCol}>
                      <Text style={[styles.rangeAmt, { color: '#D97706' }]}>₹{Math.floor(fareEstimate.per_seat_cap)}</Text>
                      <Text style={[styles.rangeLbl, { color: c.textMuted }]}>Upper Cap</Text>
                    </View>
                  </View>
                )}

                {stopovers.length > 0 && pricePerSeat > 0 && (
                  <Text style={[styles.hint, { color: c.textSecondary }]}>
                    💡 Partial-route passengers boarding at stopovers automatically pay a fair pro-rata share (≈ ₹{Math.max(5, Math.round(pricePerSeat * 0.5))}–₹{Math.round(pricePerSeat * 0.8)}).
                  </Text>
                )}
              </>
            )}
          </View>

          {/* ── 6. Booking Mode (Instant vs Approval) ── */}
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={[styles.sectionLabel, { color: c.text }]}>6. Booking Confirmation</Text>
            <View style={styles.row}>
              <TouchableOpacity
                style={[
                  styles.modeOption,
                  {
                    backgroundColor: instantBook ? c.accentMuted : c.inputBg,
                    borderColor: instantBook ? c.accent : c.border,
                  },
                ]}
                onPress={() => setInstantBook(true)}
              >
                <Text style={[styles.modeTitle, { color: instantBook ? c.accent : c.text }]}>⚡ Instant Book</Text>
                <Text style={[styles.modeDesc, { color: c.textSecondary }]}>
                  Passengers confirm automatically. Gets 2× more bookings.
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modeOption,
                  {
                    backgroundColor: !instantBook ? c.accentMuted : c.inputBg,
                    borderColor: !instantBook ? c.accent : c.border,
                  },
                ]}
                onPress={() => setInstantBook(false)}
              >
                <Text style={[styles.modeTitle, { color: !instantBook ? c.accent : c.text }]}>📩 Review Each</Text>
                <Text style={[styles.modeDesc, { color: c.textSecondary }]}>
                  Check passenger profile &amp; approve requests manually.
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.prefSubLabel, { color: c.textSecondary, marginTop: 10 }]}>
              🛣️ En-Route Pickup Mode (after you Start Ride)
            </Text>
            <View style={styles.row}>
              <TouchableOpacity
                style={[
                  styles.modeOption,
                  {
                    backgroundColor: allowEnRoutePickup ? '#DCFCE7' : c.inputBg,
                    borderColor: allowEnRoutePickup ? '#22C55E' : c.border,
                  },
                ]}
                onPress={() => setAllowEnRoutePickup(true)}
              >
                <Text style={[styles.modeTitle, { color: allowEnRoutePickup ? '#166534' : c.text }]}>
                  🟢 Live En-Route
                </Text>
                <Text style={[styles.modeDesc, { color: c.textSecondary }]}>
                  Keep empty seats visible while driving so passengers at stopovers ahead can join.
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modeOption,
                  {
                    backgroundColor: !allowEnRoutePickup ? c.accentMuted : c.inputBg,
                    borderColor: !allowEnRoutePickup ? c.accent : c.border,
                  },
                ]}
                onPress={() => setAllowEnRoutePickup(false)}
              >
                <Text style={[styles.modeTitle, { color: !allowEnRoutePickup ? c.accent : c.text }]}>
                  🔒 Pre-book Only
                </Text>
                <Text style={[styles.modeDesc, { color: c.textSecondary }]}>
                  Scheduled mode: close public search as soon as you press Start Ride.
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* ── 7. Ride Preferences ── */}
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={[styles.sectionLabel, { color: c.text }]}>7. Ride Preferences</Text>

            <Text style={[styles.prefSubLabel, { color: c.textSecondary }]}>💬 Chattiness</Text>
            <View style={styles.chipRow}>
              {([
                { key: 'quiet', label: '🤫 Quiet' },
                { key: 'friendly', label: '🙂 Friendly' },
                { key: 'chatty', label: '🗣️ Chatty' },
              ] as const).map((opt) => (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.prefChip,
                    {
                      backgroundColor: prefs.chat === opt.key ? c.accent : c.inputBg,
                      borderColor: prefs.chat === opt.key ? c.accent : c.border,
                    },
                  ]}
                  onPress={() => setPrefs((p) => ({ ...p, chat: opt.key }))}
                >
                  <Text style={{ color: prefs.chat === opt.key ? '#fff' : c.text, fontSize: 12, fontWeight: '600' }}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {isTwoWheeler ? (
              <View style={[styles.toggleRow, { marginTop: 4 }]}>
                <Text style={[styles.toggleLabel, { color: c.text }]}>🪖 Spare pillion helmet available</Text>
                <Switch
                  value={prefs.spare_helmet}
                  onValueChange={(v) => setPrefs((p) => ({ ...p, spare_helmet: v }))}
                  trackColor={{ false: c.border, true: c.accent }}
                  thumbColor="#fff"
                />
              </View>
            ) : (
              <>
                <Text style={[styles.prefSubLabel, { color: c.textSecondary }]}>🎒 Luggage Size</Text>
                <View style={styles.chipRow}>
                  {([
                    { key: 'small', label: '🎒 Backpack' },
                    { key: 'medium', label: '🧳 Cabin Bag' },
                    { key: 'large', label: '🛄 Large Suitcase' },
                  ] as const).map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      style={[
                        styles.prefChip,
                        {
                          backgroundColor: prefs.luggage === opt.key ? c.accent : c.inputBg,
                          borderColor: prefs.luggage === opt.key ? c.accent : c.border,
                        },
                      ]}
                      onPress={() => setPrefs((p) => ({ ...p, luggage: opt.key }))}
                    >
                      <Text style={{ color: prefs.luggage === opt.key ? '#fff' : c.text, fontSize: 12, fontWeight: '600' }}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={[styles.chipRow, { marginTop: 4 }]}>
                  <TouchableOpacity
                    style={[
                      styles.prefChip,
                      {
                        backgroundColor: prefs.music ? c.accentMuted : c.inputBg,
                        borderColor: prefs.music ? c.accent : c.border,
                      },
                    ]}
                    onPress={() => setPrefs((p) => ({ ...p, music: !p.music }))}
                  >
                    <Text style={{ color: prefs.music ? c.accent : c.textMuted, fontSize: 12, fontWeight: '600' }}>
                      🎵 {prefs.music ? 'Music On' : 'No Music'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.prefChip,
                      {
                        backgroundColor: prefs.smoking ? c.accentMuted : c.inputBg,
                        borderColor: prefs.smoking ? c.accent : c.border,
                      },
                    ]}
                    onPress={() => setPrefs((p) => ({ ...p, smoking: !p.smoking }))}
                  >
                    <Text style={{ color: prefs.smoking ? c.accent : c.textMuted, fontSize: 12, fontWeight: '600' }}>
                      {prefs.smoking ? '🚬 Smoking OK' : '🚭 No Smoking'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.prefChip,
                      {
                        backgroundColor: prefs.pets ? c.accentMuted : c.inputBg,
                        borderColor: prefs.pets ? c.accent : c.border,
                      },
                    ]}
                    onPress={() => setPrefs((p) => ({ ...p, pets: !p.pets }))}
                  >
                    <Text style={{ color: prefs.pets ? c.accent : c.textMuted, fontSize: 12, fontWeight: '600' }}>
                      {prefs.pets ? '🐾 Pets Welcome' : '🐾 No Pets'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>

          {/* ── 8. Extra Options & Notes ── */}
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <View style={styles.toggleRow}>
              <View>
                <Text style={[styles.toggleLabel, { color: c.text }]}>👩 Women-only ride</Text>
                <Text style={[styles.hint, { color: c.textMuted, marginTop: 2 }]}>
                  Only female passengers can discover this ride
                </Text>
              </View>
              <Switch
                value={isWomenOnly}
                onValueChange={setIsWomenOnly}
                trackColor={{ false: c.border, true: c.accent }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.toggleRow, { paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border }]}>
              <View>
                <Text style={[styles.toggleLabel, { color: c.text }]}>🗓️ Repeat Mon–Fri</Text>
                <Text style={[styles.hint, { color: c.textMuted, marginTop: 2 }]}>
                  Daily commute schedule
                </Text>
              </View>
              <Switch
                value={isRecurring}
                onValueChange={setIsRecurring}
                trackColor={{ false: c.border, true: c.accent }}
                thumbColor="#fff"
              />
            </View>

            {joinedCommunities.length > 0 && (
              <View style={{ paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border, gap: 6 }}>
                <Text style={[styles.toggleLabel, { color: c.text }]}>🏘️ Share with Community (optional)</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  <TouchableOpacity
                    style={[
                      styles.prefChip,
                      {
                        backgroundColor: selectedCommunityId === null ? c.accent : c.inputBg,
                        borderColor: selectedCommunityId === null ? c.accent : c.border,
                      },
                    ]}
                    onPress={() => setSelectedCommunityId(null)}
                  >
                    <Text style={{ color: selectedCommunityId === null ? '#fff' : c.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      🌐 Public
                    </Text>
                  </TouchableOpacity>
                  {joinedCommunities.map((cm) => (
                    <TouchableOpacity
                      key={cm.id}
                      style={[
                        styles.prefChip,
                        {
                          backgroundColor: selectedCommunityId === cm.id ? c.accent : c.inputBg,
                          borderColor: selectedCommunityId === cm.id ? c.accent : c.border,
                        },
                      ]}
                      onPress={() => setSelectedCommunityId(cm.id)}
                    >
                      <Text style={{ color: selectedCommunityId === cm.id ? '#fff' : c.textSecondary, fontSize: 12, fontWeight: '600' }}>
                        🎓 {cm.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            <TextInput
              style={[styles.notesInput, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg, marginTop: 4 }]}
              value={notes}
              onChangeText={setNotes}
              placeholder="Anything else passengers should know? (e.g. pickup landmark details, AC on)"
              placeholderTextColor={c.textMuted}
              multiline
              numberOfLines={3}
              maxLength={500}
            />
          </View>

          <AppButton
            label={loading ? 'Publishing…' : addReturnTrip ? 'Publish Outbound & Return 🚗' : 'Publish Ride 🚗'}
            onPress={handlePost}
            loading={loading}
            variant="primary"
            disabled={priceZone.zone === 'red'}
            style={{ marginTop: 8, marginBottom: 40 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Date / Time Picker Modal */}
      <Modal visible={!!showPicker} transparent animationType="slide">
        <View style={styles.pickerOverlay}>
          <View style={[styles.pickerSheet, { backgroundColor: c.surface }]}>
            <Text style={[styles.pickerTitle, { color: c.text }]}>
              {showPicker === 'date'
                ? '📅 Outbound date'
                : showPicker === 'time'
                ? '🕐 Outbound time'
                : showPicker === 'ret_date'
                ? '📅 Return date'
                : '🕐 Return time'}
            </Text>

            {(showPicker === 'date' || showPicker === 'ret_date') && (
              <View style={styles.pickerRow}>
                <TouchableOpacity style={[styles.adjBtn, { borderColor: c.border }]} onPress={() => adjustDate(-1)}>
                  <Text style={[styles.adjText, { color: c.text }]}>‹ Prev</Text>
                </TouchableOpacity>
                <View style={{ alignItems: 'center', flex: 1 }}>
                  <Text style={[styles.pickerBig, { color: c.text }]}>
                    {tmpDate.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long' })}
                  </Text>
                  <Text style={[{ color: c.textSecondary, fontSize: 12 }]}>
                    {tmpDate.getFullYear()}
                  </Text>
                </View>
                <TouchableOpacity style={[styles.adjBtn, { borderColor: c.border }]} onPress={() => adjustDate(1)}>
                  <Text style={[styles.adjText, { color: c.text }]}>Next ›</Text>
                </TouchableOpacity>
              </View>
            )}

            {(showPicker === 'time' || showPicker === 'ret_time') && (
              <View style={styles.pickerRow}>
                <View style={styles.timeUnit}>
                  <TouchableOpacity style={[styles.adjCircle, { borderColor: c.accent }]} onPress={() => adjustHour(1)}>
                    <Text style={[styles.adjCircleText, { color: c.accent }]}>＋</Text>
                  </TouchableOpacity>
                  <Text style={[styles.pickerBig, { color: c.text }]}>
                    {String(tmpDate.getHours()).padStart(2, '0')}
                  </Text>
                  <TouchableOpacity style={[styles.adjCircle, { borderColor: c.accent }]} onPress={() => adjustHour(-1)}>
                    <Text style={[styles.adjCircleText, { color: c.accent }]}>－</Text>
                  </TouchableOpacity>
                  <Text style={[styles.timeLabel, { color: c.textMuted }]}>Hour</Text>
                </View>
                <Text style={[styles.pickerBig, { color: c.text, alignSelf: 'center', marginBottom: 24 }]}>:</Text>
                <View style={styles.timeUnit}>
                  <TouchableOpacity style={[styles.adjCircle, { borderColor: c.accent }]} onPress={() => adjustMinute(5)}>
                    <Text style={[styles.adjCircleText, { color: c.accent }]}>＋</Text>
                  </TouchableOpacity>
                  <Text style={[styles.pickerBig, { color: c.text }]}>
                    {String(tmpDate.getMinutes()).padStart(2, '0')}
                  </Text>
                  <TouchableOpacity style={[styles.adjCircle, { borderColor: c.accent }]} onPress={() => adjustMinute(-5)}>
                    <Text style={[styles.adjCircleText, { color: c.accent }]}>－</Text>
                  </TouchableOpacity>
                  <Text style={[styles.timeLabel, { color: c.textMuted }]}>Min (±5)</Text>
                </View>
              </View>
            )}

            <View style={styles.pickerRow}>
              <TouchableOpacity
                style={[styles.pickerAction, { borderColor: c.border, borderWidth: 1 }]}
                onPress={() => setShowPicker(null)}
              >
                <Text style={[{ color: c.text, fontWeight: '600' }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.pickerAction, { backgroundColor: c.accent }]}
                onPress={confirmPicker}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>Done ✓</Text>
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
  scroll: { padding: 20, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { fontSize: 15, fontWeight: '600' },
  title: { fontSize: 20, fontWeight: '700' },
  disclaimer: {
    fontSize: 12, borderRadius: 10, padding: 10, lineHeight: 18,
  },
  card: { borderRadius: 16, padding: 16, borderWidth: 1, gap: 12 },
  sectionLabel: { fontSize: 14, fontWeight: '700' },
  routeConnector: { width: 2, height: 8, marginLeft: 18, borderRadius: 1 },
  row: { flexDirection: 'row', gap: 10 },
  pickerBtn: { borderRadius: 10, borderWidth: 1, padding: 12, gap: 4 },
  pickerValue: { fontSize: 15, fontWeight: '600' },
  inputLabel: { fontSize: 11, fontWeight: '600' },
  hint: { fontSize: 12 },
  vehicleChip: {
    borderRadius: 20, borderWidth: 1,
    paddingHorizontal: 14, paddingVertical: 8, marginRight: 8,
  },
  vehicleChipText: { fontSize: 13, fontWeight: '600' },
  noVehicleText: { fontSize: 13, textAlign: 'center', fontWeight: '500' },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  toggleLabel: { fontSize: 14, fontWeight: '600' },
  seatPills: { flexDirection: 'row', gap: 8 },
  seatPill: {
    width: 36, height: 36, borderRadius: 18, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  // Price stepper
  priceStepperRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  },
  priceStepBtn: {
    paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1,
  },
  priceStepText: { fontSize: 15, fontWeight: '700' },
  priceCenterBox: { flex: 1, alignItems: 'center' },
  priceBig: { fontSize: 32, fontWeight: '900' },
  zoneBanner: {
    borderRadius: 10, borderWidth: 1, padding: 10,
  },
  zoneText: { fontSize: 12, fontWeight: '700', textAlign: 'center', lineHeight: 17 },
  rangeRow: {
    flexDirection: 'row', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 8,
  },
  rangeCol: { flex: 1, alignItems: 'center' },
  rangeAmt: { fontSize: 14, fontWeight: '800' },
  rangeLbl: { fontSize: 10, fontWeight: '600', marginTop: 2 },
  // Booking mode
  modeOption: {
    flex: 1, borderRadius: 12, borderWidth: 1.5, padding: 12, gap: 4,
  },
  modeTitle: { fontSize: 14, fontWeight: '800' },
  modeDesc: { fontSize: 11, lineHeight: 15 },
  // Prefs
  prefSubLabel: { fontSize: 12, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  prefChip: {
    borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7,
  },
  notesInput: { borderRadius: 10, borderWidth: 1, padding: 12, fontSize: 14, minHeight: 75, textAlignVertical: 'top' },
  // Picker modal
  pickerOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  pickerSheet: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: 24, gap: 20,
    shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15, shadowRadius: 12, elevation: 16,
  },
  pickerTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  pickerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  pickerBig: { fontSize: 32, fontWeight: '700' },
  adjBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  adjText: { fontSize: 14, fontWeight: '600' },
  timeUnit: { alignItems: 'center', gap: 8, flex: 1 },
  adjCircle: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
  },
  adjCircleText: { fontSize: 22, fontWeight: '700', lineHeight: 28 },
  timeLabel: { fontSize: 11, fontWeight: '600' },
  pickerAction: {
    flex: 1, height: 48, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
});
