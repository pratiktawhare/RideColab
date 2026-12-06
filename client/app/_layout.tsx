// ─────────────────────────────────────────────────────────────
// Root layout — providers, auth gate, cold-start detection
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useState } from 'react';
import { View, LogBox } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore, hydrateTheme } from '@/store/themeStore';
import { useOfflineStore } from '@/store/offlineStore';
import { ColdStartScreen } from '@/components/ColdStartScreen';
import { OfflineBanner } from '@/components/OfflineBanner';
import { UpdateGate } from '@/components/UpdateGate';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { healthApi } from '@/services/api';
import { registerForPushNotifications } from '@/services/notifications';
import i18n, { hydrateLanguage } from '@/i18n'; // initialise i18n

// Ignore known MapLibre Native tag resolver asynchronous race condition on unmount
LogBox.ignoreLogs([
  'MapLibre Native [ERROR] [ReactTagResolver]',
  'reactTag',
  'resolved to `view` null',
  /MapLibre Native.*ReactTagResolver/,
  /ReactTagResolver.*resolved to.*view.*null/,
  /`reactTag`.*resolved to `view` null/,
  /java\.lang\.Throwable: `reactTag`.*resolved to `view` null/,
]);

SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 2 },
  },
});

// Auth gate — redirect to login if not authenticated
function AuthGate() {
  const { user, isHydrated } = useAuthStore();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (!isHydrated) return;
    const seg = segments as string[];
    const inAuth = seg[0] === 'login' || seg[0] === 'register';
    if (!user && !inAuth) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      router.replace('/login' as any);
    } else if (user && inAuth) {
      router.replace('/(tabs)');
    }

    if (user) {
      if (user.language === 'en' || user.language === 'hi' || user.language === 'mr') {
        void i18n.changeLanguage(user.language);
      }
      registerForPushNotifications().catch(() => {});
    }
  }, [user, isHydrated, segments]);

  return null;
}

export default function RootLayout() {
  const { scheme } = useThemeStore();
  const { hydrate } = useAuthStore();
  const [ready, setReady] = useState(false);
  const [coldStart, setColdStart] = useState(false);

  useEffect(() => {
    let coldTimer: ReturnType<typeof setTimeout>;
    let resolved = false;

    const bootstrap = async () => {
      // Show cold-start screen if health check takes >3s
      coldTimer = setTimeout(() => {
        if (!resolved) setColdStart(true);
      }, 3000);

      await Promise.all([
        hydrate(),
        hydrateTheme(),
        hydrateLanguage(),
        useOfflineStore.getState().hydrate(),
      ]);
      resolved = true;
      clearTimeout(coldTimer);
      setColdStart(false);
      setReady(true);
      await SplashScreen.hideAsync().catch(() => {});
    };

    // Ping the server in background for cold-start detection
    healthApi.check().finally(() => {
      resolved = true;
      clearTimeout(coldTimer);
      setColdStart(false);
    });

    bootstrap().catch(() => {
      setReady(true);
      SplashScreen.hideAsync().catch(() => {});
    });

    return () => clearTimeout(coldTimer);
  }, []);

  if (!ready) {
    return coldStart ? <ColdStartScreen /> : <View style={{ flex: 1 }} />;
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <QueryClientProvider client={queryClient}>
          <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
          <UpdateGate />
          <OfflineBanner />
          <AuthGate />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="login" options={{ animation: 'fade' }} />
            <Stack.Screen name="register" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="ride-detail" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="trip-detail" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="booking-detail" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="saved-places" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="pools" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="privacy" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="live-ride" options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
          </Stack>
        </QueryClientProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}
