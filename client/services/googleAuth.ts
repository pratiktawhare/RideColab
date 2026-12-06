// Shared native Google Sign-In helper — always shows account picker on sign-in
import { Alert, Platform } from 'react-native';
import {
  GoogleSignin,
  statusCodes,
  isErrorWithCode,
} from '@react-native-google-signin/google-signin';
import { env } from '@/constants/env';
import { authApi } from '@/services/api';
import type { AuthUser } from '@/store/authStore';

GoogleSignin.configure({
  webClientId: env.GOOGLE_CLIENT_ID,
});

export interface GoogleAuthResult {
  access_token: string;
  refresh_token: string;
  user: AuthUser;
}

export async function signInWithGoogle(): Promise<GoogleAuthResult | null> {
  if (Platform.OS === 'web') {
    Alert.alert('Notice', 'Google sign-in is supported on the mobile app.');
    return null;
  }

  if (!env.GOOGLE_CLIENT_ID) {
    Alert.alert(
      'Google Sign-In unavailable',
      'Missing Google Web Client ID in this app build. Please apply the latest OTA update.',
    );
    return null;
  }

  try {
    GoogleSignin.configure({
      webClientId: env.GOOGLE_CLIENT_ID,
    });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Revoke + signOut forces Android Play Services to show the account picker again
    try {
      await GoogleSignin.revokeAccess();
    } catch {
      // Ignore if not previously authorized
    }
    try {
      await GoogleSignin.signOut();
    } catch {
      // Ignore if no prior Google session exists
    }

    const response = await GoogleSignin.signIn();
    const idToken = response.data?.idToken;
    if (!idToken) {
      Alert.alert('Sign in failed', 'No ID token returned from Google.');
      return null;
    }

    return await authApi.googleIdToken(idToken);
  } catch (err: unknown) {
    if (isErrorWithCode(err)) {
      switch (err.code) {
        case statusCodes.SIGN_IN_CANCELLED:
          return null;
        case statusCodes.IN_PROGRESS:
          Alert.alert('Sign in in progress', 'Please wait...');
          return null;
        case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
          Alert.alert(
            'Play Services unavailable',
            'Google Play Services is required for Google Sign-In.',
          );
          return null;
        default:
          Alert.alert('Sign in failed', err.message ?? 'Unknown error');
          return null;
      }
    }
    const msg = err instanceof Error ? err.message : 'Google sign-in failed';
    Alert.alert('Sign in failed', msg);
    return null;
  }
}

export async function signOutGoogle(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await GoogleSignin.signOut();
  } catch {
    // Ignore if user signed in via email/password
  }
}
