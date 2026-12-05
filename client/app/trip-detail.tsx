// ─────────────────────────────────────────────────────────────
// Trip Detail screen — BlaBlaCar-style Driver Ride Inspection & Management
// Shows interactive route map (Start -> Stopovers -> End), in-app navigation,
// full itinerary, fare & preferences, edit modal, passenger requests, and Cancel Ride.
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  ActivityIndicator, Alert, TextInput, Switch, Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { tripsApi, bookingApi, Trip, Booking } from '@/services/api';
import { RouteMapLayout } from '@/components/RouteMapLayout';

const TRIP_STATUS_META: Record<string, { color: string; bg: string; label: string }> = {
  open:        { color: '#166534', bg: '#DCFCE7', label: '🟢 Open for Bookings' },
  full:        { color: '#92400E', bg: '#FEF3C7', label: '💺 All Seats Booked'  },
  in_progress: { color: '#1E40AF', bg: '#DBEAFE', label: '🚗 Ride In Progress'   },
  completed:   { color: '#374151', bg: '#F3F4F6', label: '🏁 Completed'         },
  cancelled:   { color: '#991B1B', bg: '#FEE2E2', label: '🚫 Cancelled'         },
};

const CANCEL_REASONS = [
  'Plans changed',
  'Departure timing changed',
  'Vehicle issue',
  'Going via a different route',
];

const CHAT_LABELS: Record<string, string> = {
  quiet: '🤫 Quiet ride',
  friendly: '🙂 Friendly chat',
  chatty: '🗣️ Loves to chat',
};

const LUGGAGE_LABELS: Record<string, string> = {
  small: '🎒 Small bag',
  medium: '🧳 Cabin luggage',
  large: '🛄 Large suitcase',
};

export default function TripDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { theme } = useThemeStore();
  const c = theme.colors;
  const { user } = useAuthStore();

  const [trip, setTrip] = useState<Trip | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [bookingActionId, setBookingActionId] = useState<string | null>(null);

  // Cancel Ride state
  const [showCancelPanel, setShowCancelPanel] = useState(false);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]!);
  const [customCancelReason, setCustomCancelReason] = useState('');

  // Quick Edit Trip Modal
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editFarePerSeat, setEditFarePerSeat] = useState('');
  const [editSeats, setEditSeats] = useState('1');
  const [editNotes, setEditNotes] = useState('');
  const [editInstantBook, setEditInstantBook] = useState(false);
  const [editEnRoutePickup, setEditEnRoutePickup] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadTrip = useCallback(async (silent = false) => {
    if (!id) return;
    if (!silent) setLoading(true);
    try {
      const data = await tripsApi.get(id);
      setTrip(data);
    } catch (e) {
      Alert.alert('Error', (e as Error).message ?? 'Could not load ride details');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    void loadTrip();
  }, [loadTrip]);

  useFocusEffect(
    useCallback(() => {
      void loadTrip(true);
    }, [loadTrip]),
  );

  const openEditModal = () => {
    if (!trip) return;
    const perSeat =
      trip.fare_per_seat != null
        ? Math.round(Number(trip.fare_per_seat))
        : Math.round(Number(trip.fare_set) / Math.max(1, trip.seats_total));
    setEditFarePerSeat(String(perSeat));
    setEditSeats(String(trip.seats_total));
    setEditNotes(trip.notes ?? '');
    setEditInstantBook(Boolean(trip.instant_book));
    setEditEnRoutePickup(Boolean(trip.allow_enroute_pickup));
    setEditModalVisible(true);
  };

  const handleSaveEdit = async () => {
    if (!trip) return;
    const fareVal = Number(editFarePerSeat);
    const seatsVal = parseInt(editSeats, 10);
    if (isNaN(fareVal) || fareVal < 0) {
      Alert.alert('Invalid fare', 'Enter a valid per-seat contribution amount.');
      return;
    }
    if (isNaN(seatsVal) || seatsVal < 1 || seatsVal > 6) {
      Alert.alert('Invalid seats', 'Enter between 1 and 6 seats.');
      return;
    }
    setSavingEdit(true);
    try {
      await tripsApi.update(trip.id, {
        fare_per_seat: fareVal,
        seats_total: seatsVal,
        notes: editNotes.trim(),
        instant_book: editInstantBook,
        allow_enroute_pickup: editEnRoutePickup,
      });
      setEditModalVisible(false);
      await loadTrip(true);
    } catch (e) {
      Alert.alert('Update Failed', (e as Error).message ?? 'Could not update ride');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleEnRouteMode = async () => {
    if (!trip) return;
    const nextVal = !trip.allow_enroute_pickup;
    setActionLoading(true);
    try {
      await tripsApi.update(trip.id, { allow_enroute_pickup: nextVal });
      await loadTrip(true);
    } catch (e) {
      Alert.alert('Error', (e as Error).message ?? 'Could not switch pickup mode');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStartTrip = async () => {
    if (!trip) return;
    setActionLoading(true);
    try {
      await tripsApi.start(trip.id);
      await loadTrip(true);
      const activeBookings = (trip.bookings ?? []).filter(
        (b) => b.status === 'accepted' || b.status === 'started',
      );
      router.push({
        pathname: '/live-ride',
        params: {
          tripId: trip.id,
          ...(activeBookings[0] ? { bookingId: activeBookings[0].id } : {}),
        },
      });
    } catch (e) {
      Alert.alert('Error', (e as Error).message ?? 'Could not start ride');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelTrip = async () => {
    if (!trip) return;
    const finalReason = customCancelReason.trim() || cancelReason;
    setActionLoading(true);
    try {
      await tripsApi.cancel(trip.id, finalReason);
      setShowCancelPanel(false);
      Alert.alert('Ride Cancelled', 'Your offered ride has been cancelled and passengers notified.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (e) {
      Alert.alert('Cancel Failed', (e as Error).message ?? 'Could not cancel ride');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAcceptBooking = async (bookingId: string) => {
    setBookingActionId(bookingId);
    try {
      await bookingApi.accept(bookingId);
      await loadTrip(true);
    } catch (e) {
      Alert.alert('Error', (e as Error).message ?? 'Could not accept passenger');
    } finally {
      setBookingActionId(null);
    }
  };

  const handleDeclineBooking = (bookingId: string) => {
    Alert.alert('Decline Request?', 'This passenger will be notified and seats stay open.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Decline',
        style: 'destructive',
        onPress: async () => {
          setBookingActionId(bookingId);
          try {
            await bookingApi.decline(bookingId);
            await loadTrip(true);
          } catch (e) {
            Alert.alert('Error', (e as Error).message ?? 'Could not decline');
          } finally {
            setBookingActionId(null);
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={c.accent} />
        </View>
      </SafeAreaView>
    );
  }

  if (!trip) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
        <View style={[styles.header, { borderBottomColor: c.border }]}>
          <TouchableOpacity onPress={() => router.back()}>
            <Text style={[styles.backText, { color: c.accent }]}>← Back</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: c.text }]}>Ride Details</Text>
          <View style={{ width: 48 }} />
        </View>
        <View style={styles.center}>
          <Text style={{ fontSize: 42 }}>🔍</Text>
          <Text style={[styles.sectionTitle, { color: c.text }]}>Ride not found</Text>
        </View>
      </SafeAreaView>
    );
  }

  const isDriver = trip.rider_id === user?.id;
  const statusMeta = TRIP_STATUS_META[trip.status] ?? TRIP_STATUS_META.open;
  const orderedStops = [...(trip.stopovers ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const tripBookings: Booking[] = trip.bookings ?? [];
  const activePassengers = tripBookings.filter((b) =>
    ['pending', 'accepted', 'started'].includes(b.status),
  );
  const canModifyOrCancel = isDriver && (trip.status === 'open' || trip.status === 'full');
  const distKm = trip.distance_m ? (Number(trip.distance_m) / 1000).toFixed(1) : null;
  const durMins = trip.duration_s ? Math.max(1, Math.round(Number(trip.duration_s) / 60)) : null;
  const perSeatFare =
    trip.fare_per_seat != null
      ? Math.round(Number(trip.fare_per_seat))
      : Math.round(Number(trip.fare_set) / Math.max(1, trip.seats_total));

  const departDate = new Date(trip.depart_at);
  const dateStr = departDate.toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'short',
  });
  const timeStr = departDate.toLocaleTimeString('en-IN', {
    hour: '2-digit', minute: '2-digit', hour12: true,
  });

  const firstActiveBooking = tripBookings.find((b) => b.status === 'accepted' || b.status === 'started');

  const openInAppNavigation = () => {
    router.push({
      pathname: '/live-ride',
      params: {
        tripId: trip.id,
        mode: 'navigate',
        ...(firstActiveBooking ? { bookingId: firstActiveBooking.id } : {}),
      },
    });
  };

  return (
    <>
      <RouteMapLayout
        title="Ride Details"
        onBack={() => router.back()}
        rightAction={
          canModifyOrCancel ? (
            <TouchableOpacity onPress={openEditModal}>
              <Text style={[styles.editLink, { color: c.accent }]}>Edit</Text>
            </TouchableOpacity>
          ) : undefined
        }
        myUserId={user?.id ?? ''}
        riderId={trip.rider_id}
        isRider={isDriver}
        routeGeoJson={trip.route_geojson ?? null}
        origin={{ lat: Number(trip.origin_lat), lng: Number(trip.origin_lng), label: trip.origin_label }}
        destination={{ lat: Number(trip.dest_lat), lng: Number(trip.dest_lng), label: trip.dest_label }}
        stopovers={orderedStops}
        distanceKm={distKm}
        durationMins={durMins}
        onOpenFullNav={trip.status !== 'cancelled' ? openInAppNavigation : undefined}
        navButtonLabel="🧭 Open Turn-by-Turn Navigation"
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void loadTrip(true);
        }}
        footer={
          isDriver && trip.status !== 'completed' && trip.status !== 'cancelled' ? (
            <View style={styles.stickyFooterRow}>
              <TouchableOpacity
                style={[styles.stickyNavBtn, { borderColor: c.primary, backgroundColor: c.inputBg }]}
                onPress={openInAppNavigation}
              >
                <Text style={[styles.stickyNavBtnText, { color: c.text }]}>🧭 Navigate</Text>
              </TouchableOpacity>

              {trip.status === 'in_progress' ? (
                <TouchableOpacity
                  style={[styles.stickyPrimaryBtn, { backgroundColor: c.accent }]}
                  onPress={() =>
                    router.push({
                      pathname: '/live-ride',
                      params: {
                        tripId: trip.id,
                        ...(firstActiveBooking ? { bookingId: firstActiveBooking.id } : {}),
                      },
                    })
                  }
                >
                  <Text style={styles.primaryBtnText}>📍 Live Ride Screen</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.stickyPrimaryBtn, { backgroundColor: '#10B981' }]}
                  onPress={handleStartTrip}
                  disabled={actionLoading}
                >
                  {actionLoading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>🚗 Start Ride</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          ) : undefined
        }
      >
        {/* Status Banner */}
        <View style={[styles.statusBanner, { backgroundColor: statusMeta.bg }]}>
          <Text style={[styles.statusBannerText, { color: statusMeta.color }]}>
            {statusMeta.label}
          </Text>
          <Text style={[styles.statusMetaSub, { color: statusMeta.color }]}>
            {dateStr} · {timeStr}
          </Text>
        </View>

        {/* Full Itinerary Card (Start -> Stopovers -> End) */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <View style={styles.cardHeaderRow}>
            <Text style={[styles.sectionTitle, { color: c.text }]}>Itinerary &amp; Stopovers</Text>
            {(distKm || durMins) && (
              <Text style={[styles.metaRight, { color: c.textSecondary }]}>
                {distKm ? `${distKm} km` : ''}{distKm && durMins ? ' · ' : ''}{durMins ? `~${durMins} min` : ''}
              </Text>
            )}
          </View>

          <View style={styles.timeline}>
            <View style={styles.tlItem}>
              <View style={[styles.tlBadge, { backgroundColor: '#10B981' }]}>
                <Text style={styles.tlBadgeText}>A</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tlCaption, { color: c.textMuted }]}>DEPARTURE · {timeStr}</Text>
                <Text style={[styles.tlValue, { color: c.text }]}>{trip.origin_label}</Text>
              </View>
            </View>

            {orderedStops.map((st, idx) => (
              <View key={`it-stop-${idx}`} style={styles.tlItem}>
                <View style={[styles.tlBadge, { backgroundColor: '#F59E0B' }]}>
                  <Text style={styles.tlBadgeText}>{idx + 1}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.tlCaption, { color: '#B45309' }]}>
                    STOPOVER {idx + 1}
                    {st.est_offset_mins ? ` · ~${st.est_offset_mins} min after start` : ''}
                  </Text>
                  <Text style={[styles.tlValue, { color: c.text }]}>{st.label}</Text>
                </View>
              </View>
            ))}

            <View style={styles.tlItem}>
              <View style={[styles.tlBadge, { backgroundColor: '#EF4444' }]}>
                <Text style={styles.tlBadgeText}>B</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tlCaption, { color: c.textMuted }]}>DESTINATION</Text>
                <Text style={[styles.tlValue, { color: c.text }]}>{trip.dest_label}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Fare, Vehicle & Ride Preferences */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>Contribution &amp; Ride Settings</Text>
          <View style={styles.statsGrid}>
            <View style={[styles.statBox, { backgroundColor: c.inputBg }]}>
              <Text style={[styles.statLabel, { color: c.textMuted }]}>Per Seat</Text>
              <Text style={[styles.statVal, { color: c.accent }]}>₹{perSeatFare}</Text>
            </View>
            <View style={[styles.statBox, { backgroundColor: c.inputBg }]}>
              <Text style={[styles.statLabel, { color: c.textMuted }]}>Seats Left</Text>
              <Text style={[styles.statVal, { color: c.text }]}>
                {trip.seats_available} / {trip.seats_total}
              </Text>
            </View>
            <View style={[styles.statBox, { backgroundColor: c.inputBg }]}>
              <Text style={[styles.statLabel, { color: c.textMuted }]}>Legal Cap</Text>
              <Text style={[styles.statVal, { color: c.text }]}>
                ₹{Math.round(Number(trip.fare_cap))}
              </Text>
            </View>
          </View>

          {trip.vehicle_name ? (
            <Text style={[styles.vehicleRow, { color: c.textSecondary }]}>
              🚗 {trip.vehicle_name}
            </Text>
          ) : null}

          <View style={styles.prefGrid}>
            <View style={[styles.prefPill, { backgroundColor: trip.instant_book ? '#DCFCE7' : c.inputBg, borderColor: trip.instant_book ? '#22C55E' : c.border }]}>
              <Text style={[styles.prefText, { color: trip.instant_book ? '#166534' : c.textSecondary }]}>
                {trip.instant_book ? '⚡ Instant Book ON' : '📩 Manual Approval'}
              </Text>
            </View>
            {isDriver && ['open', 'full', 'in_progress'].includes(trip.status) ? (
              <TouchableOpacity
                style={[
                  styles.prefPill,
                  {
                    backgroundColor: trip.allow_enroute_pickup ? '#DCFCE7' : c.inputBg,
                    borderColor: trip.allow_enroute_pickup ? '#22C55E' : c.border,
                  },
                ]}
                onPress={handleToggleEnRouteMode}
                disabled={actionLoading}
              >
                <Text style={[styles.prefText, { color: trip.allow_enroute_pickup ? '#166534' : c.textSecondary }]}>
                  {trip.allow_enroute_pickup ? '🟢 En-Route Live Pickups ON · Tap to lock' : '🔒 Pre-book Only · Tap to allow live pickups'}
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={[styles.prefPill, { backgroundColor: trip.allow_enroute_pickup ? '#DCFCE7' : c.inputBg, borderColor: trip.allow_enroute_pickup ? '#22C55E' : c.border }]}>
                <Text style={[styles.prefText, { color: trip.allow_enroute_pickup ? '#166534' : c.textSecondary }]}>
                  {trip.allow_enroute_pickup ? '🟢 En-Route Pickups ON' : '🔒 Pre-book Only'}
                </Text>
              </View>
            )}
            {trip.max_two_in_back && (
              <View style={[styles.prefPill, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}>
                <Text style={[styles.prefText, { color: '#1D4ED8' }]}>🪑 Max 2 in back</Text>
              </View>
            )}
            {trip.prefs?.chat && (
              <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                <Text style={[styles.prefText, { color: c.textSecondary }]}>
                  {CHAT_LABELS[trip.prefs.chat] ?? trip.prefs.chat}
                </Text>
              </View>
            )}
            {trip.prefs?.luggage && (
              <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                <Text style={[styles.prefText, { color: c.textSecondary }]}>
                  {LUGGAGE_LABELS[trip.prefs.luggage] ?? trip.prefs.luggage}
                </Text>
              </View>
            )}
            <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
              <Text style={[styles.prefText, { color: c.textSecondary }]}>
                {trip.prefs?.music !== false ? '🎵 Music ON' : '🔇 Quiet'}
              </Text>
            </View>
          </View>

          {trip.notes ? (
            <View style={[styles.notesBox, { backgroundColor: c.inputBg }]}>
              <Text style={[styles.notesText, { color: c.textSecondary }]}>📝 “{trip.notes}”</Text>
            </View>
          ) : null}
        </View>

        {/* Passengers & Booking Requests (Driver view) */}
        {isDriver && (
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={[styles.sectionTitle, { color: c.text }]}>
              Co-Travelers ({tripBookings.length})
            </Text>

            {tripBookings.length === 0 ? (
              <Text style={[styles.emptyPaxText, { color: c.textMuted }]}>
                No passenger bookings yet. Passengers searching along your route will appear here.
              </Text>
            ) : (
              tripBookings.map((b) => (
                <TouchableOpacity
                  key={b.id}
                  style={[styles.paxRow, { backgroundColor: c.inputBg, borderColor: c.border }]}
                  onPress={() => router.push({ pathname: '/booking-detail', params: { id: b.id } })}
                  activeOpacity={0.8}
                >
                  <View style={styles.paxTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.paxName, { color: c.text }]}>
                        👤 {b.passenger_name ?? 'Passenger'} · ⭐ {b.passenger_trust ?? 50}
                      </Text>
                      <Text style={[styles.paxLeg, { color: c.textSecondary }]} numberOfLines={1}>
                        📍 {b.pickup_landmark ?? b.pickup_label ?? trip.origin_label} → {b.dropoff_landmark ?? b.dropoff_label ?? trip.dest_label}
                      </Text>
                      <Text style={[styles.paxStatus, { color: c.accent }]}>
                        {b.status.toUpperCase()} · 💺 {b.seats_booked} seat(s) · Cash ₹{b.fare_share != null ? Math.round(b.fare_share) : perSeatFare}
                      </Text>
                    </View>
                    <Text style={{ color: c.accent, fontWeight: '700' }}>›</Text>
                  </View>

                  {b.status === 'pending' && (
                    <View style={styles.paxActions}>
                      <TouchableOpacity
                        style={[styles.paxBtn, { backgroundColor: '#10B981' }]}
                        onPress={() => handleAcceptBooking(b.id)}
                        disabled={bookingActionId === b.id}
                      >
                        {bookingActionId === b.id ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <Text style={styles.paxBtnText}>✅ Approve</Text>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.paxBtn, { backgroundColor: '#EF4444' }]}
                        onPress={() => handleDeclineBooking(b.id)}
                        disabled={bookingActionId === b.id}
                      >
                        <Text style={styles.paxBtnText}>❌ Decline</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {/* BlaBlaCar-Style Cancel Ride Panel */}
        {canModifyOrCancel && (
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            {showCancelPanel ? (
              <View style={{ gap: 10 }}>
                <Text style={[styles.sectionTitle, { color: '#DC2626' }]}>Cancel Offered Ride</Text>
                {activePassengers.length > 0 && (
                  <View style={[styles.warnBox, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}>
                    <Text style={{ color: '#92400E', fontSize: 12, fontWeight: '600' }}>
                      ⚠️ {activePassengers.length} passenger(s) have active requests/bookings on this ride and will be notified immediately.
                    </Text>
                  </View>
                )}
                <Text style={[styles.reasonLabel, { color: c.textSecondary }]}>Select reason:</Text>
                <View style={styles.reasonGrid}>
                  {CANCEL_REASONS.map((r) => {
                    const selected = cancelReason === r && !customCancelReason.trim();
                    return (
                      <TouchableOpacity
                        key={r}
                        style={[
                          styles.reasonChip,
                          {
                            borderColor: selected ? '#EF4444' : c.border,
                            backgroundColor: selected ? '#FEE2E2' : c.inputBg,
                          },
                        ]}
                        onPress={() => {
                          setCancelReason(r);
                          setCustomCancelReason('');
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: selected ? '#991B1B' : c.textSecondary }}>
                          {r}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <TextInput
                  style={[styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.inputBg }]}
                  value={customCancelReason}
                  onChangeText={setCustomCancelReason}
                  placeholder="Or write a custom note for passengers..."
                  placeholderTextColor={c.textMuted}
                />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    style={[styles.cancelActionBtn, { backgroundColor: '#EF4444', flex: 1 }]}
                    onPress={handleCancelTrip}
                    disabled={actionLoading}
                  >
                    {actionLoading ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Confirm Cancel Ride</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.cancelActionBtn, { backgroundColor: c.inputBg, flex: 1 }]}
                    onPress={() => setShowCancelPanel(false)}
                  >
                    <Text style={[styles.primaryBtnText, { color: c.text }]}>Keep Ride</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.cancelTriggerBtn, { backgroundColor: '#FEE2E2', borderColor: '#EF4444' }]}
                onPress={() => setShowCancelPanel(true)}
              >
                <Text style={{ color: '#DC2626', fontWeight: '800', fontSize: 14 }}>🚫 Cancel This Ride</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </RouteMapLayout>

      {/* Quick Edit Ride Modal */}
      <Modal visible={editModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>✏️ Edit Ride Details</Text>

            <View style={{ gap: 4 }}>
              <Text style={[styles.fieldLabel, { color: c.textSecondary }]}>Contribution per seat (₹)</Text>
              <TextInput
                style={[styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.inputBg }]}
                value={editFarePerSeat}
                onChangeText={setEditFarePerSeat}
                keyboardType="numeric"
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={[styles.fieldLabel, { color: c.textSecondary }]}>Total seats offered (1–6)</Text>
              <TextInput
                style={[styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.inputBg }]}
                value={editSeats}
                onChangeText={setEditSeats}
                keyboardType="number-pad"
                maxLength={1}
              />
            </View>

            <View style={styles.switchRow}>
              <Text style={[styles.fieldLabel, { color: c.text }]}>⚡ Instant Book</Text>
              <Switch value={editInstantBook} onValueChange={setEditInstantBook} trackColor={{ true: c.accent }} />
            </View>

            <View style={styles.switchRow}>
              <Text style={[styles.fieldLabel, { color: c.text }]}>🟢 Allow Live En-Route Pickups</Text>
              <Switch value={editEnRoutePickup} onValueChange={setEditEnRoutePickup} trackColor={{ true: '#10B981' }} />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={[styles.fieldLabel, { color: c.textSecondary }]}>Driver notes</Text>
              <TextInput
                style={[styles.input, { borderColor: c.border, color: c.text, backgroundColor: c.inputBg, minHeight: 68 }]}
                value={editNotes}
                onChangeText={setEditNotes}
                multiline
                placeholder="Pickup instructions, luggage notes..."
                placeholderTextColor={c.textMuted}
              />
            </View>

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: c.accent }]}
              onPress={handleSaveEdit}
              disabled={savingEdit}
            >
              {savingEdit ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Save Changes</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setEditModalVisible(false)}>
              <Text style={{ color: c.textSecondary, fontWeight: '600' }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1,
  },
  backText: { fontSize: 15, fontWeight: '600' },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  editLink: { fontSize: 15, fontWeight: '700' },

  scroll: { padding: 16, gap: 14, paddingBottom: 48 },

  statusBanner: { borderRadius: 14, padding: 14, gap: 3 },
  statusBannerText: { fontSize: 15, fontWeight: '800' },
  statusMetaSub: { fontSize: 13, fontWeight: '600' },

  mapCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  mapFrame: { height: 230, width: '100%' },
  wpStrip: { paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  wpPill: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  wpPillText: { fontSize: 11, fontWeight: '700' },
  inAppNavBtn: { paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  inAppNavBtnText: { color: '#fff', fontSize: 13, fontWeight: '800' },

  card: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 12 },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  metaRight: { fontSize: 12, fontWeight: '600' },

  timeline: { gap: 12 },
  tlItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  tlBadge: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  tlBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  tlCaption: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  tlValue: { fontSize: 14, fontWeight: '600', marginTop: 1 },

  statsGrid: { flexDirection: 'row', gap: 8 },
  statBox: { flex: 1, borderRadius: 10, padding: 10, alignItems: 'center' },
  statLabel: { fontSize: 11, fontWeight: '600' },
  statVal: { fontSize: 16, fontWeight: '800', marginTop: 2 },
  vehicleRow: { fontSize: 13, fontWeight: '600' },
  prefGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  prefPill: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
  prefText: { fontSize: 12, fontWeight: '600' },
  notesBox: { borderRadius: 10, padding: 10 },
  notesText: { fontSize: 13, fontStyle: 'italic' },

  emptyPaxText: { fontSize: 13, textAlign: 'center', paddingVertical: 8 },
  paxRow: { borderRadius: 12, borderWidth: 1, padding: 12, gap: 8 },
  paxTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  paxName: { fontSize: 14, fontWeight: '700' },
  paxLeg: { fontSize: 12, marginTop: 2 },
  paxStatus: { fontSize: 11, fontWeight: '700', marginTop: 3 },
  paxActions: { flexDirection: 'row', gap: 8 },
  paxBtn: { flex: 1, borderRadius: 8, paddingVertical: 8, alignItems: 'center' },
  paxBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },

  primaryActions: { gap: 10 },
  primaryBtn: { borderRadius: 14, paddingVertical: 15, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  stickyFooterRow: { flexDirection: 'row', gap: 10 },
  stickyNavBtn: {
    flex: 0.9, borderRadius: 14, borderWidth: 1,
    paddingVertical: 14, alignItems: 'center', justifyContent: 'center',
  },
  stickyNavBtnText: { fontSize: 14, fontWeight: '700' },
  stickyPrimaryBtn: {
    flex: 1.4, borderRadius: 14,
    paddingVertical: 14, alignItems: 'center', justifyContent: 'center',
  },

  warnBox: { borderRadius: 10, borderWidth: 1, padding: 10 },
  reasonLabel: { fontSize: 12, fontWeight: '600' },
  reasonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reasonChip: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  cancelActionBtn: { borderRadius: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  cancelTriggerBtn: { borderRadius: 12, borderWidth: 1, paddingVertical: 13, alignItems: 'center' },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  fieldLabel: { fontSize: 12, fontWeight: '700' },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  modalCancel: { paddingVertical: 10, alignItems: 'center' },
});
