import { fetchAuthSession, getCurrentUser, signIn, signOut } from 'aws-amplify/auth';
import * as SecureStore from 'expo-secure-store';
import { logger } from '../utils/logger';

const ACCESS_TOKEN_KEY = 'cognito_access_token';
const ID_TOKEN_KEY = 'cognito_id_token';
const REFRESH_TOKEN_KEY = 'cognito_refresh_token';

export interface AuthTokens {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
}

export const authService = {
  /**
   * Sign in user with email and password
   */
  async signIn(email: string, password: string): Promise<AuthTokens> {
    try {
      const { isSignedIn, nextStep } = await signIn({ username: email, password });
      
      if (!isSignedIn) {
        throw new Error('Sign in incomplete. Check nextStep for required actions.');
      }

      // Get tokens after successful sign in
      const tokens = await this.getTokens();
      
      return tokens;
    } catch (error: any) {
      logger.error('[Auth] Sign in error:', error);
      throw error;
    }
  },

  /**
   * Sign out current user
   */
  async signOut(): Promise<void> {
    try {
      await signOut();
      await this.clearTokens();
    } catch (error) {
      logger.error('[Auth] Sign out error:', error);
      throw error;
    }
  },

  /**
   * Get current authenticated user
   */
  async getCurrentUser() {
    try {
      const user = await getCurrentUser();
      return user;
    } catch (error) {
      return null;
    }
  },

  /**
   * Check if user is authenticated
   */
  async isAuthenticated(): Promise<boolean> {
    try {
      // First check if we have a current user
      const user = await getCurrentUser();
      if (!user) {
        return false;
      }
      
      // Then check if we have valid tokens
      const session = await fetchAuthSession();
      const hasTokens = session.tokens !== null && 
                       session.tokens?.accessToken !== null && 
                       session.tokens?.idToken !== null;
      
      logger.log('[Auth] Authentication check:', { 
        hasUser: !!user, 
        hasTokens,
        accessToken: !!session.tokens?.accessToken,
        idToken: !!session.tokens?.idToken
      });
      
      return hasTokens;
    } catch (error) {
      logger.log('[Auth] Not authenticated:', error);
      return false;
    }
  },

  /**
   * Get access token (for API calls)
   */
  async getAccessToken(): Promise<string | null> {
    try {
      const session = await fetchAuthSession();
      return session.tokens?.accessToken?.toString() || null;
    } catch (error) {
      logger.error('[Auth] Error getting access token:', error);
      return null;
    }
  },

  /**
   * Get ID token
   */
  async getIdToken(): Promise<string | null> {
    try {
      const session = await fetchAuthSession();
      return session.tokens?.idToken?.toString() || null;
    } catch (error) {
      logger.error('[Auth] Error getting ID token:', error);
      return null;
    }
  },

  /**
   * Get all tokens and store them securely
   */
  async getTokens(): Promise<AuthTokens> {
    try {
      const session = await fetchAuthSession();
      const accessToken = session.tokens?.accessToken?.toString();
      const idToken = session.tokens?.idToken?.toString();
      const refreshToken = session.tokens?.refreshToken?.toString();

      if (!accessToken || !idToken) {
        throw new Error('Tokens not available');
      }

      // Store tokens securely
      await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
      await SecureStore.setItemAsync(ID_TOKEN_KEY, idToken);
      if (refreshToken) {
        await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
      }

      return {
        accessToken,
        idToken,
        refreshToken,
      };
    } catch (error) {
      logger.error('[Auth] Error getting tokens:', error);
      throw error;
    }
  },

  /**
   * Clear stored tokens
   */
  async clearTokens(): Promise<void> {
    await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
    await SecureStore.deleteItemAsync(ID_TOKEN_KEY);
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  },
};

