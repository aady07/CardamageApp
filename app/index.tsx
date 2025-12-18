import { LinearGradient } from 'expo-linear-gradient';
import * as Network from 'expo-network';
import { useRouter } from 'expo-router';
import * as SQLite from 'expo-sqlite';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, AppStateStatus, BackHandler, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CarDamageAnalyzerWebView } from '../components/CarDamageAnalyzerWebView';
import { authService } from '../services/authService';
import { InspectionQueueManager } from '../services/InspectionQueueManager';
import { syncService } from '../services/syncService';
import { logger } from '../utils/logger';
import { capitalizeCarNumber } from '../utils/stringUtils';

interface InspectionItem {
  local_inspection_id: string;
  registration_number: string;
  session_type: string;
  client_name: string;
  created_at: number;
  synced: number;
  inspection_id: number | null;
}

export default function HomeScreen() {
  const [showWebView, setShowWebView] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [inspections, setInspections] = useState<InspectionItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncedCount, setSyncedCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const router = useRouter();
  const appState = useRef(AppState.currentState);
  const syncInProgress = useRef(false);
  const lastSyncTime = useRef(0);
  const networkCheckInterval = useRef<NodeJS.Timeout | null>(null);

  const autoSync = async () => {
    logger.log('[AutoSync] 🔄 Auto-sync triggered');
    
    // CRITICAL: Check if sync is already in progress (prevents duplicate syncs during slow network)
    if (syncInProgress.current || syncing) {
      logger.log('[AutoSync] ⏸️ Sync already in progress, skipping... (syncInProgress:', syncInProgress.current, ', syncing:', syncing, ')');
      logger.log('[AutoSync] 🔒 Protection: Another sync is currently running. This prevents duplicate syncs during slow network.');
      return;
    }

    if (pendingCount === 0) {
      logger.log('[AutoSync] ✅ No pending inspections to sync');
      return;
    }

    logger.log(`[AutoSync] 🚀 Starting auto-sync for ${pendingCount} pending inspection(s)`);
    logger.log('[AutoSync] 📊 Current state - isOnline:', isOnline, ', isAuthenticated:', isAuthenticated);
    
    // CRITICAL: Set flags IMMEDIATELY (synchronously) before any async work
    // This prevents race conditions where multiple triggers could start syncs
    const syncStartTime = Date.now();
    syncInProgress.current = true;  // Set ref immediately (synchronous)
    setSyncing(true);                // Set state immediately (synchronous)
    lastSyncTime.current = syncStartTime;
    
    logger.log('[AutoSync] 🔒 Sync lock acquired - no other syncs can start until this completes');

    try {
      logger.log('[AutoSync] 📤 Calling syncService.syncAllPending()...');
      const result = await syncService.syncAllPending();
      const syncDuration = Date.now() - syncStartTime;
      
      logger.log(`[AutoSync] ✅ Sync service completed in ${syncDuration}ms`);
      logger.log(`[AutoSync] 📈 Results - Success: ${result.success}, Failed: ${result.failed}, Total: ${result.success + result.failed}`);
      
      await loadInspections(); // Refresh list after sync
      
      if (result.success > 0) {
        logger.log(`[AutoSync] ✨ Auto-sync completed successfully: ${result.success} synced, ${result.failed} failed`);
      } else if (result.failed > 0) {
        logger.warn(`[AutoSync] ⚠️ Auto-sync completed with failures: ${result.failed} failed`);
      } else {
        logger.log('[AutoSync] ℹ️ Auto-sync completed - no inspections to sync');
      }
    } catch (error: any) {
      const syncDuration = Date.now() - syncStartTime;
      logger.error(`[AutoSync] ❌ Auto-sync error after ${syncDuration}ms:`, error);
      logger.error('[AutoSync] ❌ Error details:', {
        message: error?.message,
        stack: error?.stack,
        name: error?.name
      });
      // Don't show alerts for auto-sync failures - just log them
    } finally {
      const totalDuration = Date.now() - syncStartTime;
      logger.log(`[AutoSync] 🏁 Auto-sync finished (total duration: ${totalDuration}ms)`);
      
      // CRITICAL: Always clear flags in finally block (even if error occurred)
      // This ensures sync lock is released even during slow/failed syncs
      setSyncing(false);
      syncInProgress.current = false;
      logger.log('[AutoSync] 🔓 Sync lock released - other syncs can now start if needed');
    }
  };

  const checkNetworkStatus = async () => {
    try {
      logger.log('[NetworkCheck] 🔍 Checking network status...');
      const networkState = await Network.getNetworkStateAsync();
      const wasOffline = !isOnline;
      // Ensure boolean value - if isInternetReachable is undefined/null, treat as true if connected
      const newOnlineStatus = Boolean(
        networkState.isConnected && 
        (networkState.isInternetReachable === undefined || networkState.isInternetReachable === true)
      );
      
      logger.log('[NetworkCheck] 📡 Network state:', {
        isConnected: networkState.isConnected,
        isInternetReachable: networkState.isInternetReachable,
        type: networkState.type,
        wasOffline,
        newOnlineStatus
      });
      
      setIsOnline(newOnlineStatus);
      
      if (wasOffline && newOnlineStatus) {
        logger.log('[NetworkCheck] 🌐 Network connection restored! (was offline, now online)');
        logger.log('[NetworkCheck] 🔄 Checking if auto-sync should trigger...');
        logger.log('[NetworkCheck] 📊 Conditions - isAuthenticated:', isAuthenticated, ', pendingCount:', pendingCount, ', syncing:', syncing, ', syncInProgress:', syncInProgress.current);
        
        // Trigger auto-sync when network comes back
        if (isAuthenticated && pendingCount > 0 && !syncing && !syncInProgress.current) {
          const timeSinceLastSync = Date.now() - lastSyncTime.current;
          logger.log(`[NetworkCheck] ⏱️ Time since last sync: ${timeSinceLastSync}ms`);
          
          if (timeSinceLastSync > 5000) {
            logger.log('[NetworkCheck] ✅ All conditions met, scheduling auto-sync in 1 second...');
            setTimeout(() => {
              // CRITICAL: Check sync lock again before starting (prevents duplicate during slow sync)
              if (!syncInProgress.current && !syncing && pendingCount > 0) {
                logger.log('[NetworkCheck] 🚀 Triggering auto-sync from network restore...');
                autoSync();
              } else {
                logger.log('[NetworkCheck] ⏸️ Sync already in progress, skipping (prevents duplicate during slow network)');
                logger.log('[NetworkCheck] 📊 Final check - syncInProgress:', syncInProgress.current, ', syncing:', syncing);
              }
            }, 1000);
          } else {
            logger.log(`[NetworkCheck] ⏸️ Auto-sync skipped - too soon since last sync (${timeSinceLastSync}ms < 5000ms)`);
          }
        } else {
          logger.log('[NetworkCheck] ⏸️ Auto-sync skipped - conditions not met or sync already in progress');
          logger.log('[NetworkCheck] 📊 State - syncInProgress:', syncInProgress.current, ', syncing:', syncing);
        }
      } else if (!wasOffline && !newOnlineStatus) {
        logger.warn('[NetworkCheck] ⚠️ Network connection lost! (was online, now offline)');
      } else if (wasOffline && !newOnlineStatus) {
        logger.log('[NetworkCheck] 📴 Still offline');
      } else {
        logger.log('[NetworkCheck] ✅ Still online');
      }
    } catch (error: any) {
      logger.error('[NetworkCheck] ❌ Error checking network status:', error);
      logger.error('[NetworkCheck] ❌ Error details:', {
        message: error?.message,
        stack: error?.stack
      });
      // Assume online if check fails
      setIsOnline(true);
      logger.log('[NetworkCheck] ⚠️ Assuming online due to check failure');
    }
  };

  useEffect(() => {
    logger.log('[Home] 🏠 HomeScreen mounted, initializing...');
    checkAuthentication();
    
    // Setup network monitoring
    logger.log('[Home] 🔧 Setting up network monitoring (checking every 10 seconds)');
    checkNetworkStatus();
    // Check network status every 10 seconds
    networkCheckInterval.current = setInterval(() => {
      logger.log('[NetworkCheck] ⏰ Periodic network check (every 10s)');
      checkNetworkStatus();
    }, 10000);
    
    // Setup app state listener for auto-sync on foreground
    logger.log('[Home] 🔧 Setting up AppState listener for foreground auto-sync');
    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      logger.log(`[AppState] 📱 App state changed: ${appState.current} → ${nextAppState}`);
      
      if (
        appState.current.match(/inactive|background/) &&
        nextAppState === 'active'
      ) {
        // App has come to the foreground
        logger.log('[AppState] 👁️ App came to foreground, checking network and syncing...');
        logger.log('[AppState] 📊 Current state - isAuthenticated:', isAuthenticated, ', pendingCount:', pendingCount, ', isOnline:', isOnline);
        
        // CRITICAL: Handle database lifecycle - prepare for reinitialization after background
        const queueManager = InspectionQueueManager.getInstance();
        queueManager.handleAppForeground();
        
        checkNetworkStatus();
        // Small delay to ensure network check completes
        setTimeout(() => {
          logger.log('[AppState] 🔍 Checking auto-sync conditions after network check...');
          if (isAuthenticated && pendingCount > 0 && isOnline && !syncing && !syncInProgress.current) {
            const timeSinceLastSync = Date.now() - lastSyncTime.current;
            logger.log(`[AppState] ⏱️ Time since last sync: ${timeSinceLastSync}ms`);
            
            if (timeSinceLastSync > 5000) {
              // CRITICAL: Final check before starting (prevents duplicate during slow sync)
              if (!syncInProgress.current && !syncing) {
                logger.log('[AppState] ✅ All conditions met, triggering auto-sync from foreground...');
                autoSync();
              } else {
                logger.log('[AppState] ⏸️ Sync already in progress, skipping (prevents duplicate during slow network)');
                logger.log('[AppState] 📊 Final check - syncInProgress:', syncInProgress.current, ', syncing:', syncing);
              }
            } else {
              logger.log(`[AppState] ⏸️ Auto-sync skipped - too soon since last sync (${timeSinceLastSync}ms < 5000ms)`);
            }
          } else {
            logger.log('[AppState] ⏸️ Auto-sync skipped - conditions not met or sync already in progress:', {
              isAuthenticated,
              pendingCount,
              isOnline,
              syncing,
              syncInProgress: syncInProgress.current
            });
            if (syncInProgress.current || syncing) {
              logger.log('[AppState] 🔒 Sync lock is active - prevents duplicate syncs during slow network');
            }
          }
        }, 1000);
      } else if (appState.current === 'active' && nextAppState.match(/inactive|background/)) {
        logger.log('[AppState] 📴 App went to background');
        // Close database connection when app goes to background
        // This prevents stale connections when native modules are unloaded
        const queueManager = InspectionQueueManager.getInstance();
        queueManager.handleAppBackground().catch((error) => {
          logger.warn('[AppState] Error closing database on background:', error);
        });
      }
      appState.current = nextAppState;
    });
    
    return () => {
      logger.log('[Home] 🧹 Cleaning up HomeScreen (removing listeners)');
      if (networkCheckInterval.current) {
        clearInterval(networkCheckInterval.current);
        logger.log('[Home] 🧹 Network check interval cleared');
      }
      subscription.remove();
      logger.log('[Home] 🧹 AppState listener removed');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      loadInspections();
    }
  }, [isAuthenticated]);

  // Auto-sync when network becomes available
  useEffect(() => {
    logger.log('[AutoSync] 🔄 useEffect triggered - checking auto-sync conditions');
    logger.log('[AutoSync] 📊 Current state:', {
      isAuthenticated,
      isOnline,
      pendingCount,
      syncing,
      syncInProgress: syncInProgress.current
    });
    
    if (isAuthenticated && isOnline && pendingCount > 0 && !syncing && !syncInProgress.current) {
      const timeSinceLastSync = Date.now() - lastSyncTime.current;
      logger.log(`[AutoSync] ⏱️ Time since last sync: ${timeSinceLastSync}ms`);
      
      // Only auto-sync if it's been at least 2 seconds since last sync attempt
      // This prevents race conditions when inspection is just saved
      if (timeSinceLastSync > 2000) {
        logger.log('[AutoSync] ✅ All conditions met, triggering auto-sync from useEffect...');
        // Small delay to ensure state is stable after inspection save
        setTimeout(() => {
          // CRITICAL: Double-check sync lock before starting (prevents duplicate syncs during slow network)
          if (!syncInProgress.current && !syncing && pendingCount > 0) {
            logger.log('[AutoSync] ✅ Final check passed - sync lock is free, starting auto-sync');
            autoSync();
          } else {
            logger.log('[AutoSync] ⏸️ Conditions changed or sync already in progress, skipping auto-sync');
            logger.log('[AutoSync] 📊 Final check state - syncInProgress:', syncInProgress.current, ', syncing:', syncing, ', pendingCount:', pendingCount);
          }
        }, 500);
      } else {
        logger.log(`[AutoSync] ⏸️ Auto-sync skipped - too soon since last sync (${timeSinceLastSync}ms < 2000ms)`);
      }
    } else {
      logger.log('[AutoSync] ⏸️ Auto-sync skipped - conditions not met:', {
        isAuthenticated,
        isOnline,
        pendingCount,
        syncing,
        syncInProgress: syncInProgress.current
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, isOnline, pendingCount, syncing]);

  // Handle Android back button when in WebView
  useEffect(() => {
    if (showWebView) {
      const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
        // Go back to home screen instead of exiting app
        setShowWebView(false);
        loadInspections();
        return true; // Prevent default back behavior (exit app)
      });

      return () => backHandler.remove();
    }
  }, [showWebView]);

  const checkAuthentication = async (retryCount = 0) => {
    const maxRetries = 3;
    try {
      logger.log('[Home] Checking authentication...');
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const authenticated = await authService.isAuthenticated();
      logger.log('[Home] Authentication status:', authenticated);
      setIsAuthenticated(authenticated);
      
      if (!authenticated) {
        router.replace('/login');
        return;
      }
    } catch (error: any) {
      logger.error('[Home] Auth check error:', error);
      if (retryCount < maxRetries) {
        logger.log(`[Home] Retrying auth check (${retryCount + 1}/${maxRetries})...`);
        await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1)));
        return checkAuthentication(retryCount + 1);
      }
      setIsAuthenticated(false);
      router.replace('/login');
    }
  };

  const loadInspections = async (retryCount = 0) => {
    const maxRetries = 3;
    try {
      // Use singleton instance - ensures database is initialized
      const queueManager = InspectionQueueManager.getInstance();
      
      // Ensure database is initialized first (creates tables if they don't exist)
      try {
        await queueManager.initialize();
      } catch (initError: any) {
        if (retryCount < maxRetries) {
          logger.log(`[Home] Database initialization failed, retrying... (${retryCount + 1}/${maxRetries})`);
          await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1)));
          return loadInspections(retryCount + 1);
        }
        throw initError;
      }
      
      // Use singleton's database connection (ensures consistency)
      let db: SQLite.SQLiteDatabase;
      try {
        db = await queueManager.getDatabaseConnection();
      } catch (dbError: any) {
        if (retryCount < maxRetries) {
          logger.log(`[Home] Database connection failed, retrying... (${retryCount + 1}/${maxRetries})`);
          await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1)));
          return loadInspections(retryCount + 1);
        }
        throw dbError;
      }
      
      const allInspections = await db.getAllAsync<InspectionItem>(
        'SELECT local_inspection_id, registration_number, session_type, client_name, created_at, synced, inspection_id FROM pending_inspections ORDER BY created_at DESC LIMIT 10'
      );
      
      setInspections(allInspections);
      
      const pending = allInspections.filter(i => i.synced === 0).length;
      const synced = allInspections.filter(i => i.synced === 1).length;
      setPendingCount(pending);
      setSyncedCount(synced);
    } catch (error: any) {
      logger.error('[Home] Error loading inspections:', error);
      if (retryCount < maxRetries) {
        logger.log(`[Home] Retrying loadInspections (${retryCount + 1}/${maxRetries})...`);
        await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1)));
        return loadInspections(retryCount + 1);
      }
      // Silently fail - don't show error to user, just keep existing data
    }
  };


  const onRefresh = async () => {
    logger.log('[Home] 🔄 Manual refresh triggered (pull-to-refresh)');
    setRefreshing(true);
    await loadInspections();
    // Note: Auto-sync will handle syncing automatically, no need to trigger it here
    setRefreshing(false);
    logger.log('[Home] ✅ Manual refresh completed - list updated');
  };

  const handleLogout = async () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            try {
              await authService.signOut();
              router.replace('/login');
            } catch (error: any) {
              logger.error('[Home] Logout error:', error);
              // Even if logout fails, redirect to login
              router.replace('/login');
            }
          },
        },
      ]
    );
  };

  if (isAuthenticated === null) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color="#6C63FF" />
      </View>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  if (showWebView) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" />
        <View style={styles.webViewHeader}>
          <View style={styles.webViewHeaderContent}>
          <TouchableOpacity
              style={styles.webViewBackButton}
              onPress={() => {
                setShowWebView(false);
                loadInspections(); // Refresh when coming back
              }}
          >
              <Text style={styles.webViewBackButtonText}>← Back</Text>
          </TouchableOpacity>
          </View>
        </View>
        <CarDamageAnalyzerWebView
          onInspectionSaved={async (localId: string) => {
            logger.log('[Home] Inspection saved:', localId);
            logger.log('[Home] Auto-sync will handle syncing this inspection automatically');
            // Just refresh the list - auto-sync will handle syncing
              await loadInspections();
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      
      {/* Compact Header */}
      <View style={styles.header}>
        <View style={styles.headerContent}>
          <View style={styles.headerLeft}>
            <Text style={styles.headerTitle}>Inspections</Text>
            <Text style={styles.headerSubtitle}>Manage your vehicle inspections</Text>
          </View>
          <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
            <Text style={styles.logoutText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#6C63FF" />
        }
      >
        {/* Stats Cards */}
        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{pendingCount}</Text>
            <Text style={styles.statLabel}>Pending</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{syncedCount}</Text>
            <Text style={styles.statLabel}>Synced</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{inspections.length}</Text>
            <Text style={styles.statLabel}>Total</Text>
          </View>
        </View>

        {/* Action Buttons */}
        <TouchableOpacity
          style={styles.gradientButton}
          onPress={() => setShowWebView(true)}
          activeOpacity={0.8}
        >
          <LinearGradient
            colors={['#6C63FF', '#8B7FF6']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.gradientButtonInner}
          >
            <Text style={styles.gradientButtonText}>Start Inspecting</Text>
          </LinearGradient>
        </TouchableOpacity>

        {/* Auto-sync status indicator */}
        {pendingCount > 0 && (
          <View style={styles.autoSyncStatus}>
            {syncing ? (
              <View style={styles.syncingIndicator}>
                <ActivityIndicator size="small" color="#6C63FF" />
                <Text style={styles.syncingText}>Syncing {pendingCount} inspection(s)...</Text>
              </View>
            ) : !isOnline ? (
              <View style={styles.offlineIndicator}>
                <Text style={styles.offlineText}>⚠️ Offline - Will sync when internet is available</Text>
              </View>
            ) : (
              <View style={styles.pendingIndicator}>
                <Text style={styles.pendingText}>📤 {pendingCount} inspection(s) pending sync</Text>
              </View>
            )}
          </View>
        )}

        {/* Inspections List */}
        <View style={styles.inspectionsSection}>
          <Text style={styles.sectionTitle}>Recent Inspections</Text>
          
          {inspections.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyStateText}>No inspections yet</Text>
              <Text style={styles.emptyStateSubtext}>Start by opening the Web View</Text>
            </View>
          ) : (
            inspections.map((inspection: InspectionItem) => {
              const inspectionDate = new Date(inspection.created_at);
              const timeString = inspectionDate.toLocaleTimeString('en-US', { 
                hour: 'numeric', 
                minute: '2-digit',
                hour12: true 
              });
              const dateString = inspectionDate.toLocaleDateString('en-US', {
                month: '2-digit',
                day: '2-digit',
                year: 'numeric'
              });
              
              return (
                <View key={inspection.local_inspection_id} style={styles.inspectionCard}>
                  <View style={styles.inspectionCardContent}>
                    <View style={styles.inspectionInfo}>
                      <View style={styles.inspectionHeaderRow}>
                        <Text style={styles.inspectionReg}>{capitalizeCarNumber(inspection.registration_number)}</Text>
                        <View style={styles.inspectionStatus}>
                          {inspection.synced === 1 ? (
                            <View style={[styles.statusBadge, styles.statusSynced]}>
                              <Text style={styles.statusText}>✓ Synced</Text>
                            </View>
                          ) : (
                            <View style={[styles.statusBadge, styles.statusPending]}>
                              <Text style={styles.statusText}>Pending</Text>
                            </View>
                          )}
                        </View>
                      </View>
                      <Text style={styles.inspectionSession}>
                        {inspection.session_type} • {dateString}
                      </Text>
                      <Text style={styles.inspectionTime}>{timeString}</Text>
                    </View>
                  </View>
                </View>
              );
            })
          )}
      </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F1419',
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    paddingTop: 50,
    paddingBottom: 16,
    paddingHorizontal: 20,
    backgroundColor: '#0F1419',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  headerContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerLeft: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#A0A0A0',
    fontWeight: '500',
  },
  logoutButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  logoutText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  webViewHeader: {
    paddingTop: 50,
    paddingBottom: 16,
    paddingHorizontal: 20,
    backgroundColor: '#0F1419',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  webViewHeaderContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  webViewBackButton: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  webViewBackButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  webViewHeaderTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
    gap: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  statNumber: {
    fontSize: 28,
    fontWeight: '700',
    color: '#6C63FF',
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    color: '#A0A0A0',
    fontWeight: '500',
  },
  gradientButton: {
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
    shadowColor: '#6C63FF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  gradientButtonInner: {
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradientButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  autoSyncStatus: {
    marginBottom: 16,
    borderRadius: 12,
    overflow: 'hidden',
  },
  syncingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(108, 99, 255, 0.15)',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(108, 99, 255, 0.3)',
  },
  syncingText: {
    color: '#6C63FF',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 8,
  },
  offlineIndicator: {
    backgroundColor: 'rgba(255, 152, 0, 0.15)',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 152, 0, 0.3)',
    alignItems: 'center',
  },
  offlineText: {
    color: '#FF9800',
    fontSize: 14,
    fontWeight: '600',
  },
  pendingIndicator: {
    backgroundColor: 'rgba(108, 99, 255, 0.1)',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(108, 99, 255, 0.2)',
    alignItems: 'center',
  },
  pendingText: {
    color: '#A0A0A0',
    fontSize: 14,
    fontWeight: '500',
  },
  inspectionsSection: {
    marginTop: 8,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 16,
  },
  emptyState: {
    padding: 40,
    alignItems: 'center',
  },
  emptyStateText: {
    fontSize: 16,
    color: '#A0A0A0',
    marginBottom: 8,
  },
  emptyStateSubtext: {
    fontSize: 14,
    color: '#666',
  },
  inspectionCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  inspectionCardContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  inspectionInfo: {
    flex: 1,
  },
  inspectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  inspectionReg: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    flex: 1,
  },
  inspectionSession: {
    fontSize: 13,
    color: '#A0A0A0',
    marginBottom: 4,
    fontWeight: '500',
  },
  inspectionTime: {
    fontSize: 14,
    color: '#A0A0A0',
    fontWeight: '500',
  },
  inspectionStatus: {
    marginLeft: 12,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  statusSynced: {
    backgroundColor: 'rgba(76, 175, 80, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(76, 175, 80, 0.5)',
  },
  statusPending: {
    backgroundColor: 'rgba(255, 152, 0, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255, 152, 0, 0.5)',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
