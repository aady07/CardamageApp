import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { authService } from '../services/authService';
import { logger } from '../utils/logger';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const router = useRouter();

  useEffect(() => {
    // Check if user is already authenticated
    const checkAuth = async () => {
      try {
        logger.log('[Login] Checking authentication...');
        // Force a small delay to ensure Amplify is initialized
        await new Promise(resolve => setTimeout(resolve, 100));
        
        const isAuthenticated = await authService.isAuthenticated();
        logger.log('[Login] Authentication status:', isAuthenticated);
        
        if (isAuthenticated) {
          logger.log('[Login] User is authenticated, redirecting to home');
          // Use setTimeout to ensure navigation happens after render
          setTimeout(() => {
            router.replace('/');
          }, 100);
        } else {
          logger.log('[Login] User is not authenticated, showing login screen');
        }
      } catch (error) {
        logger.error('[Login] Auth check error:', error);
        // On error, show login screen
      } finally {
        setCheckingAuth(false);
      }
    };
    checkAuth();
  }, []);

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Error', 'Please enter email and password');
      return;
    }

    setLoading(true);
    try {
      await authService.signIn(email, password);
      logger.log('[Login] Login successful');
      router.replace('/');
    } catch (error: any) {
      logger.error('[Login] Login error:', error);
      
      // Convert technical errors to user-friendly messages
      let userMessage = 'Invalid credentials. Please try again.';
      const errorMsg = error?.message || String(error) || '';
      
      if (errorMsg.includes('Network') || errorMsg.includes('network') || errorMsg.includes('timeout')) {
        userMessage = 'Network connection failed. Please check your internet and try again.';
      } else if (errorMsg.includes('NotAuthorizedException') || errorMsg.includes('Incorrect username or password')) {
        userMessage = 'Invalid email or password. Please try again.';
      } else if (errorMsg.includes('UserNotFoundException')) {
        userMessage = 'Account not found. Please check your email.';
      } else if (errorMsg.includes('UserNotConfirmedException')) {
        userMessage = 'Account not verified. Please verify your email first.';
      } else if (errorMsg && !errorMsg.includes('Error:') && !errorMsg.includes('TypeError')) {
        userMessage = errorMsg;
    }
      
      Alert.alert('Login Failed', userMessage);
    } finally {
      setLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <View style={[styles.loginBg, styles.centered]}>
        <ActivityIndicator size="large" color="#43cea2" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView 
      style={styles.loginBg}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <StatusBar barStyle="light-content" />
      {/* Logo at top left */}
      <View style={styles.logoContainer}>
        <Image source={require('../assets/images/logo.png')} style={styles.logo} />
      </View>
      
      <ScrollView 
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <View style={styles.loginCard}>
        <Text style={styles.loginTitle}>Inspection App</Text>
        <Text style={styles.loginSubtitle}>Professional Vehicle Inspection</Text>
        <TextInput
          style={styles.input}
          placeholder="Username"
          placeholderTextColor="#888"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          editable={!loading}
        />
        <TextInput
          style={styles.input}
          placeholder="Password"
          placeholderTextColor="#888"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          editable={!loading}
        />
        <TouchableOpacity 
          style={styles.button} 
          onPress={handleLogin}
          disabled={loading}
        >
          <LinearGradient colors={['#6C63FF', '#8B7FF6']} style={styles.buttonGradient}>
            {loading ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text style={styles.buttonText}>Sign In</Text>
            )}
          </LinearGradient>
        </TouchableOpacity>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  innerContainer: {
    width: '85%',
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 20,
    padding: 30,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 8,
    alignItems: 'center',
  },
  title: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#185a9d',
    marginBottom: 30,
    textAlign: 'center',
  },
  input: {
    width: '100%',
    height: 50,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    marginBottom: 16,
    fontSize: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    color: '#FFFFFF',
  },
  button: {
    width: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    marginTop: 10,
  },
  buttonGradient: {
    paddingVertical: 16,
    alignItems: 'center',
    borderRadius: 12,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  loginBg: {
    flex: 1,
    backgroundColor: '#0F1419',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 20,
    paddingBottom: 40,
  },
  logoContainer: {
    position: 'absolute',
    top: 50,
    left: 20,
    zIndex: 10,
  },
  logo: {
    width: 120,
    height: 120,
    resizeMode: 'contain',
  },
  loginCard: {
    width: '88%',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 24,
    padding: 32,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginTop: 100, // Add space for logo
  },
  loginTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 8,
    textAlign: 'center',
  },
  loginSubtitle: {
    fontSize: 16,
    color: '#A0A0A0',
    marginBottom: 32,
    textAlign: 'center',
    fontWeight: '500',
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
}); 