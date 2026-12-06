// Phase 15: Version gate (soft banner + blocking force-update modal)
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Linking,
} from 'react-native';
import Constants from 'expo-constants';
import { healthApi, VersionInfo } from '@/services/api';
import { useThemeStore } from '@/store/themeStore';

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  return 0;
}

export function UpdateGate() {
  const { theme } = useThemeStore();
  const c = theme.colors;

  const [forceUpdate, setForceUpdate] = useState(false);
  const [softUpdate, setSoftUpdate] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [info, setInfo] = useState<VersionInfo | null>(null);

  useEffect(() => {
    let active = true;
    const currentVersion = Constants.expoConfig?.version ?? '1.0.0';

    healthApi.version().then((res) => {
      if (!active || !res.success || !res.data) return;
      const v = res.data;
      setInfo(v);

      if (compareSemver(currentVersion, v.minClientVersion) < 0) {
        setForceUpdate(true);
      } else if (compareSemver(currentVersion, v.version) < 0) {
        setSoftUpdate(true);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const handleOpenUpdate = () => {
    if (info?.apkUrl) {
      void Linking.openURL(info.apkUrl).catch(() => {});
    }
  };

  if (forceUpdate && info) {
    return (
      <Modal visible transparent={false} animationType="fade">
        <View style={[styles.blockingContainer, { backgroundColor: c.background }]}>
          <Text style={styles.emoji}>🚀</Text>
          <Text style={[styles.title, { color: c.text }]}>Update Required</Text>
          <Text style={[styles.body, { color: c.textSecondary }]}>
            A newer version of RideColab ({info.minClientVersion}+) is required to keep routes,
            fare caps, and live safety features in sync.
          </Text>
          {info.apkUrl ? (
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: c.accent }]}
              onPress={handleOpenUpdate}
              accessibilityRole="button"
              accessibilityLabel="Download latest APK update"
            >
              <Text style={styles.primaryBtnText}>Download v{info.version}</Text>
            </TouchableOpacity>
          ) : (
            <Text style={[styles.hint, { color: c.textMuted }]}>
              Please install the latest pilot APK shared by the RideColab team.
            </Text>
          )}
        </View>
      </Modal>
    );
  }

  if (softUpdate && !dismissed && info) {
    return (
      <View
        style={[
          styles.banner,
          { backgroundColor: c.accentMuted, borderBottomColor: c.border },
        ]}
      >
        <Text style={[styles.bannerText, { color: c.text }]}>
          ✨ RideColab v{info.version} is available.
        </Text>
        <View style={styles.bannerActions}>
          {info.apkUrl ? (
            <TouchableOpacity onPress={handleOpenUpdate} accessibilityRole="button">
              <Text style={[styles.bannerAction, { color: c.accent }]}>Update</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity onPress={() => setDismissed(true)} accessibilityRole="button">
            <Text style={[styles.bannerDismiss, { color: c.textSecondary }]}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  blockingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 14,
  },
  emoji: { fontSize: 48 },
  title: { fontSize: 24, fontWeight: '800', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  hint: { fontSize: 13, textAlign: 'center', marginTop: 8 },
  primaryBtn: {
    marginTop: 8,
    paddingHorizontal: 26,
    paddingVertical: 14,
    borderRadius: 14,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  bannerText: { fontSize: 13, fontWeight: '600', flex: 1 },
  bannerActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bannerAction: { fontSize: 13, fontWeight: '800' },
  bannerDismiss: { fontSize: 13, fontWeight: '600' },
});
