// Import react-native-get-random-values FIRST (required for AWS Amplify)
import 'react-native-get-random-values';

import { useColorScheme } from '@/hooks/useColorScheme';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Amplify } from 'aws-amplify';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { awsConfig } from '../config/aws-config';
import { InspectionQueueManager } from '../services/InspectionQueueManager';
import { logger } from '../utils/logger';

// Initialize AWS Amplify with Cognito configuration
Amplify.configure(awsConfig);

// PRODUCTION-LEVEL: Initialize database at app startup with longer timeout
// This ensures SQLite native module is ready before any component uses it
// Critical for production APK builds where native module takes longer to load
const queueManager = InspectionQueueManager.getInstance();

// Start initialization immediately but don't block app startup
// Give it more time in production builds
queueManager.initialize().catch((error) => {
  logger.error('❌ App Startup: Database initialization failed:', error);
  // Don't throw - let app continue, database will retry when needed with better retry logic
  // The improved retry logic in InspectionQueueManager will handle this
});

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [loaded] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  if (!loaded) {
    return null;
  }

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack initialRouteName="login">
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="+not-found" />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
