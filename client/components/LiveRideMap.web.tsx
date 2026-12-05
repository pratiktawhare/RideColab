// LiveRideMap.web.tsx — Web fallback (MapLibre native doesn't run in web canvas)
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export interface RoutePoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface MapStopover {
  order?: number;
  label?: string;
  lat: number;
  lng: number;
}

interface Props {
  locations: { userId: string; lat: number; lng: number }[];
  myUserId: string;
  riderId?: string;
  isRider?: boolean;
  routeGeoJson?: string | null;
  origin?: RoutePoint | null;
  destination?: RoutePoint | null;
  pickup?: RoutePoint | null;
  dropoff?: RoutePoint | null;
  stopovers?: MapStopover[] | null;
  navigationMode?: boolean;
  focusCoord?: { lat: number; lng: number; zoom?: number; pitch?: number } | null;
  showUserLocation?: boolean;
  fitRouteSignal?: number;
  myLocationSignal?: number;
  androidView?: 'surface' | 'texture';
  compact?: boolean;
  bottomPadding?: number;
}

export default function LiveRideMap({
  locations,
  riderId,
  origin,
  destination,
  pickup,
  dropoff,
  stopovers,
  navigationMode = false,
  bottomPadding = 0,
}: Props) {
  const hasLocation = locations.length > 0;
  const orderedStops = [...(stopovers ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const showDistinctPickup =
    pickup &&
    origin &&
    (Math.abs(pickup.lat - origin.lat) > 0.001 || Math.abs(pickup.lng - origin.lng) > 0.001);
  const showDistinctDropoff =
    dropoff &&
    destination &&
    (Math.abs(dropoff.lat - destination.lat) > 0.001 || Math.abs(dropoff.lng - destination.lng) > 0.001);

  return (
    <View style={[styles.container, { paddingBottom: bottomPadding }]}>
      <View style={styles.card}>
        <Text style={styles.icon}>🗺️</Text>
        <Text style={styles.title}>
          {navigationMode ? 'In-App Navigation Preview' : 'Live Ride Route'}
        </Text>

        {origin || destination ? (
          <View style={styles.routeBox}>
            {origin ? (
              <Text style={styles.routeItem} numberOfLines={1}>
                🟢 Start (A): {origin.label ?? `${origin.lat.toFixed(4)}, ${origin.lng.toFixed(4)}`}
              </Text>
            ) : null}
            {orderedStops.map((st, idx) => (
              <Text key={`web-stop-${idx}`} style={styles.routeItem} numberOfLines={1}>
                🟡 Stop {idx + 1}: {st.label ?? `${st.lat.toFixed(4)}, ${st.lng.toFixed(4)}`}
              </Text>
            ))}
            {showDistinctPickup && pickup ? (
              <Text style={styles.routeItem} numberOfLines={1}>
                📍 Pickup (P): {pickup.label ?? `${pickup.lat.toFixed(4)}, ${pickup.lng.toFixed(4)}`}
              </Text>
            ) : null}
            {showDistinctDropoff && dropoff ? (
              <Text style={styles.routeItem} numberOfLines={1}>
                🏁 Dropoff (D): {dropoff.label ?? `${dropoff.lat.toFixed(4)}, ${dropoff.lng.toFixed(4)}`}
              </Text>
            ) : null}
            {destination ? (
              <Text style={styles.routeItem} numberOfLines={1}>
                🔴 Destination (B): {destination.label ?? `${destination.lat.toFixed(4)}, ${destination.lng.toFixed(4)}`}
              </Text>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.sub}>
          {hasLocation
            ? `🟢 ${locations.length} active on ride (${riderId ? '🚗 Rider' : 'Occupants'})`
            : '🛣️ Route ready across all stops'}
        </Text>
        <Text style={styles.hint}>Open Android/iOS build for interactive MapLibre vector map</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6', padding: 16, justifyContent: 'center' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
  },
  icon: { fontSize: 44 },
  title: { fontSize: 18, fontWeight: '700', color: '#0F1B33' },
  routeBox: { width: '100%', backgroundColor: '#f9fafb', borderRadius: 8, padding: 10, gap: 4 },
  routeItem: { fontSize: 13, color: '#374151', fontWeight: '500' },
  sub: { fontSize: 14, color: '#0E9384', fontWeight: '600' },
  hint: { fontSize: 12, color: '#9ca3af', textAlign: 'center' },
});
