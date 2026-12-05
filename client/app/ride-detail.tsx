// ─────────────────────────────────────────────────────────────
// Ride Detail screen — BlaBlaCar-style pre-booking inspection
// Shows route timeline, stopovers, pickup/dropoff landmarks,
// driver profile & preferences, seat picker, cash-only contribution,
// and Instant Book vs Request Booking action.
// ─────────────────────────────────────────────────────────────
import React, { useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Alert, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { useTripsStore } from '@/store/tripsStore';
import { bookingApi } from '@/services/api';
import { RouteMapLayout } from '@/components/RouteMapLayout';

const CHAT_LABELS: Record<string, string> = {
  quiet: '🤫 Quiet ride',
  friendly: '🙂 Friendly chat',
  chatty: '🗣️ Loves to chat',
};

const LUGGAGE_LABELS: Record<string, string> = {
  small: '🎒 Small backpack',
  medium: '🧳 Cabin bag',
  large: '🛄 Large suitcase',
};

export default function RideDetailScreen() {
  const router = useRouter();
  const { theme } = useThemeStore();
  const c = theme.colors;
  const { user } = useAuthStore();
  const { selectedRide, setSelectedRide } = useTripsStore();

  const [seats, setSeats] = useState<number>(selectedRide?.seats ?? 1);
  const [bookingLoading, setBookingLoading] = useState(false);

  if (!selectedRide) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
        <TouchableOpacity style={styles.backHeader} onPress={() => router.back()}>
          <Text style={[styles.backText, { color: c.accent }]}>← Back</Text>
        </TouchableOpacity>
        <View style={styles.centered}>
          <Text style={{ fontSize: 40 }}>🔍</Text>
          <Text style={[styles.emptyTitle, { color: c.text }]}>No ride selected</Text>
          <Text style={[styles.emptySub, { color: c.textSecondary }]}>
            Go back to Search Rides to choose a trip.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const { match, pickup, dropoff } = selectedRide;
  const depDate = new Date(match.departure_time);
  const dateStr = depDate.toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'short',
  });
  const timeStr = depDate.toLocaleTimeString('en-IN', {
    hour: '2-digit', minute: '2-digit', hour12: true,
  });

  const perSeatFare =
    match.pro_rata_fare_set ??
    match.fare_per_seat ??
    (match.fare_set != null ? Math.ceil(match.fare_set / Math.max(1, match.seats_total ?? match.seats_available + 1)) : 0);

  const totalContribution = Math.max(1, Math.round(perSeatFare * seats));
  const isTwoWheeler = match.vehicle_type === 'bike' || match.vehicle_type === 'scooter';
  const prefs = match.prefs;

  const handleBook = async () => {
    setBookingLoading(true);
    try {
      const booking = await bookingApi.create({
        trip_id: match.trip_id,
        seats_booked: seats,
        pickup_label: pickup?.label ?? match.origin_label,
        pickup_lat: pickup?.lat,
        pickup_lng: pickup?.lng,
        dropoff_label: dropoff?.label ?? match.destination_label,
        dropoff_lat: dropoff?.lat,
        dropoff_lng: dropoff?.lng,
        pickup_landmark: match.smart_pickup.landmark ?? undefined,
        dropoff_landmark: match.smart_dropoff?.landmark ?? undefined,
        walking_distance_m: match.walking_distance_m,
        sub_leg_distance_km: match.sub_leg_distance_km,
        fare_share: totalContribution,
      });

      setSelectedRide(null);
      Alert.alert(
        match.instant_book ? 'Booking Confirmed! ⚡' : 'Booking Request Sent! 📩',
        match.instant_book
          ? `Your seat is confirmed immediately! Your 4-digit Boarding OTP is ${booking.boarding_otp ?? 'ready in ticket'}.\n\nPay ₹${totalContribution} directly to ${match.rider_name} in the vehicle.`
          : `Waiting for ${match.rider_name} to accept your request.\n\nContribution: ₹${totalContribution} (direct cash in vehicle).`,
        [
          {
            text: 'View Booking Ticket',
            onPress: () => router.replace(`/booking-detail?id=${booking.id}`),
          },
        ],
      );
    } catch (err) {
      Alert.alert('Booking Failed', err instanceof Error ? err.message : 'Could not complete booking');
    } finally {
      setBookingLoading(false);
    }
  };

  return (
    <RouteMapLayout
      title="Ride Details"
      onBack={() => router.back()}
      myUserId={user?.id ?? ''}
      riderId={match.rider_id}
      isRider={false}
      routeGeoJson={match.route_geojson ?? null}
      origin={
        match.origin_lat != null && match.origin_lng != null
          ? { lat: Number(match.origin_lat), lng: Number(match.origin_lng), label: match.origin_label }
          : null
      }
      destination={
        match.dest_lat != null && match.dest_lng != null
          ? { lat: Number(match.dest_lat), lng: Number(match.dest_lng), label: match.destination_label }
          : null
      }
      pickup={
        match.smart_pickup
          ? { lat: match.smart_pickup.lat, lng: match.smart_pickup.lng, label: match.smart_pickup.landmark ?? pickup?.label }
          : pickup ?? null
      }
      dropoff={
        match.smart_dropoff
          ? { lat: match.smart_dropoff.lat, lng: match.smart_dropoff.lng, label: match.smart_dropoff.landmark ?? dropoff?.label }
          : dropoff ?? null
      }
      stopovers={match.stopovers ?? null}
      distanceKm={match.total_distance_km ?? match.sub_leg_distance_km}
      durationMins={match.duration_mins}
      footer={
        <TouchableOpacity
          style={[styles.bookBtn, { backgroundColor: c.accent }]}
          onPress={handleBook}
          disabled={bookingLoading}
        >
          {bookingLoading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.bookBtnText}>
              {match.instant_book
                ? `⚡ Book Instantly · ₹${totalContribution}`
                : `📩 Request ${seats} Seat${seats > 1 ? 's' : ''} · ₹${totalContribution}`}
            </Text>
          )}
        </TouchableOpacity>
      }
    >
      {/* Live En-Route Banner (if driver already started & enabled mid-route pickups) */}
      {match.trip_status === 'in_progress' && (
        <View style={[styles.instantPill, { backgroundColor: '#DCFCE7', borderColor: '#22C55E', alignSelf: 'stretch' }]}>
          <Text style={[styles.instantPillText, { textAlign: 'center' }]}>
            🚗 Driver is already on the route — board right at your stopover!
          </Text>
        </View>
      )}

      {/* Date & Booking Badge */}
      <View style={styles.dateRow}>
        <View>
          <Text style={[styles.dateTitle, { color: c.text }]}>{dateStr}</Text>
          <Text style={[styles.timeSub, { color: c.accent }]}>
            🕐 Departs {timeStr} {match.relative_time_badge ? `· ${match.relative_time_badge}` : ''}
          </Text>
        </View>
        {match.instant_book ? (
          <View style={[styles.instantPill, { backgroundColor: '#DCFCE7', borderColor: '#22C55E' }]}>
            <Text style={styles.instantPillText}>⚡ Instant Book</Text>
          </View>
        ) : (
          <View style={[styles.instantPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
            <Text style={[styles.instantPillText, { color: c.textSecondary }]}>📩 Approval Req.</Text>
          </View>
        )}
      </View>

      {/* Route & Meeting Points Timeline */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>Route &amp; Meeting Points</Text>

          <View style={styles.timeline}>
            {/* Driver origin */}
            <View style={styles.tlItem}>
              <Text style={styles.tlDot}>⚪</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tlLabelMuted, { color: c.textMuted }]}>Driver starts from</Text>
                <Text style={[styles.tlText, { color: c.textSecondary }]}>{match.origin_label}</Text>
              </View>
            </View>

            {/* Passenger Smart Pickup */}
            <View style={[styles.tlHighlight, { backgroundColor: c.accentMuted, borderColor: c.accent }]}>
              <Text style={{ fontSize: 16 }}>📍</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tlLabelAccent, { color: c.accent }]}>YOUR BOARDING POINT</Text>
                <Text style={[styles.tlHighlightText, { color: c.text }]}>
                  {match.smart_pickup.landmark ?? pickup?.label ?? match.origin_label}
                </Text>
                {match.walking_distance_m > 0 && (
                  <Text style={[styles.tlWalk, { color: c.textSecondary }]}>
                    🚶 ~{match.walking_distance_m}m walk from your searched pickup
                  </Text>
                )}
              </View>
            </View>

            {/* Stopovers if any */}
            {match.stopovers && match.stopovers.length > 0 && (
              <View style={styles.stopoverNote}>
                <Text style={[styles.tlLabelMuted, { color: '#B45309', marginBottom: 4 }]}>Route Stopovers</Text>
                {match.stopovers.map((s, idx) => (
                  <Text key={`rd-stop-${idx}`} style={[styles.tlText, { color: c.textSecondary, marginBottom: 2 }]}>
                    🟡 Stop {idx + 1}: {s.label}
                  </Text>
                ))}
              </View>
            )}

            {/* Passenger Smart Dropoff */}
            <View style={[styles.tlHighlight, { backgroundColor: c.inputBg, borderColor: c.border }]}>
              <Text style={{ fontSize: 16 }}>🏁</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tlLabelMuted, { color: c.textMuted }]}>YOUR DROP-OFF POINT</Text>
                <Text style={[styles.tlHighlightText, { color: c.text }]}>
                  {match.smart_dropoff?.landmark ?? dropoff?.label ?? match.destination_label}
                </Text>
                {match.sub_leg_distance_km > 0 && (
                  <Text style={[styles.tlWalk, { color: c.textSecondary }]}>
                    📏 Your ride leg: {match.sub_leg_distance_km} km
                  </Text>
                )}
              </View>
            </View>

            {/* Driver destination */}
            <View style={styles.tlItem}>
              <Text style={styles.tlDot}>🔴</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tlLabelMuted, { color: c.textMuted }]}>Driver final destination</Text>
                <Text style={[styles.tlText, { color: c.textSecondary }]}>{match.destination_label}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Driver Profile Card */}
        <TouchableOpacity
          style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          onPress={() => router.push({ pathname: '/user-profile', params: { id: match.rider_id } } as any)}
          activeOpacity={0.8}
        >
          <View style={styles.driverRow}>
            <View style={[styles.avatar, { backgroundColor: c.accent }]}>
              <Text style={styles.avatarText}>{(match.rider_name ?? 'R')[0].toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.driverName, { color: c.text }]}>{match.rider_name}</Text>
              <Text style={[styles.driverMeta, { color: c.textSecondary }]}>
                ⭐ Trust {match.trust_score}
                {match.rider_avg_rating ? ` · ★ ${Number(match.rider_avg_rating).toFixed(1)}` : ''}
                {match.rider_total_trips ? ` · ${match.rider_total_trips} rides` : ''}
              </Text>
            </View>
            <Text style={{ color: c.accent, fontWeight: '700', fontSize: 13 }}>Profile →</Text>
          </View>

          {match.notes ? (
            <View style={[styles.notesBox, { backgroundColor: c.inputBg }]}>
              <Text style={[styles.notesText, { color: c.textSecondary }]}>“{match.notes}”</Text>
            </View>
          ) : null}
        </TouchableOpacity>

        {/* Vehicle & Preferences */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>Vehicle &amp; Ride Preferences</Text>
          <Text style={[styles.vehicleLine, { color: c.text }]}>
            {isTwoWheeler ? '🏍️' : '🚗'} {match.vehicle_make} {match.vehicle_model}{' '}
            <Text style={{ color: c.textMuted }}>({match.registration_suffix})</Text>
          </Text>

          <View style={styles.prefGrid}>
            {match.max_two_in_back && (
              <View style={[styles.prefPill, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}>
                <Text style={[styles.prefPillText, { color: '#1D4ED8' }]}>🪑 Max 2 in the back</Text>
              </View>
            )}
            {match.is_women_only && (
              <View style={[styles.prefPill, { backgroundColor: '#FDF2F8', borderColor: '#F9A8D4' }]}>
                <Text style={[styles.prefPillText, { color: '#9D174D' }]}>👩 Women-only ride</Text>
              </View>
            )}
            {prefs?.chat && (
              <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                <Text style={[styles.prefPillText, { color: c.textSecondary }]}>{CHAT_LABELS[prefs.chat] ?? prefs.chat}</Text>
              </View>
            )}
            {isTwoWheeler ? (
              <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                <Text style={[styles.prefPillText, { color: c.textSecondary }]}>
                  🪖 {prefs?.spare_helmet ? 'Spare helmet available' : 'Bring your own helmet'}
                </Text>
              </View>
            ) : (
              <>
                {prefs?.luggage && (
                  <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                    <Text style={[styles.prefPillText, { color: c.textSecondary }]}>{LUGGAGE_LABELS[prefs.luggage]}</Text>
                  </View>
                )}
                <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                  <Text style={[styles.prefPillText, { color: c.textSecondary }]}>
                    {prefs?.music !== false ? '🎵 Music on' : '🔇 Quiet music'}
                  </Text>
                </View>
                <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                  <Text style={[styles.prefPillText, { color: c.textSecondary }]}>
                    {prefs?.smoking ? '🚬 Smoking breaks OK' : '🚭 No smoking'}
                  </Text>
                </View>
                <View style={[styles.prefPill, { backgroundColor: c.inputBg, borderColor: c.border }]}>
                  <Text style={[styles.prefPillText, { color: c.textSecondary }]}>
                    {prefs?.pets ? '🐾 Pets welcome' : '🐾 No pets'}
                  </Text>
                </View>
              </>
            )}
          </View>
        </View>

        {/* Seats & Direct Cash Contribution Summary */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <View style={styles.seatsRow}>
            <Text style={[styles.sectionTitle, { color: c.text }]}>Seats to Book</Text>
            <View style={styles.stepper}>
              <TouchableOpacity
                style={[styles.stepBtn, { borderColor: c.border }]}
                onPress={() => setSeats((s) => Math.max(1, s - 1))}
              >
                <Text style={[styles.stepIcon, { color: c.text }]}>−</Text>
              </TouchableOpacity>
              <Text style={[styles.stepValue, { color: c.text }]}>{seats}</Text>
              <TouchableOpacity
                style={[styles.stepBtn, { borderColor: c.border }]}
                onPress={() => setSeats((s) => Math.min(match.seats_available, s + 1))}
              >
                <Text style={[styles.stepIcon, { color: c.text }]}>+</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.cashBox, { backgroundColor: '#F0FDF4', borderColor: '#86EFAC' }]}>
            <View style={styles.cashTop}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#166534' }}>
                Total cost contribution
              </Text>
              <Text style={{ fontSize: 24, fontWeight: '900', color: '#15803D' }}>
                ₹{totalContribution}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: '#166534', lineHeight: 17 }}>
              💵 Pay directly to {match.rider_name} in the vehicle (cash or personal arrangement). RideColab handles ₹0 and charges 0% fee.
            </Text>
          </View>
        </View>
    </RouteMapLayout>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backHeader: { padding: 16 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1,
  },
  backText: { fontSize: 15, fontWeight: '600' },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySub: { fontSize: 14, textAlign: 'center' },

  dateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dateTitle: { fontSize: 20, fontWeight: '800' },
  timeSub: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  instantPill: {
    borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6,
  },
  instantPillText: { fontSize: 12, fontWeight: '800', color: '#15803D' },

  mapCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  mapFrame: { height: 205, width: '100%' },

  card: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },

  timeline: { gap: 10 },
  tlItem: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tlDot: { fontSize: 12 },
  tlLabelMuted: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  tlLabelAccent: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  tlText: { fontSize: 13, fontWeight: '500' },
  tlHighlight: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    padding: 12, borderRadius: 12, borderWidth: 1,
  },
  tlHighlightText: { fontSize: 14, fontWeight: '700', marginTop: 1 },
  tlWalk: { fontSize: 12, marginTop: 3 },
  stopoverNote: { paddingLeft: 24 },

  driverRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 20, fontWeight: '800', color: '#fff' },
  driverName: { fontSize: 16, fontWeight: '700' },
  driverMeta: { fontSize: 12, marginTop: 2 },
  notesBox: { borderRadius: 10, padding: 10 },
  notesText: { fontSize: 13, fontStyle: 'italic' },

  vehicleLine: { fontSize: 14, fontWeight: '600' },
  prefGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  prefPill: {
    borderRadius: 14, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5,
  },
  prefPillText: { fontSize: 12, fontWeight: '600' },

  seatsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepBtn: {
    width: 34, height: 34, borderRadius: 17, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  stepIcon: { fontSize: 18, fontWeight: '700' },
  stepValue: { fontSize: 17, fontWeight: '800', minWidth: 20, textAlign: 'center' },
  cashBox: { borderRadius: 12, borderWidth: 1, padding: 14, gap: 6 },
  cashTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },

  footer: {
    padding: 16, paddingBottom: 28, borderTopWidth: 1,
  },
  bookBtn: {
    borderRadius: 14, paddingVertical: 16, alignItems: 'center', justifyContent: 'center',
  },
  bookBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
