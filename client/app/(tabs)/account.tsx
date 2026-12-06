// Account screen — dark mode toggle, language selector, privacy/DPDP, sign out
import React, { useState } from 'react';
import {
  View,
  Text,
  Switch,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { authApi, userApi } from '@/services/api';
import { signOutGoogle } from '@/services/googleAuth';
import { useTranslation, setAppLanguage, SupportedLanguage } from '@/i18n';
import Constants from 'expo-constants';

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  hi: 'हिन्दी (Hindi)',
  mr: 'मराठी (Marathi)',
};

export default function AccountScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { theme, scheme, toggle } = useThemeStore();
  const { user, setUser, logout } = useAuthStore();
  const c = theme.colors;
  const [langModalOpen, setLangModalOpen] = useState(false);

  const currentLang: SupportedLanguage =
    i18n.language === 'hi' || i18n.language === 'mr' ? i18n.language : 'en';

  const handleSelectLanguage = async (lang: SupportedLanguage) => {
    setLangModalOpen(false);
    await setAppLanguage(lang);
    if (user) {
      setUser({ ...user, language: lang });
      userApi.updateSettings({ language: lang }).catch(() => {});
    }
  };

  const handleSignOut = async () => {
    Alert.alert(t('account.signOut'), t('account.signOutConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('account.signOut'),
        style: 'destructive',
        onPress: async () => {
          try { await authApi.logout(); } catch { /* ignore */ }
          await signOutGoogle();
          logout();
        },
      },
    ]);
  };

  const Row = ({ label, right }: { label: string; right: React.ReactNode }) => (
    <View style={[styles.row, { borderBottomColor: c.divider }]}>
      <Text style={[styles.rowLabel, { color: c.text }]}>{label}</Text>
      {right}
    </View>
  );

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: c.text }]}>{t('account.title')}</Text>

        {/* Profile card */}
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <View style={[styles.avatar, { backgroundColor: c.accent }]}>
            <Text style={styles.avatarText}>{(user?.name ?? 'U')[0].toUpperCase()}</Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={[styles.profileName, { color: c.text }]}>{user?.name ?? '—'}</Text>
            <Text style={[styles.profileEmail, { color: c.textSecondary }]}>{user?.email ?? '—'}</Text>
            <View style={[styles.trustBadge, { backgroundColor: c.accentMuted }]}>
              <Text style={[styles.trustText, { color: c.accent }]}>
                ⭐ {t('account.trustScore')}: {user?.trust_score ?? 50}
              </Text>
            </View>
          </View>
        </View>

        {/* Settings */}
        <View style={[styles.section, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Row
            label={t('account.darkMode')}
            right={
              <Switch
                value={scheme === 'dark'}
                onValueChange={toggle}
                trackColor={{ true: c.accent }}
                accessibilityLabel={t('account.darkMode')}
              />
            }
          />
          <TouchableOpacity
            onPress={() => setLangModalOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('account.language')}
          >
            <Row
              label={t('account.language')}
              right={
                <Text style={[styles.rowValue, { color: c.accent }]}>
                  {LANGUAGE_LABELS[currentLang]}
                </Text>
              }
            />
          </TouchableOpacity>
          <TouchableOpacity
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onPress={() => router.push('/saved-places' as any)}
            accessibilityRole="button"
            accessibilityLabel={t('account.savedPlaces')}
          >
            <Row
              label={t('account.savedPlaces')}
              right={<Text style={[styles.rowValue, { color: c.accent }]}>{t('common.manage')}</Text>}
            />
          </TouchableOpacity>
          <TouchableOpacity
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onPress={() => router.push('/pools' as any)}
            accessibilityRole="button"
            accessibilityLabel={t('account.pools')}
          >
            <Row
              label={t('account.pools')}
              right={<Text style={[styles.rowValue, { color: c.accent }]}>{t('common.open')}</Text>}
            />
          </TouchableOpacity>
          <TouchableOpacity
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onPress={() => router.push('/my-vehicles' as any)}
            accessibilityRole="button"
            accessibilityLabel={t('account.myVehicles')}
          >
            <Row
              label={t('account.myVehicles')}
              right={<Text style={[styles.rowValue, { color: c.accent }]}>{t('common.manage')}</Text>}
            />
          </TouchableOpacity>
          <TouchableOpacity
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onPress={() => router.push('/privacy' as any)}
            accessibilityRole="button"
            accessibilityLabel={t('privacy.rowLabel')}
          >
            <Row
              label={t('privacy.rowLabel')}
              right={<Text style={[styles.rowValue, { color: c.accent }]}>{t('common.open')}</Text>}
            />
          </TouchableOpacity>
          <Row
            label={t('account.emergencyContacts')}
            right={<Text style={[styles.rowValue, { color: c.textMuted }]}>{t('common.manage')}</Text>}
          />
          <Row
            label={t('account.version')}
            right={
              <Text style={[styles.rowValue, { color: c.textMuted }]}>
                {Constants.expoConfig?.version ?? '1.0.0'}
              </Text>
            }
          />
          <Row
            label={t('account.legal')}
            right={<Text style={[styles.rowValue, { color: c.textMuted }]}>{t('account.legalShort')}</Text>}
          />
        </View>

        <TouchableOpacity
          style={[styles.signOutBtn, { backgroundColor: c.dangerBg, borderColor: c.danger }]}
          onPress={handleSignOut}
          accessibilityRole="button"
          accessibilityLabel={t('account.signOut')}
        >
          <Text style={[styles.signOutText, { color: c.danger }]}>{t('account.signOut')}</Text>
        </TouchableOpacity>

        <Text style={[styles.disclaimer, { color: c.textMuted }]}>
          {t('auth.disclaimer')}{'\n'}DPDP Act 2023 compliant.
        </Text>
      </ScrollView>

      {/* Language Picker Modal */}
      <Modal
        visible={langModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLangModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>
              {t('account.selectLanguage')}
            </Text>
            {(['en', 'hi', 'mr'] as SupportedLanguage[]).map((code) => {
              const selected = currentLang === code;
              return (
                <TouchableOpacity
                  key={code}
                  style={[
                    styles.langOption,
                    {
                      borderColor: selected ? c.accent : c.border,
                      backgroundColor: selected ? c.accentMuted : c.background,
                    },
                  ]}
                  onPress={() => void handleSelectLanguage(code)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.langText, { color: c.text }]}>
                    {LANGUAGE_LABELS[code]}
                  </Text>
                  {selected && <Text style={{ color: c.accent, fontWeight: '800' }}>✓</Text>}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={styles.modalCancel}
              onPress={() => setLangModalOpen(false)}
              accessibilityRole="button"
            >
              <Text style={{ color: c.textSecondary, fontWeight: '600' }}>
                {t('common.cancel')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 20, gap: 20, paddingBottom: 40 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderRadius: 20, padding: 20, borderWidth: 1, flexDirection: 'row', gap: 16, alignItems: 'center' },
  avatar: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 24, fontWeight: '800', color: '#FFF' },
  profileInfo: { flex: 1, gap: 4 },
  profileName: { fontSize: 18, fontWeight: '700' },
  profileEmail: { fontSize: 13 },
  trustBadge: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start', marginTop: 4 },
  trustText: { fontSize: 12, fontWeight: '700' },
  section: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
  rowLabel: { fontSize: 15 },
  rowValue: { fontSize: 14, fontWeight: '600' },
  signOutBtn: { borderRadius: 16, borderWidth: 1, paddingVertical: 16, alignItems: 'center' },
  signOutText: { fontSize: 16, fontWeight: '700' },
  disclaimer: { fontSize: 12, textAlign: 'center', lineHeight: 18 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: { borderRadius: 20, padding: 20, borderWidth: 1, gap: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  langText: { fontSize: 15, fontWeight: '600' },
  modalCancel: { alignItems: 'center', paddingVertical: 10 },
});
