// ─────────────────────────────────────────────────────────────
// live-ride.tsx — Phase 9 & Ride Polishing Live Ride screen
// Connects Socket.io, shows real-time map, SOS, helmet check,
// night rules check-in, deviation/long-stop alerts, share link,
// boarding OTP verification, 1-tap turn-by-turn nav, & post-ride UPI
// Supports both bookingId (passenger) and tripId (rider/passenger)
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
  Modal,
  ActivityIndicator,
  Platform,
  Linking,
  ScrollView,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useAuthStore } from '@/store/authStore';
import { bookingApi, liveApi, tripsApi, LiveLocationPoint, RouteDirections } from '@/services/api';
import type { Booking } from '@/services/api';
import {
  connectSocket,
  disconnectSocket,
  joinTrip,
  leaveTrip,
  startLocationEmit,
  stopLocationEmit,
  onLocationUpdate,
  onDeviationAlert,
  onLongStopAlert,
} from '@/services/socket';
import { useThemeStore } from '@/store/themeStore';

// Lazy import the map only on native (web uses web fallback)
const LiveRideMap =
  Platform.OS !== 'web'
    ? require('@/components/LiveRideMap.native').default
    : require('@/components/LiveRideMap.web').default;

// ─────────────────────────────────────────────────────────────

export default function LiveRideScreen() {
  const params = useLocalSearchParams<{ bookingId?: string; tripId?: string; mode?: string }>();
  const bookingIdParam = params.bookingId;
  const tripIdParam = params.tripId;
  const initialNavMode = params.mode === 'navigate';

  const router = useRouter();
  const { user, accessToken } = useAuthStore();
  const { theme } = useThemeStore();
  const c = theme.colors;

  // ── State ────────────────────────────────────────────────
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [locations, setLocations] = useState<LiveLocationPoint[]>([]);
  const [socketReady, setSocketReady] = useState(false);
  const [deviationM, setDeviationM] = useState<number | null>(null);
  const [longStop, setLongStop] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharingLoading, setSharingLoading] = useState(false);
  const [sosLoading, setSosLoading] = useState(false);

  // ── Modals & Actions ─────────────────────────────────────
  const [helmetModalVisible, setHelmetModalVisible] = useState(false);
  const [helmetChecked, setHelmetChecked] = useState(false);
  const [nightModalVisible, setNightModalVisible] = useState(false);
  const [nightChecked, setNightChecked] = useState(false);
  const [safeArrivalLoading, setSafeArrivalLoading] = useState(false);
  const [safeArrivalDone, setSafeArrivalDone] = useState(false);

  // ── Ride Polishing & In-App Navigation additions ─────────
  const [otpModalVisible, setOtpModalVisible] = useState(false);
  const [boardingOtpInput, setBoardingOtpInput] = useState('');
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [completeLoading, setCompleteLoading] = useState(false);
  const [navigationMode, setNavigationMode] = useState(initialNavMode);
  const [directions, setDirections] = useState<RouteDirections | null>(null);
  const [navLoading, setNavLoading] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [focusCoord, setFocusCoord] = useState<{ lat: number; lng: number; zoom?: number; pitch?: number } | null>(null);

  const isMountedRef = useRef(true);
  const tripIdRef = useRef<string | null>(null);

  // ── Setup live tracking state ─────────────────────────────
  const setupLiveForRide = useCallback(
    (targetTripId: string, b: Booking) => {
      tripIdRef.current = targetTripId;

      liveApi
        .getLocations(targetTripId)
        .then((existingLocs) => {
          if (!isMountedRef.current || !existingLocs) return;
          if (existingLocs.length > 0) {
            setLocations(existingLocs);
          }
        })
        .catch(() => {});

      tripsApi
        .directions(targetTripId)
        .then((dir) => {
          if (!isMountedRef.current || !dir) return;
          setDirections(dir);
        })
        .catch(() => {});

      const isTwoWheeler = b.vehicle_type === 'bike' || b.vehicle_type === 'scooter';
      if (isTwoWheeler && !b.helmet_checked_at && b.status === 'started') {
        setHelmetModalVisible(true);
      }

      const hour = new Date().getHours();
      const isNight = hour >= 21 || hour < 5;
      if (isNight && user?.gender === 'female' && !nightChecked) {
        setNightModalVisible(true);
      }
    },
    [user?.gender, nightChecked],
  );

  // ── Load booking or trip ──────────────────────────────────
  useEffect(() => {
    isMountedRef.current = true;
    let active = true;

    async function loadData() {
      try {
        setLoading(true);

        // Option 1: Direct bookingId provided
        if (bookingIdParam) {
          const b = await bookingApi.getById(bookingIdParam);
          if (!active) return;
          setBooking(b);
          setupLiveForRide(b.trip_id, b);
          return;
        }

        // Option 2: tripId provided
        if (tripIdParam) {
          // If passenger, check if they have a booking on this trip
          try {
            const myBookings = await bookingApi.mine();
            const matched = myBookings.find(
              (b) => b.trip_id === tripIdParam && !['cancelled', 'declined'].includes(b.status),
            );
            if (matched && active) {
              setBooking(matched);
              setupLiveForRide(tripIdParam, matched);
              return;
            }
          } catch {
            // Not a passenger or failed to fetch bookings
          }

          // Otherwise load trip as driver
          const t = await tripsApi.get(tripIdParam);
          if (!active) return;

          const tripAsBooking: Booking = {
            id: `trip-${t.id}`,
            trip_id: t.id,
            passenger_id: '',
            rider_id: t.rider_id,
            status: t.status === 'open' || t.status === 'in_progress' ? 'accepted' : (t.status as any),
            seats_booked: t.seats_total - (t.seats_available ?? 0),
            pickup_label: t.origin_label,
            pickup_lat: Number(t.origin_lat),
            pickup_lng: Number(t.origin_lng),
            dropoff_label: t.dest_label,
            dropoff_lat: Number(t.dest_lat),
            dropoff_lng: Number(t.dest_lng),
            origin_label: t.origin_label,
            dest_label: t.dest_label,
            origin_lat: Number(t.origin_lat),
            origin_lng: Number(t.origin_lng),
            dest_lat: Number(t.dest_lat),
            dest_lng: Number(t.dest_lng),
            route_geojson: (t as any).route_geojson ?? null,
            depart_at: t.depart_at,
            rider_name: (t as any).rider_name || user?.name || 'Rider',
            rider_trust: 50,
            vehicle_type: t.vehicle_type,
            vehicle_make: (t as any).vehicle_name || 'Vehicle',
            vehicle_model: '',
            plate_number: '',
            fare_share: t.fare_per_seat ?? t.fare_set,
            ride_code: null,
            created_at: t.created_at,
            started_at: null,
            completed_at: null,
            cancelled_at: null,
            cancel_reason: null,
            stopovers: t.stopovers,
            allow_enroute_pickup: t.allow_enroute_pickup,
          };

          setBooking(tripAsBooking);
          setupLiveForRide(t.id, tripAsBooking);
          return;
        }

        // Neither provided
        if (active) {
          Alert.alert('Error', 'No ride or trip ID was provided.');
        }
      } catch (err) {
        console.warn('Failed to load ride data:', err);
        if (active) {
          Alert.alert('Error', 'Could not load ride details. Please try again.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadData();

    return () => {
      active = false;
      isMountedRef.current = false;
    };
  }, [bookingIdParam, tripIdParam, setupLiveForRide]);

  // ── Periodic status poll (every 15s) ──────────────────────
  useEffect(() => {
    const isTripOnly = booking?.id?.startsWith('trip-');
    if (booking?.status === 'completed') return;

    const pollInterval = setInterval(() => {
      if (!isMountedRef.current) return;

      if (!isTripOnly && booking?.id) {
        bookingApi
          .getById(booking.id)
          .then((b) => {
            if (isMountedRef.current) setBooking(b);
          })
          .catch(() => {});
      } else if (tripIdRef.current) {
        tripsApi
          .get(tripIdRef.current)
          .then((t) => {
            if (isMountedRef.current && booking) {
              setBooking((prev) => (prev ? { ...prev, status: t.status as any } : null));
            }
          })
          .catch(() => {});
      }
    }, 15000);

    return () => clearInterval(pollInterval);
  }, [booking?.id, booking?.status]);

  // ── Resolve user's location for emitting ─────────────────
  const getMyLocation = useCallback(async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return null;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        bearing: pos.coords.heading ?? undefined,
        speed: pos.coords.speed != null ? pos.coords.speed * 3.6 : undefined, // m/s → km/h
      };
    } catch {
      return null;
    }
  }, []);

  // ── Connect socket + join trip room ──────────────────────
  useEffect(() => {
    if (!booking || !accessToken || !user) return;
    const tripId = booking.trip_id;
    const isRider = booking.rider_id === user.id;

    // Connect
    const sock = connectSocket(accessToken);

    const onConnect = async () => {
      try {
        await joinTrip(tripId, accessToken);
        if (!isMountedRef.current) return;
        setSocketReady(true);

        // Rider emits location every 5s and updates local state immediately
        if (isRider) {
          startLocationEmit(tripId, async () => {
            const loc = await getMyLocation();
            if (loc && isMountedRef.current) {
              setLocations((prev) => {
                const filtered = prev.filter((l) => l.userId !== user.id);
                return [
                  ...filtered,
                  {
                    userId: user.id,
                    lat: loc.lat,
                    lng: loc.lng,
                    bearing: loc.bearing,
                    speed: loc.speed,
                    ts: Date.now(),
                  },
                ];
              });
            }
            return loc;
          });
        } else {
          // Passenger: get own position once for map context
          getMyLocation().then((loc) => {
            if (loc && isMountedRef.current) {
              setLocations((prev) => {
                const filtered = prev.filter((l) => l.userId !== user.id);
                return [
                  ...filtered,
                  {
                    userId: user.id,
                    lat: loc.lat,
                    lng: loc.lng,
                    bearing: loc.bearing,
                    speed: loc.speed,
                    ts: Date.now(),
                  },
                ];
              });
            }
          });
        }
      } catch (err) {
        console.warn('[LiveRide] join_trip failed:', err);
      }
    };

    if (sock.connected) {
      void onConnect();
    } else {
      sock.once('connect', () => void onConnect());
    }

    // ── Listen for remote location updates ─────────────────
    const offLoc = onLocationUpdate((loc) => {
      if (!isMountedRef.current) return;
      setLocations((prev) => {
        const filtered = prev.filter((l) => l.userId !== loc.userId);
        return [...filtered, loc];
      });
    });

    const offDev = onDeviationAlert((alert) => {
      if (!isMountedRef.current) return;
      setDeviationM(alert.deviationM);
      setTimeout(() => {
        if (isMountedRef.current) setDeviationM(null);
      }, 30_000);
    });

    const offStop = onLongStopAlert(() => {
      if (!isMountedRef.current) return;
      setLongStop(true);
      setTimeout(() => {
        if (isMountedRef.current) setLongStop(false);
      }, 60_000);
    });

    return () => {
      stopLocationEmit();
      leaveTrip(tripId);
      offLoc();
      offDev();
      offStop();
      disconnectSocket();
    };
  }, [booking, accessToken, user, getMyLocation]);

  // ── SOS handler ───────────────────────────────────────────
  const handleSos = useCallback(async () => {
    if (!booking || !user) return;
    Alert.alert(
      '🚨 SOS Alert',
      'This will notify your emergency contacts and the RideColab admin. Confirm?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send SOS',
          style: 'destructive',
          onPress: async () => {
            setSosLoading(true);
            try {
              const loc = await getMyLocation();
              const result = await liveApi.triggerSos(
                booking.trip_id,
                loc?.lat,
                loc?.lng,
              );

              for (const contact of result.emergency_contacts) {
                const smsUrl = `sms:${contact.phone}?body=SOS! I need help. I am on a RideColab trip. Please call me immediately.`;
                const canOpen = await Linking.canOpenURL(smsUrl);
                if (canOpen) {
                  await Linking.openURL(smsUrl);
                  break;
                }
              }

              Alert.alert(
                'SOS Sent',
                'Emergency contacts have been notified. Stay calm — help is on the way.',
              );
            } catch {
              Alert.alert('Error', 'SOS could not be sent. Please call emergency services directly.');
            } finally {
              setSosLoading(false);
            }
          },
        },
      ],
    );
  }, [booking, user, getMyLocation]);

  // ── Share link handler ────────────────────────────────────
  const handleShare = useCallback(async () => {
    if (!booking) return;
    setSharingLoading(true);
    try {
      const result = await liveApi.shareLink(booking.trip_id);
      setShareUrl(result.share_url);
      Alert.alert('Share Link', result.share_url, [
        {
          text: 'Copy & Share',
          onPress: () => {
            Linking.openURL(result.share_url).catch(() => {});
          },
        },
        { text: 'OK' },
      ]);
    } catch {
      Alert.alert('Error', 'Could not generate share link.');
    } finally {
      setSharingLoading(false);
    }
  }, [booking]);

  // ── Helmet check ──────────────────────────────────────────
  const handleHelmetCheck = useCallback(async () => {
    const targetBookingId = booking?.id?.startsWith('trip-') ? null : booking?.id;
    if (!targetBookingId) {
      setHelmetChecked(true);
      setHelmetModalVisible(false);
      return;
    }
    try {
      await liveApi.helmetCheck(targetBookingId);
      setHelmetChecked(true);
      setHelmetModalVisible(false);
    } catch {
      Alert.alert('Error', 'Could not log helmet check. Please try again.');
    }
  }, [booking]);

  // ── Safe arrival ──────────────────────────────────────────
  const handleSafeArrival = useCallback(async () => {
    const targetBookingId = booking?.id?.startsWith('trip-') ? null : booking?.id;
    if (!targetBookingId) {
      setSafeArrivalDone(true);
      return;
    }
    setSafeArrivalLoading(true);
    try {
      await liveApi.safeArrival(targetBookingId);
      setSafeArrivalDone(true);
      Alert.alert('✅ Safe Arrival', 'Your safe arrival has been logged. Thank you for riding with RideColab!');
    } catch {
      Alert.alert('Error', 'Could not log safe arrival.');
    } finally {
      setSafeArrivalLoading(false);
    }
  }, [booking]);

  // ── In-App Turn-by-Turn Route & Navigation (stays inside RideColab) ──
  const handleNavigate = useCallback(async () => {
    if (!booking) return;

    if (navigationMode) {
      setNavigationMode(false);
      setFocusCoord(null);
      return;
    }

    setFocusCoord(null);
    setNavigationMode(true);

    if (!directions && booking.trip_id) {
      setNavLoading(true);
      try {
        const dir = await tripsApi.directions(booking.trip_id);
        if (isMountedRef.current) {
          setDirections(dir);
          setStepIdx(0);
        }
      } catch {
        // Fallback: map still highlights origin -> stopovers -> dest waypoints
      } finally {
        if (isMountedRef.current) setNavLoading(false);
      }
    }
  }, [booking, navigationMode, directions]);

  const [togglingLiveMode, setTogglingLiveMode] = useState(false);

  // ── Toggle En-Route Live Pickups while driving ─────────────
  const handleToggleEnRoute = useCallback(async () => {
    if (!booking?.trip_id) return;
    const nextVal = !booking.allow_enroute_pickup;
    setTogglingLiveMode(true);
    try {
      await tripsApi.update(booking.trip_id, { allow_enroute_pickup: nextVal });
      setBooking((prev) => (prev ? { ...prev, allow_enroute_pickup: nextVal } : null));
    } catch (err) {
      Alert.alert('Error', (err as Error).message ?? 'Could not update pickup mode');
    } finally {
      setTogglingLiveMode(false);
    }
  }, [booking]);

  // ── Verify Boarding OTP (Rider) ───────────────────────────
  const handleVerifyOtp = useCallback(async () => {
    const targetBookingId = booking?.id?.startsWith('trip-') ? null : booking?.id;
    if (!targetBookingId) {
      Alert.alert('No Passenger', 'There is no passenger booking attached to this trip yet.');
      return;
    }
    if (boardingOtpInput.trim().length !== 4) {
      Alert.alert('Invalid OTP', 'Please enter the 4-digit code provided by your passenger.');
      return;
    }
    setOtpVerifying(true);
    try {
      await bookingApi.verifyBoardingOtp(targetBookingId, boardingOtpInput.trim());
      Alert.alert('Success ✅', 'Passenger boarding confirmed!');
      setOtpModalVisible(false);
      setBoardingOtpInput('');
      const updated = await bookingApi.getById(targetBookingId);
      setBooking(updated);
    } catch (err) {
      Alert.alert('Verification Failed', (err as Error).message ?? 'Invalid OTP code.');
    } finally {
      setOtpVerifying(false);
    }
  }, [booking, boardingOtpInput]);

  // ── Complete Ride (Rider) ─────────────────────────────────
  const handleCompleteRide = useCallback(() => {
    if (!booking) return;
    const targetBookingId = booking.id.startsWith('trip-') ? null : booking.id;
    Alert.alert(
      '🏁 Finish Ride?',
      'This will mark the ride as completed and display the final contribution summary.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Finish Ride',
          onPress: async () => {
            setCompleteLoading(true);
            try {
              if (targetBookingId) {
                const updated = await bookingApi.complete(targetBookingId);
                setBooking(updated);
              } else {
                await tripsApi.complete(booking.trip_id);
                setBooking((prev) => (prev ? { ...prev, status: 'completed' } : null));
              }
              Alert.alert('🎉 Ride Completed', 'Trip completed! Thank you for sharing your ride.');
            } catch (err) {
              Alert.alert('Error', (err as Error).message ?? 'Could not complete ride.');
            } finally {
              setCompleteLoading(false);
            }
          },
        },
      ],
    );
  }, [booking]);

  // ── Acknowledge Direct Cash Settlement ────────────────────
  const handleAcknowledgeCash = useCallback(async () => {
    if (!booking || booking.id.startsWith('trip-')) return;
    try {
      const res = await bookingApi.acknowledgeCash(booking.id);
      setBooking((prev) => (prev ? { ...prev, cash_acknowledged_at: res.acknowledged_at } : null));
    } catch (err) {
      Alert.alert('Error', (err as Error).message ?? 'Could not record settlement.');
    }
  }, [booking]);

  // ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: c.background }]}>
        <ActivityIndicator size="large" color={c.accent} />
        <Text style={[styles.loadingText, { color: c.textSecondary }]}>Loading live ride…</Text>
      </View>
    );
  }

  if (!booking) {
    return (
      <View style={[styles.centered, { backgroundColor: c.background, padding: 24 }]}>
        <Text style={{ fontSize: 44, marginBottom: 8 }}>🔍</Text>
        <Text style={[styles.completedTitle, { color: c.text }]}>Ride Not Found</Text>
        <Text style={[styles.completedSub, { color: c.textSecondary, textAlign: 'center' }]}>
          Could not find active ride details. Please return to your activity list.
        </Text>
        <TouchableOpacity
          style={[styles.compActionBtn, { backgroundColor: c.accent, marginTop: 12, paddingHorizontal: 24 }]}
          onPress={() => router.back()}
        >
          <Text style={styles.compActionBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isRider = booking.rider_id === user?.id;
  const isCompleted = booking.status === 'completed';

  // Overall trip origin and destination
  const tripOrigin =
    booking.origin_lat != null && booking.origin_lng != null
      ? {
          lat: Number(booking.origin_lat),
          lng: Number(booking.origin_lng),
          label: booking.origin_label,
        }
      : null;

  const tripDestination =
    booking.dest_lat != null && booking.dest_lng != null
      ? {
          lat: Number(booking.dest_lat),
          lng: Number(booking.dest_lng),
          label: booking.dest_label,
        }
      : null;

  // Passenger specific pickup and dropoff points
  const passengerPickup =
    booking.pickup_lat != null && booking.pickup_lng != null
      ? {
          lat: Number(booking.pickup_lat),
          lng: Number(booking.pickup_lng),
          label: booking.pickup_label ?? booking.origin_label,
        }
      : null;

  const passengerDropoff =
    booking.dropoff_lat != null && booking.dropoff_lng != null
      ? {
          lat: Number(booking.dropoff_lat),
          lng: Number(booking.dropoff_lng),
          label: booking.dropoff_label ?? booking.dest_label,
        }
      : null;

  const primaryOrigin = isRider
    ? tripOrigin ?? passengerPickup
    : passengerPickup ?? tripOrigin;

  const primaryDestination = isRider
    ? tripDestination ?? passengerDropoff
    : passengerDropoff ?? tripDestination;

  const displayFrom = !isRider
    ? passengerPickup?.label ?? booking.origin_label
    : booking.origin_label;
  const displayTo = !isRider
    ? passengerDropoff?.label ?? booking.dest_label
    : booking.dest_label;

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      {/* ── Header ── */}
      <View style={[styles.header, { backgroundColor: c.primary }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>←</Text>
        </TouchableOpacity>
        <View style={styles.headerInfo}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {displayFrom} → {displayTo}
          </Text>
          <Text style={styles.headerSub}>
            {socketReady ? '🟢 Live' : '⏳ Connecting…'}
            {isRider && booking.passenger_name ? ` • Passenger: ${booking.passenger_name}` : ''}
            {!isRider && booking.rider_name ? ` • Rider: ${booking.rider_name}` : ''}
          </Text>
        </View>
        <TouchableOpacity
          style={[
            styles.navHeaderBtn,
            { backgroundColor: navigationMode ? '#EF4444' : c.accent },
          ]}
          onPress={handleNavigate}
        >
          <Text style={styles.navHeaderBtnText}>
            {navigationMode ? '✕ Exit Nav' : '🧭 Route Nav'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* ── Driver Live En-Route Pickup Mode Toggle Banner ── */}
      {isRider && !isCompleted && (
        <TouchableOpacity
          style={[
            styles.enrouteBanner,
            {
              backgroundColor: booking.allow_enroute_pickup ? '#DCFCE7' : '#F3F4F6',
              borderBottomColor: booking.allow_enroute_pickup ? '#86EFAC' : '#E5E7EB',
            },
          ]}
          onPress={handleToggleEnRoute}
          disabled={togglingLiveMode}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.enrouteBannerText,
              { color: booking.allow_enroute_pickup ? '#166534' : '#374151' },
            ]}
          >
            {togglingLiveMode
              ? '⏳ Updating pickup visibility…'
              : booking.allow_enroute_pickup
                ? '🟢 Live En-Route Pickups ON (commuters at stops ahead can book) · Tap to pause'
                : '🔒 Pre-book Only (hidden from public search) · Tap to allow en-route pickups'}
          </Text>
        </TouchableOpacity>
      )}

      {/* ── In-App Turn-by-Turn Navigation HUD (when Nav active) ── */}
      {navigationMode && (
        <View style={[styles.navHud, { backgroundColor: '#0F1B33' }]}>
          {navLoading ? (
            <View style={styles.navHudRow}>
              <ActivityIndicator size="small" color="#34D399" />
              <Text style={styles.navHudTitle}>Calculating turn-by-turn route across stops…</Text>
            </View>
          ) : directions && directions.steps.length > 0 ? (
            (() => {
              const safeIdx = Math.min(stepIdx, directions.steps.length - 1);
              const curStep = directions.steps[safeIdx]!;
              const distLabel =
                curStep.distance_m >= 1000
                  ? `${(curStep.distance_m / 1000).toFixed(1)} km`
                  : `${curStep.distance_m} m`;
              const totalKm = (directions.distance_m / 1000).toFixed(1);
              const totalMins = Math.max(1, Math.round(directions.duration_s / 60));

              return (
                <View style={{ gap: 6 }}>
                  <View style={styles.navHudRow}>
                    <View style={styles.navTurnBadge}>
                      <Text style={{ fontSize: 18 }}>🧭</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.navHudDist}>
                        {distLabel} · Step {safeIdx + 1}/{directions.steps.length}
                      </Text>
                      <Text style={styles.navHudTitle} numberOfLines={2}>
                        {curStep.instruction}
                      </Text>
                    </View>
                    <View style={styles.navStepControls}>
                      <TouchableOpacity
                        style={[styles.navStepBtn, { opacity: safeIdx > 0 ? 1 : 0.35 }]}
                        disabled={safeIdx <= 0}
                        onPress={() => {
                          const next = Math.max(0, safeIdx - 1);
                          setStepIdx(next);
                          const st = directions.steps[next];
                          if (st) setFocusCoord({ lat: st.lat, lng: st.lng, zoom: 16.5, pitch: 45 });
                        }}
                      >
                        <Text style={styles.navStepBtnText}>‹</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.navStepBtn, { opacity: safeIdx < directions.steps.length - 1 ? 1 : 0.35 }]}
                        disabled={safeIdx >= directions.steps.length - 1}
                        onPress={() => {
                          const next = Math.min(directions.steps.length - 1, safeIdx + 1);
                          setStepIdx(next);
                          const st = directions.steps[next];
                          if (st) setFocusCoord({ lat: st.lat, lng: st.lng, zoom: 16.5, pitch: 45 });
                        }}
                      >
                        <Text style={styles.navStepBtnText}>›</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <Text style={styles.navTotalMeta}>
                    Total trip: {totalKm} km · ~{totalMins} mins · {(booking.stopovers?.length ?? 0)} stopover(s)
                  </Text>
                </View>
              );
            })()
          ) : (
            <View style={styles.navHudRow}>
              <Text style={styles.navHudTitle}>
                🧭 In-App Route View · {booking.origin_label} → {booking.dest_label}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* ── Alert banners ── */}
      {deviationM !== null ? (
        <View style={[styles.alertBanner, { backgroundColor: '#F59E0B' }]}>
          <Text style={styles.alertText}>
            ⚠️ Route deviation detected ({Math.round(deviationM)}m off route)
          </Text>
        </View>
      ) : null}
      {longStop ? (
        <View style={[styles.alertBanner, { backgroundColor: '#EF4444' }]}>
          <Text style={styles.alertText}>🛑 Vehicle appears to have stopped for 5+ minutes</Text>
        </View>
      ) : null}

      {/* ── Map ── */}
      <View style={styles.mapContainer}>
        <LiveRideMap
          locations={locations}
          myUserId={user?.id ?? ''}
          riderId={booking.rider_id}
          isRider={isRider}
          routeGeoJson={
            directions?.geojson
              ? JSON.stringify(directions.geojson)
              : booking.route_geojson
          }
          origin={primaryOrigin}
          destination={primaryDestination}
          pickup={passengerPickup}
          dropoff={passengerDropoff}
          stopovers={booking.stopovers ?? null}
          navigationMode={navigationMode}
          focusCoord={focusCoord}
          bottomPadding={0}
        />
        {locations.length === 0 && !navigationMode ? (
          <View style={styles.noLocationOverlay}>
            <Text style={styles.noLocationText}>📍 Waiting for live location…</Text>
          </View>
        ) : null}
      </View>

      {/* ── Interactive Route Waypoints Bar (Start → Stopovers → End) ── */}
      <View style={[styles.waypointsBar, { backgroundColor: c.surface, borderTopColor: c.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.waypointsScroll}>
          {tripOrigin && (
            <TouchableOpacity
              style={[styles.waypointChip, { backgroundColor: '#DCFCE7', borderColor: '#22C55E' }]}
              onPress={() => setFocusCoord({ lat: tripOrigin.lat, lng: tripOrigin.lng, zoom: 15, pitch: navigationMode ? 40 : 0 })}
            >
              <Text style={[styles.waypointChipText, { color: '#166534' }]} numberOfLines={1}>
                A · {tripOrigin.label?.split(',')[0]}
              </Text>
            </TouchableOpacity>
          )}
          {(booking.stopovers ?? [])
            .slice()
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((st, idx) => (
              <TouchableOpacity
                key={`wp-${st.order}-${idx}`}
                style={[styles.waypointChip, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}
                onPress={() => setFocusCoord({ lat: Number(st.lat), lng: Number(st.lng), zoom: 15.5, pitch: navigationMode ? 40 : 0 })}
              >
                <Text style={[styles.waypointChipText, { color: '#92400E' }]} numberOfLines={1}>
                  {idx + 1} · {st.label.split(',')[0]}
                </Text>
              </TouchableOpacity>
            ))}
          {tripDestination && (
            <TouchableOpacity
              style={[styles.waypointChip, { backgroundColor: '#FEE2E2', borderColor: '#EF4444' }]}
              onPress={() => setFocusCoord({ lat: tripDestination.lat, lng: tripDestination.lng, zoom: 15, pitch: navigationMode ? 40 : 0 })}
            >
              <Text style={[styles.waypointChipText, { color: '#991B1B' }]} numberOfLines={1}>
                B · {tripDestination.label?.split(',')[0]}
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </View>

      {/* ── Passenger Boarding Pass Card ── */}
      {!isRider && !isCompleted && (
        <View style={[styles.boardingCard, { backgroundColor: c.surface, borderColor: c.border }]}>
          {!booking.boarded_at ? (
            <View>
              <View style={styles.boardingHeaderRow}>
                <View>
                  <Text style={[styles.boardingCardSub, { color: c.textSecondary }]}>YOUR BOARDING PASS</Text>
                  <Text style={[styles.boardingCardTitle, { color: c.text }]}>Share OTP with Driver</Text>
                </View>
                <View style={[styles.otpBadge, { backgroundColor: c.accent + '20', borderColor: c.accent }]}>
                  <Text style={[styles.otpBadgeText, { color: c.accent }]}>
                    {booking.boarding_otp ?? '----'}
                  </Text>
                </View>
              </View>
              {booking.pickup_landmark ? (
                <Text style={[styles.pickupNote, { color: c.textSecondary }]}>
                  📍 Meeting point:{' '}
                  <Text style={{ fontWeight: '700', color: c.text }}>{booking.pickup_landmark}</Text>
                  {booking.walking_distance_m != null ? ` (${booking.walking_distance_m}m walk)` : ''}
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={styles.boardedRow}>
              <Text style={styles.boardedText}>✅ Boarded successfully</Text>
              {booking.fare_share != null && (
                <Text style={[styles.fareNote, { color: c.textSecondary }]}>
                  Fare: ₹{Number(booking.fare_share).toFixed(0)}
                </Text>
              )}
            </View>
          )}
        </View>
      )}

      {/* ── Post-Trip Completion Panel (if completed) ── */}
      {isCompleted && (
        <View style={[styles.completedCard, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={styles.completedEmoji}>🏁</Text>
          <Text style={[styles.completedTitle, { color: c.text }]}>Ride Completed!</Text>
          <Text style={[styles.completedSub, { color: c.textSecondary }]}>
            {!isRider
              ? `You've arrived! Contribution: ₹${Number(booking.fare_share ?? 0).toFixed(0)} — pay directly to ${booking.rider_name ?? 'your driver'} in cash/person.`
              : !booking.id.startsWith('trip-') && booking.fare_share != null
              ? `Passenger contribution: ₹${Number(booking.fare_share).toFixed(0)} (collect directly in vehicle).`
              : 'Thank you for sharing your ride and keeping Pune moving!'}
          </Text>

          <View style={styles.completedActions}>
            {!booking.id.startsWith('trip-') && booking.fare_share != null && !booking.cash_acknowledged_at && (
              <TouchableOpacity
                style={[styles.compActionBtn, { backgroundColor: '#10B981' }]}
                onPress={handleAcknowledgeCash}
              >
                <Text style={styles.compActionBtnText}>
                  💵 Mark ₹{Number(booking.fare_share).toFixed(0)} Settled
                </Text>
              </TouchableOpacity>
            )}

            {booking.cash_acknowledged_at && (
              <View style={{ backgroundColor: '#DCFCE7', padding: 10, borderRadius: 10 }}>
                <Text style={{ color: '#166534', fontWeight: '700', textAlign: 'center', fontSize: 13 }}>
                  ✅ Direct contribution settled
                </Text>
              </View>
            )}

            {!booking.id.startsWith('trip-') && (
              <TouchableOpacity
                style={[styles.compActionBtn, { backgroundColor: c.accent }]}
                onPress={() =>
                  router.replace({
                    pathname: '/rate-ride',
                    params: {
                      bookingId: booking.id,
                      revieweeName: isRider ? booking.passenger_name ?? 'Passenger' : booking.rider_name ?? 'Rider',
                      revieweeRole: isRider ? 'passenger' : 'rider',
                    },
                  })
                }
              >
                <Text style={styles.compActionBtnText}>
                  ⭐ Rate {isRider ? 'Passenger' : 'Driver'}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.compActionBtnSecondary]}
              onPress={() => router.replace('/(tabs)/activity')}
            >
              <Text style={[styles.compActionBtnSecondaryText, { color: c.textSecondary }]}>
                Done • Back to Activity
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ── Bottom Action Bar (during active ride) ── */}
      {!isCompleted && (
        <View style={[styles.actions, { backgroundColor: c.surface, borderTopColor: c.border }]}>
          {/* SOS — always visible during active ride */}
          <TouchableOpacity
            style={styles.sosBtn}
            onPress={handleSos}
            disabled={sosLoading}
          >
            {sosLoading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.sosBtnText}>🚨 SOS</Text>
            )}
          </TouchableOpacity>

          {/* Rider: Boarding OTP check if booking exists and not yet boarded */}
          {isRider && !booking.id.startsWith('trip-') && !booking.boarded_at && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: c.accent }]}
              onPress={() => setOtpModalVisible(true)}
            >
              <Text style={styles.actionBtnText}>🔑 Verify OTP</Text>
            </TouchableOpacity>
          )}

          {/* Route / Turn-by-Turn Navigation (in-app) */}
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: navigationMode ? '#0F1B33' : c.primary }]}
            onPress={handleNavigate}
          >
            <Text style={styles.actionBtnText}>
              {navigationMode ? '⛶ Overview' : '🧭 Navigate'}
            </Text>
          </TouchableOpacity>

          {/* Rider: Complete ride */}
          {isRider && (booking.status === 'started' || booking.id.startsWith('trip-')) && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
              onPress={handleCompleteRide}
              disabled={completeLoading}
            >
              {completeLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.actionBtnText}>🏁 Finish</Text>
              )}
            </TouchableOpacity>
          )}

          {/* Rider: Share link */}
          {isRider && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#6B7280' }]}
              onPress={handleShare}
              disabled={sharingLoading}
            >
              {sharingLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.actionBtnText}>🔗 Share</Text>
              )}
            </TouchableOpacity>
          )}

          {/* Passenger: Safe arrival */}
          {!isRider && booking.status === 'started' && !safeArrivalDone && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: c.primary }]}
              onPress={handleSafeArrival}
              disabled={safeArrivalLoading}
            >
              {safeArrivalLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.actionBtnText}>✅ Safe Arrival</Text>
              )}
            </TouchableOpacity>
          )}

          {safeArrivalDone && (
            <View style={[styles.actionBtn, { backgroundColor: '#10b981' }]}>
              <Text style={styles.actionBtnText}>✅ Logged</Text>
            </View>
          )}
        </View>
      )}

      {/* ── Driver OTP Verification Modal ── */}
      <Modal visible={otpModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>🔑 Verify Passenger Boarding</Text>
            <Text style={[styles.modalBody, { color: c.textSecondary }]}>
              Ask {booking.passenger_name ?? 'the passenger'} for their 4-digit boarding OTP to confirm pickup.
            </Text>
            <TextInput
              style={[
                styles.otpInput,
                {
                  color: c.text,
                  borderColor: c.border,
                  backgroundColor: c.background,
                },
              ]}
              placeholder="4-digit OTP"
              placeholderTextColor={c.textSecondary}
              keyboardType="number-pad"
              maxLength={4}
              value={boardingOtpInput}
              onChangeText={setBoardingOtpInput}
              autoFocus
            />
            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: c.accent }]}
              onPress={handleVerifyOtp}
              disabled={otpVerifying || boardingOtpInput.length !== 4}
            >
              {otpVerifying ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.modalBtnText}>Confirm Boarding</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalBtnSecondary}
              onPress={() => setOtpModalVisible(false)}
            >
              <Text style={[styles.modalBtnSecondaryText, { color: c.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Helmet Check Modal ── */}
      <Modal visible={helmetModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>🪖 Helmet Check</Text>
            <Text style={[styles.modalBody, { color: c.textSecondary }]}>
              Safety first! Please confirm that all riders are wearing helmets before starting
              the ride. This is mandatory for two-wheeler trips.
            </Text>
            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: c.accent }]}
              onPress={handleHelmetCheck}
            >
              <Text style={styles.modalBtnText}>✅ Confirmed — Helmets On</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalBtnSecondary}
              onPress={() => setHelmetModalVisible(false)}
            >
              <Text style={[styles.modalBtnSecondaryText, { color: c.textSecondary }]}>
                Remind me later
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Night Rules Modal (non-dismissible for female passengers) ── */}
      <Modal
        visible={nightModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {/* non-dismissible */}}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>🌙 Night Safety Check</Text>
            <Text style={[styles.modalBody, { color: c.textSecondary }]}>
              This is a night trip (21:00–05:00). We recommend travelling only with verified
              riders. Your emergency contacts will receive a check-in notification if you
              don't confirm arrival within 10 minutes of your ETA.{'\n\n'}
              Consider using women-only trips for added safety.
            </Text>
            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: c.primary }]}
              onPress={() => {
                setNightChecked(true);
                setNightModalVisible(false);
              }}
            >
              <Text style={styles.modalBtnText}>I Understand — Proceed Safely</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { fontSize: 14 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 48,
    paddingBottom: 12,
    paddingHorizontal: 16,
    gap: 12,
  },
  backBtn: { padding: 4 },
  backText: { color: '#fff', fontSize: 22 },
  headerInfo: { flex: 1 },
  headerTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  headerSub: { color: '#9ca3af', fontSize: 12, marginTop: 2 },
  navHeaderBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  navHeaderBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },

  alertBanner: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  alertText: { color: '#fff', fontSize: 13, fontWeight: '600', textAlign: 'center' },

  enrouteBanner: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  enrouteBannerText: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },

  navHud: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  navHudRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navTurnBadge: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: '#0E9384', alignItems: 'center', justifyContent: 'center',
  },
  navHudDist: { color: '#34D399', fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  navHudTitle: { color: '#ffffff', fontSize: 14, fontWeight: '700', marginTop: 1 },
  navTotalMeta: { color: '#9CA3AF', fontSize: 11, fontWeight: '600' },
  navStepControls: { flexDirection: 'row', gap: 6 },
  navStepBtn: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center', justifyContent: 'center',
  },
  navStepBtnText: { color: '#ffffff', fontSize: 18, fontWeight: '800' },

  waypointsBar: { borderTopWidth: 1, paddingVertical: 8 },
  waypointsScroll: { paddingHorizontal: 12, gap: 8, alignItems: 'center' },
  waypointChip: {
    borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5,
    maxWidth: 150,
  },
  waypointChipText: { fontSize: 11, fontWeight: '700' },

  mapContainer: { flex: 1, position: 'relative' },
  noLocationOverlay: {
    position: 'absolute',
    bottom: 16,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  noLocationText: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    color: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    fontSize: 13,
    overflow: 'hidden',
  },

  // ── Boarding Card ──
  boardingCard: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  boardingHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  boardingCardSub: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  boardingCardTitle: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  otpBadge: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  otpBadgeText: { fontSize: 20, fontWeight: '900', letterSpacing: 4 },
  pickupNote: { fontSize: 12, marginTop: 8 },
  boardedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  boardedText: { color: '#10B981', fontWeight: '700', fontSize: 14 },
  fareNote: { fontSize: 13, fontWeight: '600' },

  // ── Completed Card ──
  completedCard: {
    padding: 24,
    marginHorizontal: 16,
    marginBottom: 24,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
  },
  completedEmoji: { fontSize: 44, marginBottom: 8 },
  completedTitle: { fontSize: 20, fontWeight: '800', marginBottom: 6 },
  completedSub: { fontSize: 14, textAlign: 'center', lineHeight: 20, marginBottom: 18 },
  completedActions: { width: '100%', gap: 10 },
  compActionBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compActionBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  compActionBtnSecondary: { paddingVertical: 10, alignItems: 'center' },
  compActionBtnSecondaryText: { fontSize: 14, fontWeight: '600' },

  // ── Actions ──
  actions: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
    borderTopWidth: 1,
    paddingBottom: 28,
  },
  sosBtn: {
    flex: 0.9,
    backgroundColor: '#EF4444',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosBtnText: { color: '#fff', fontWeight: '800', fontSize: 15, letterSpacing: 0.5 },
  actionBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },

  // ── Modals ──
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    gap: 16,
  },
  modalTitle: { fontSize: 20, fontWeight: '800' },
  modalBody: { fontSize: 14, lineHeight: 22 },
  otpInput: {
    borderWidth: 1.5,
    borderRadius: 12,
    fontSize: 26,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: 8,
    paddingVertical: 12,
  },
  modalBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  modalBtnSecondary: { paddingVertical: 12, alignItems: 'center' },
  modalBtnSecondaryText: { fontSize: 14 },
});
