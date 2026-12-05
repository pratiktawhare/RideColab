// ─────────────────────────────────────────────────────────────
// RouteMapLayout — Real-time Uber / BlaBlaCar Split-Screen Map Layout
// Fixed non-scrolling Hero Map at top (zero scroll hijacking on map pan/zoom)
// with Home-Screen-style Full Screen (⛶) + My Location (◎) + Fit Route controls,
// overlapping rounded sheet ScrollView, and full-screen map overlay.
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  RefreshControl, KeyboardAvoidingView, Platform, StatusBar,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ExpoLocation from 'expo-location';
import { useThemeStore } from '@/store/themeStore';
import type { LiveLocationPoint } from '@/services/api';
import type { RoutePoint, MapStopover } from '@/components/LiveRideMap.native';

const LiveRideMap =
  Platform.OS !== 'web'
    ? require('@/components/LiveRideMap.native').default
    : require('@/components/LiveRideMap.web').default;

interface Props {
  title: string;
  onBack: () => void;
  rightAction?: React.ReactNode;
  myUserId: string;
  riderId?: string;
  isRider?: boolean;
  routeGeoJson?: string | null;
  origin?: RoutePoint | null;
  destination?: RoutePoint | null;
  pickup?: RoutePoint | null;
  dropoff?: RoutePoint | null;
  stopovers?: MapStopover[] | null;
  locations?: LiveLocationPoint[];
  distanceKm?: string | number | null;
  durationMins?: number | null;
  onOpenFullNav?: () => void;
  navButtonLabel?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  scrollRef?: React.RefObject<ScrollView | null>;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

function MapControlBtn({
  icon,
  label,
  onPress,
}: {
  icon: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={styles.mapBtn}
      onPress={onPress}
      accessibilityLabel={label}
      activeOpacity={0.82}
    >
      <Text style={styles.mapBtnIcon}>{icon}</Text>
    </TouchableOpacity>
  );
}

export function RouteMapLayout({
  title,
  onBack,
  rightAction,
  myUserId,
  riderId,
  isRider = false,
  routeGeoJson,
  origin,
  destination,
  pickup,
  dropoff,
  stopovers,
  locations = [],
  distanceKm,
  durationMins,
  onOpenFullNav,
  navButtonLabel = '🧭 Turn-by-Turn Nav',
  refreshing = false,
  onRefresh,
  scrollRef,
  footer,
  children,
}: Props) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const insets = useSafeAreaInsets();

  const [fullScreen, setFullScreen] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [myLocSignal, setMyLocSignal] = useState(0);
  const [gpsActive, setGpsActive] = useState(false);
  const [focusCoord, setFocusCoord] = useState<{ lat: number; lng: number; zoom?: number } | null>(null);

  useEffect(() => {
    ExpoLocation.getForegroundPermissionsAsync()
      .then(({ status }) => setGpsActive(status === 'granted'))
      .catch(() => {});
  }, []);

  const orderedStops = [...(stopovers ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const hasMapCoords = Boolean(origin && destination);

  const handleMyLocation = async () => {
    if (!gpsActive) {
      try {
        const perm = await ExpoLocation.requestForegroundPermissionsAsync();
        setGpsActive(perm.status === 'granted');
      } catch {
        // ignore
      }
    }
    setFocusCoord(null);
    setMyLocSignal((n) => n + 1);
  };

  const handleFitRoute = () => {
    setFocusCoord(null);
    setFitSignal((n) => n + 1);
  };

  const renderWaypointPills = () => {
    if (!origin && !destination) return null;
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.wpStrip}
      >
        {origin && (
          <TouchableOpacity
            style={[styles.wpPill, { backgroundColor: '#DCFCE7', borderColor: '#22C55E' }]}
            onPress={() => setFocusCoord({ lat: origin.lat, lng: origin.lng, zoom: 14.5 })}
          >
            <Text style={[styles.wpPillText, { color: '#166534' }]} numberOfLines={1}>
              A · {(origin.label ?? 'Start').split(',')[0]}
            </Text>
          </TouchableOpacity>
        )}
        {orderedStops.map((st, idx) => (
          <TouchableOpacity
            key={`rml-stop-${idx}`}
            style={[styles.wpPill, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}
            onPress={() => setFocusCoord({ lat: Number(st.lat), lng: Number(st.lng), zoom: 15 })}
          >
            <Text style={[styles.wpPillText, { color: '#92400E' }]} numberOfLines={1}>
              {idx + 1} · {(st.label ?? `Stop ${idx + 1}`).split(',')[0]}
            </Text>
          </TouchableOpacity>
        ))}
        {pickup && (
          <TouchableOpacity
            style={[styles.wpPill, { backgroundColor: '#E0F2FE', borderColor: '#0284C7' }]}
            onPress={() => setFocusCoord({ lat: pickup.lat, lng: pickup.lng, zoom: 15 })}
          >
            <Text style={[styles.wpPillText, { color: '#0369A1' }]} numberOfLines={1}>
              P · Pickup
            </Text>
          </TouchableOpacity>
        )}
        {destination && (
          <TouchableOpacity
            style={[styles.wpPill, { backgroundColor: '#FEE2E2', borderColor: '#EF4444' }]}
            onPress={() => setFocusCoord({ lat: destination.lat, lng: destination.lng, zoom: 14.5 })}
          >
            <Text style={[styles.wpPillText, { color: '#991B1B' }]} numberOfLines={1}>
              B · {(destination.label ?? 'End').split(',')[0]}
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    );
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* ── Clean Top App Bar ── */}
        <View style={[styles.header, { backgroundColor: c.surface, borderBottomColor: c.border }]}>
          <TouchableOpacity
            style={[styles.headerBackBtn, { backgroundColor: c.inputBg }]}
            onPress={onBack}
            accessibilityLabel="Go back"
          >
            <Text style={[styles.backIcon, { color: c.text }]}>←</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: c.text }]} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.headerRight}>{rightAction ?? <View style={{ width: 38 }} />}</View>
        </View>

        {/* ── Fixed Top Hero Map (OUTSIDE ScrollView — dragging map NEVER scrolls page) ── */}
        {hasMapCoords && !fullScreen && (
          <View style={styles.heroMapBox}>
            <LiveRideMap
              locations={locations}
              myUserId={myUserId}
              riderId={riderId}
              isRider={isRider}
              routeGeoJson={routeGeoJson ?? null}
              origin={origin}
              destination={destination}
              pickup={pickup ?? null}
              dropoff={dropoff ?? null}
              stopovers={orderedStops}
              focusCoord={focusCoord}
              showUserLocation
              fitRouteSignal={fitSignal}
              myLocationSignal={myLocSignal}
              compact
            />

            {/* Right control rail matching Home Screen */}
            <View style={styles.mapRailRight}>
              <MapControlBtn
                icon="⛶"
                label="Full screen map"
                onPress={() => {
                  setFocusCoord(null);
                  setFullScreen(true);
                }}
              />
              <MapControlBtn icon="◎" label="My location" onPress={() => void handleMyLocation()} />
              <MapControlBtn icon="⤢" label="Fit full route" onPress={handleFitRoute} />
            </View>

            {/* Bottom-left route & stops summary pill */}
            <View style={styles.routeSummaryBadge}>
              <Text style={styles.routeSummaryText}>
                🗺️ {orderedStops.length > 0 ? `${orderedStops.length} stop${orderedStops.length > 1 ? 's' : ''}` : 'Direct'}
                {distanceKm ? ` · ${distanceKm} km` : ''}
                {durationMins ? ` · ~${durationMins}m` : ''}
              </Text>
            </View>
          </View>
        )}

        {/* ── Overlapping Rounded Sheet with Waypoint Bar + Scrollable Details ── */}
        <View
          style={[
            styles.sheetContainer,
            { backgroundColor: c.background },
            hasMapCoords && styles.sheetOverlap,
          ]}
        >
          {hasMapCoords && (
            <View style={[styles.sheetTopBar, { backgroundColor: c.background, borderBottomColor: c.border }]}>
              <View style={[styles.grabHandle, { backgroundColor: c.border }]} />
              {renderWaypointPills()}
            </View>
          )}

          <ScrollView
            ref={scrollRef}
            style={{ flex: 1 }}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={c.accent}
                />
              ) : undefined
            }
          >
            {children}
          </ScrollView>
        </View>

        {/* ── Sticky Bottom Footer ── */}
        {footer ? (
          <View style={[styles.footer, { backgroundColor: c.surface, borderTopColor: c.border }]}>
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>

      {/* ── Full-Screen Map Overlay (Home Screen pattern — avoids Modal white-screen bug) ── */}
      {fullScreen && hasMapCoords && (
        <View style={[styles.fullMapRoot, { backgroundColor: '#0F1B33' }]}>
          <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />

          <View style={{ flex: 1 }}>
            <LiveRideMap
              locations={locations}
              myUserId={myUserId}
              riderId={riderId}
              isRider={isRider}
              routeGeoJson={routeGeoJson ?? null}
              origin={origin}
              destination={destination}
              pickup={pickup ?? null}
              dropoff={dropoff ?? null}
              stopovers={orderedStops}
              focusCoord={focusCoord}
              showUserLocation
              fitRouteSignal={fitSignal}
              myLocationSignal={myLocSignal}
              androidView="texture"
              compact
            />

            {/* Top Bar: Close + Route Title Pill */}
            <View style={[styles.fullTopBar, { top: insets.top + 12 }]} pointerEvents="box-none">
              <TouchableOpacity
                style={styles.fullCloseBtn}
                onPress={() => {
                  setFocusCoord(null);
                  setFullScreen(false);
                }}
                accessibilityLabel="Close full screen map"
              >
                <Text style={styles.fullCloseBtnText}>✕</Text>
              </TouchableOpacity>

              <View style={styles.fullRoutePill} pointerEvents="none">
                <Text style={styles.fullRouteText} numberOfLines={1}>
                  {(origin?.label ?? 'Start').split(',')[0]} → {(destination?.label ?? 'End').split(',')[0]}
                </Text>
                {(distanceKm || orderedStops.length > 0) && (
                  <Text style={styles.fullRouteSub}>
                    {orderedStops.length > 0 ? `${orderedStops.length} stopover(s)` : 'Direct route'}
                    {distanceKm ? ` · ${distanceKm} km` : ''}
                    {durationMins ? ` · ~${durationMins} mins` : ''}
                  </Text>
                )}
              </View>
            </View>

            {/* Right Control Rail (My Location + Fit Route) */}
            <View style={[styles.fullRailRight, { bottom: 16 }]} pointerEvents="box-none">
              <MapControlBtn icon="◎" label="My location" onPress={() => void handleMyLocation()} />
              <MapControlBtn icon="⤢" label="Fit full route" onPress={handleFitRoute} />
            </View>
          </View>

          {/* Bottom Dock: Waypoint Focus Pills + Optional In-App Nav CTA */}
          <View style={[styles.fullBottomDock, { paddingBottom: insets.bottom + 14, backgroundColor: c.surface, borderTopColor: c.border }]}>
            {renderWaypointPills()}
            {onOpenFullNav && (
              <TouchableOpacity
                style={[styles.fullNavBtn, { backgroundColor: c.accent }]}
                onPress={() => {
                  setFullScreen(false);
                  onOpenFullNav();
                }}
              >
                <Text style={styles.fullNavBtnText}>{navButtonLabel}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
    zIndex: 20,
    elevation: 10,
  },
  headerBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: { fontSize: 19, fontWeight: '700' },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  headerRight: { minWidth: 38, alignItems: 'flex-end', justifyContent: 'center' },

  // Fixed Hero Map (never inside ScrollView)
  heroMapBox: {
    height: 235,
    width: '100%',
    position: 'relative',
    backgroundColor: '#E5E7EB',
    overflow: 'hidden',
    zIndex: 1,
    elevation: 0,
  },
  mapRailRight: {
    position: 'absolute',
    top: 12,
    right: 12,
    gap: 8,
    alignItems: 'center',
  },
  mapBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  mapBtnIcon: { fontSize: 18, color: '#0F1B33', fontWeight: '700' },

  routeSummaryBadge: {
    position: 'absolute',
    bottom: 24,
    left: 12,
    backgroundColor: 'rgba(15, 27, 51, 0.85)',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  routeSummaryText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },

  // Overlapping Sheet
  sheetContainer: { flex: 1 },
  sheetOverlap: {
    marginTop: -14,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 6,
  },
  sheetTopBar: {
    paddingTop: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  grabHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  wpStrip: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  wpPill: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: 160,
  },
  wpPillText: { fontSize: 11, fontWeight: '700' },

  scrollContent: { padding: 16, gap: 14, paddingBottom: 42 },

  footer: {
    padding: 14,
    paddingBottom: 24,
    borderTopWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 5,
  },

  // Fullscreen Map Overlay (highest zIndex + Android elevation so sheet touches never block map gestures)
  fullMapRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 999,
    elevation: 50,
  },
  fullTopBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fullCloseBtn: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
    elevation: 6,
  },
  fullCloseBtnText: { fontSize: 18, fontWeight: '800', color: '#0F1B33' },
  fullRoutePill: {
    flex: 1,
    backgroundColor: 'rgba(15, 27, 51, 0.9)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  fullRouteText: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
  fullRouteSub: { color: '#34D399', fontSize: 11, fontWeight: '700', marginTop: 1 },

  fullRailRight: {
    position: 'absolute',
    right: 14,
    gap: 10,
    alignItems: 'center',
  },
  fullBottomDock: {
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 10,
  },
  fullNavBtn: {
    marginHorizontal: 14,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullNavBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
});
