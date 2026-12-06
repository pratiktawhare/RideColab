import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Share,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { userApi } from '@/services/api';
import { useTranslation } from '@/i18n';

export default function PrivacyScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { theme } = useThemeStore();
  const { logout } = useAuthStore();
  const c = theme.colors;

  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const payload = await userApi.exportData();
      const jsonText = JSON.stringify(payload, null, 2);
      await Share.share({
        title: 'RideColab DPDP Personal Data Export',
        message: jsonText,
      });
    } catch (err) {
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : 'Unable to export personal data right now.',
      );
    } finally {
      setExporting(false);
    }
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      t('privacy.deleteTitle'),
      t('privacy.deleteConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('privacy.deleteCta'),
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await userApi.deleteAccount();
              logout();
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              router.replace('/login' as any);
            } catch (err) {
              Alert.alert(
                t('common.error'),
                err instanceof Error ? err.message : 'Account deletion failed.',
              );
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: c.border }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
        >
          <Text style={[styles.backText, { color: c.accent }]}>← {t('common.back')}</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: c.text }]}>{t('privacy.title')}</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Regulatory Guardrail Summary */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.cardTitle, { color: c.text }]}>⚖️ {t('privacy.legalHeading')}</Text>
          <Text style={[styles.body, { color: c.textSecondary }]}>
            {t('privacy.legalBody')}
          </Text>
        </View>

        {/* DPDP Act 2023 Data Minimization */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.cardTitle, { color: c.text }]}>🛡️ {t('privacy.dpdpHeading')}</Text>
          <Text style={[styles.bullet, { color: c.textSecondary }]}>
            • {t('privacy.bulletMinimal')}
          </Text>
          <Text style={[styles.bullet, { color: c.textSecondary }]}>
            • {t('privacy.bulletEphemeralGps')}
          </Text>
          <Text style={[styles.bullet, { color: c.textSecondary }]}>
            • {t('privacy.bulletNoMoney')}
          </Text>
          <Text style={[styles.bullet, { color: c.textSecondary }]}>
            • {t('privacy.bulletRights')}
          </Text>
        </View>

        {/* Export Personal Data */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.cardTitle, { color: c.text }]}>📦 {t('privacy.exportTitle')}</Text>
          <Text style={[styles.body, { color: c.textSecondary }]}>
            {t('privacy.exportDesc')}
          </Text>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: c.accent }]}
            onPress={handleExport}
            disabled={exporting}
            accessibilityRole="button"
            accessibilityLabel={t('privacy.exportCta')}
          >
            {exporting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>{t('privacy.exportCta')}</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Delete Account */}
        <View style={[styles.card, { backgroundColor: c.dangerBg, borderColor: c.danger }]}>
          <Text style={[styles.cardTitle, { color: c.danger }]}>🗑️ {t('privacy.deleteTitle')}</Text>
          <Text style={[styles.body, { color: c.text }]}>
            {t('privacy.deleteDesc')}
          </Text>
          <TouchableOpacity
            style={[styles.dangerBtn, { backgroundColor: c.danger }]}
            onPress={confirmDeleteAccount}
            disabled={deleting}
            accessibilityRole="button"
            accessibilityLabel={t('privacy.deleteCta')}
          >
            {deleting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>{t('privacy.deleteCta')}</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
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
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  backBtn: { minWidth: 68 },
  backText: { fontSize: 15, fontWeight: '600' },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  scroll: { padding: 20, gap: 16, paddingBottom: 40 },
  card: { borderRadius: 18, padding: 18, borderWidth: 1, gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  body: { fontSize: 14, lineHeight: 20 },
  bullet: { fontSize: 13.5, lineHeight: 20 },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  dangerBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
