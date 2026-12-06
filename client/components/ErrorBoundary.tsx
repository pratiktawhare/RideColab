import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected UI error occurred.',
    };
  }

  handleReset = () => {
    this.setState({ hasError: false, message: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.container} accessibilityRole="alert">
          <Text style={styles.emoji}>⚠️</Text>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.subtitle}>
            RideColab hit an unexpected screen error. Your rides and data are safe.
          </Text>
          {this.state.message ? (
            <Text style={styles.detail} numberOfLines={3}>
              {this.state.message}
            </Text>
          ) : null}
          <TouchableOpacity
            style={styles.button}
            onPress={this.handleReset}
            accessibilityRole="button"
            accessibilityLabel="Retry loading screen"
          >
            <Text style={styles.buttonText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 12,
  },
  emoji: { fontSize: 44 },
  title: { fontSize: 22, fontWeight: '800', color: '#0F1B33', textAlign: 'center' },
  subtitle: { fontSize: 14, color: '#4B5563', textAlign: 'center', lineHeight: 20 },
  detail: {
    fontSize: 12,
    color: '#6B7280',
    backgroundColor: '#E5E7EB',
    padding: 10,
    borderRadius: 10,
    width: '100%',
    textAlign: 'center',
  },
  button: {
    marginTop: 8,
    backgroundColor: '#0E9384',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 14,
  },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
