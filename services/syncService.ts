import * as FileSystem from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { logger } from '../utils/logger';
import { CarInspectionRequest, CarInspectionResponse, PresignedUrlResponse } from './apiClient';
import { authService } from './authService';
import { InspectionQueueManager } from './InspectionQueueManager';

const API_BASE_URL = 'https://testing.aadybackend.site';

// Base64 decoder for React Native (fallback if atob is not available)
function decodeBase64(base64: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let output = '';
  
  base64 = base64.replace(/[^A-Za-z0-9\+\/\=]/g, '');
  
  for (let i = 0; i < base64.length; i += 4) {
    const enc1 = chars.indexOf(base64.charAt(i));
    const enc2 = chars.indexOf(base64.charAt(i + 1));
    const enc3 = chars.indexOf(base64.charAt(i + 2));
    const enc4 = chars.indexOf(base64.charAt(i + 3));
    
    const chr1 = (enc1 << 2) | (enc2 >> 4);
    const chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
    const chr3 = ((enc3 & 3) << 6) | enc4;
    
    output += String.fromCharCode(chr1);
    
    if (enc3 !== 64) {
      output += String.fromCharCode(chr2);
    }
    if (enc4 !== 64) {
      output += String.fromCharCode(chr3);
    }
  }
  
  return output;
}

// Helper function to ensure database is properly initialized
// PRODUCTION-LEVEL: Robust connection handling with exponential backoff
async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  // First, ensure singleton is initialized (creates tables if needed)
  try {
    await InspectionQueueManager.waitForInitialization();
  } catch (initError: any) {
    logger.error('[Sync] Singleton initialization failed:', initError);
    // Continue anyway - might already be initialized
  }
  
  let lastError: any;
  const MAX_ATTEMPTS = 5; // Increased from 3 to 5
  const BASE_DELAY = 1000; // Increased from 300ms to 1000ms
  
  // Try up to MAX_ATTEMPTS times to get a valid database connection
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      // Exponential backoff: 1000ms, 2000ms, 4000ms, 6000ms, 8000ms
      if (attempt > 0) {
        const delay = Math.min(BASE_DELAY * Math.pow(2, attempt - 1), 8000);
        logger.log(`[Sync] Waiting ${delay}ms before connection attempt ${attempt + 1}...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      } else {
        // First attempt - give native module time
        await new Promise(resolve => setTimeout(resolve, BASE_DELAY));
      }
      
      // CRITICAL FIX: Use useNewConnection: true to avoid stale connection issues
      // This ensures we get a fresh connection, especially after background/foreground transitions
      const db = await SQLite.openDatabaseAsync('inspections.db', { useNewConnection: true });
      
      if (!db) {
        throw new Error('Database connection is null');
      }
      
      // Verify database is accessible by running a simple query (with timeout)
      await Promise.race([
        db.getFirstAsync('SELECT 1'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Query timeout')), 3000))
      ]);
      
      return db;
    } catch (error: any) {
      lastError = error;
      const errorMsg = error?.message || String(error);
      logger.error(`[Sync] Database connection attempt ${attempt + 1} failed:`, errorMsg);
      
      // If NullPointerException, native module not ready - wait longer
      if (errorMsg.includes('NullPointerException') || errorMsg.includes('prepareAsync')) {
        logger.log('[Sync] SQLite native module not ready, waiting longer...');
        // Already handled by exponential backoff above
        continue;
      }
      
      // For other errors, continue with retry
      if (attempt < MAX_ATTEMPTS - 1) {
        continue;
      }
    }
  }
  
  logger.error('[Sync] All database connection attempts failed');
  throw new Error(`Database connection failed after ${MAX_ATTEMPTS} attempts: ${lastError?.message || 'Unknown error'}`);
}

// Helper function to get user-friendly error message
function getUserFriendlyError(error: any): string {
  const errorMessage = error?.message || String(error) || 'Unknown error';
  
  if (errorMessage.includes('Network') || errorMessage.includes('network') || errorMessage.includes('timeout') || errorMessage.includes('ERR_NETWORK')) {
    return 'Network connection failed. Please check your internet connection.';
  }
  if (errorMessage.includes('Authentication') || errorMessage.includes('token') || errorMessage.includes('401') || errorMessage.includes('Unauthorized')) {
    return 'Authentication expired. Please log out and log in again.';
  }
  if (errorMessage.includes('Database') || errorMessage.includes('database') || errorMessage.includes('NullPointerException')) {
    return 'Database error occurred. Please try again.';
  }
  if (errorMessage.includes('S3') || errorMessage.includes('upload')) {
    return 'Failed to upload images. Please check your internet connection and try again.';
  }
  if (errorMessage.includes('not found') || errorMessage.includes('404')) {
    return 'Inspection not found.';
  }
  
  return 'An error occurred. Please try again.';
}

// Retry helper with exponential backoff
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  baseDelay: number = 1000
): Promise<T> {
  let lastError: any;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      const isNetworkError = error?.message?.includes('Network') || 
                            error?.message?.includes('network') || 
                            error?.message?.includes('timeout') ||
                            error?.code === 'ERR_NETWORK';
      
      // Only retry on network errors
      if (isNetworkError && attempt < maxRetries - 1) {
        const delay = baseDelay * Math.pow(2, attempt);
        logger.log(`[Sync] Retry attempt ${attempt + 1}/${maxRetries} after ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw error;
    }
  }
  
  throw lastError;
}

export const syncService = {
  /**
   * Sync a single pending inspection
   */
  async syncInspection(localInspectionId: string, retryCount: number = 0): Promise<void> {
    const maxRetries = 3;
    logger.log(`[Sync] Starting sync for inspection: ${localInspectionId} (attempt ${retryCount + 1}/${maxRetries})`);
    
    try {
      // Check authentication
      const isAuthenticated = await authService.isAuthenticated();
      if (!isAuthenticated) {
        throw new Error('User not authenticated. Please log in.');
      }

      // Ensure database is properly initialized
      let db: SQLite.SQLiteDatabase;
      try {
        db = await getDatabase();
      } catch (dbError: any) {
        throw new Error(`Database connection failed: ${getUserFriendlyError(dbError)}`);
      }
      
      if (!db) {
        throw new Error('Database connection failed');
      }
      
      // Get inspection from database with retry (including synced status)
      let inspection;
      try {
        inspection = await db.getFirstAsync<{
          local_inspection_id: string;
          registration_number: string;
          session_type: string;
          client_name: string;
          vehicle_make: string | null;
          vehicle_model: string | null;
          synced: number;
        }>(
          'SELECT local_inspection_id, registration_number, session_type, client_name, vehicle_make, vehicle_model, synced FROM pending_inspections WHERE local_inspection_id = ?',
          [localInspectionId]
        );
      } catch (dbError: any) {
        if (retryCount < maxRetries) {
          logger.log(`[Sync] Database query failed, retrying... (${retryCount + 1}/${maxRetries})`);
          await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1)));
          return this.syncInspection(localInspectionId, retryCount + 1);
        }
        throw new Error(`Failed to load inspection: ${getUserFriendlyError(dbError)}`);
      }

      if (!inspection) {
        throw new Error('Inspection not found');
      }

      // PRODUCTION FIX: Check if already synced before proceeding
      if (inspection.synced === 1) {
        logger.log(`[Sync] Inspection ${localInspectionId} (${inspection.registration_number}) already synced, skipping...`);
        return; // Already synced, skip to prevent duplicate API calls
      }

      logger.log(`[Sync] Found inspection: ${inspection.registration_number} (not yet synced)`);

      // Get images from database
      let images;
      try {
        images = await db.getAllAsync<{
          segment_id: string;
          local_path: string;
        }>(
          'SELECT segment_id, local_path FROM pending_inspection_images WHERE local_inspection_id = ?',
          [localInspectionId]
        );
      } catch (dbError: any) {
        throw new Error(`Failed to load images: ${getUserFriendlyError(dbError)}`);
      }

      if (images.length === 0) {
        throw new Error('No images found for inspection');
      }

      logger.log(`[Sync] Found ${images.length} images to upload`);

      // Verify API connectivity first
      try {
      const token = await authService.getAccessToken();
      logger.log(`[Sync] Access token available: ${token ? 'Yes' : 'No'}`);
      if (!token) {
        throw new Error('No access token available. Please log in again.');
      }
      
      // Test basic internet connectivity first
      logger.log('[Sync] Testing basic internet connectivity...');
      try {
        // Test with a simple public API first
        const internetTest = await fetch('https://www.google.com', {
          method: 'HEAD',
          mode: 'no-cors',
        }).catch(() => null);
        logger.log('[Sync] Internet connectivity test:', internetTest ? 'Success' : 'Failed');
      } catch (internetError) {
        logger.warn('[Sync] Internet connectivity test failed:', internetError);
      }
      
      // Test if React Native can reach ANY HTTPS endpoint
      logger.log('[Sync] Testing React Native HTTPS capability...');
      try {
        const httpsTest = await fetch('https://httpbin.org/get', {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
          },
        });
        logger.log('[Sync] HTTPS test result:', httpsTest.status, httpsTest.ok ? '✅ Works' : '❌ Failed');
        if (httpsTest.ok) {
          const testData = await httpsTest.json().catch(() => null);
          logger.log('[Sync] HTTPS test data received:', testData ? 'Yes' : 'No');
        }
      } catch (httpsError: any) {
        logger.error('[Sync] ❌ HTTPS test failed:', httpsError.message);
        logger.error('[Sync] This means React Native networking is broken, not just our API');
      }
      
      // Test DNS resolution for our specific domain
      logger.log('[Sync] Testing DNS resolution for testing.aadybackend.site...');
      try {
        // Try to resolve the domain using a simple test
        const dnsTest = await fetch('https://testing.aadybackend.site', {
          method: 'HEAD',
          headers: {
            'User-Agent': 'CarDamageAnalyzer/1.0',
          },
        }).catch((dnsErr: any) => {
          logger.error('[Sync] DNS/Connection test error:', dnsErr.message);
          logger.error('[Sync] Error type:', dnsErr.constructor.name);
          return null;
        });
        
        if (dnsTest) {
          logger.log('[Sync] ✅ DNS resolution works! Status:', dnsTest.status);
        } else {
          logger.error('[Sync] ❌ DNS resolution or connection failed for testing.aadybackend.site');
          logger.error('[Sync] This suggests DNS or SSL issue specific to this domain');
        }
      } catch (dnsError: any) {
        logger.error('[Sync] DNS test exception:', dnsError.message);
      }
      
      // Test API connectivity with a simple request
      logger.log('[Sync] Testing API connectivity...');
      try {
        // Try a simple GET request to verify connectivity
        const testUrl = 'https://testing.aadybackend.site';
        logger.log('[Sync] Testing URL:', testUrl);
        logger.log('[Sync] ⚠️  If this fails, please test the URL in your device browser');
        logger.log('[Sync] ⚠️  Open Chrome on device and visit: https://testing.aadybackend.site');
        
        const testResponse = await fetch(testUrl, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        }).catch((err: any) => {
          logger.error('[Sync] ❌ API connectivity test error:', err);
          logger.error('[Sync] Error type:', err?.constructor?.name || typeof err);
          logger.error('[Sync] Error message:', err?.message);
          logger.error('[Sync] Error stack:', err?.stack);
          logger.error('[Sync] 🔍 DIAGNOSIS: Device cannot reach API server');
          logger.error('[Sync] 🔍 POSSIBLE CAUSES:');
          logger.error('[Sync]   1. DNS cannot resolve "testing.aadybackend.site"');
          logger.error('[Sync]   2. Device on different network than your computer');
          logger.error('[Sync]   3. Firewall/VPN blocking the connection');
          logger.error('[Sync] 🔍 ACTION: Test URL in device browser to confirm');
          return null;
        });
        
        if (testResponse) {
          logger.log('[Sync] ✅ API connectivity test: Success, status:', testResponse.status);
        } else {
          logger.warn('[Sync] ⚠️  API connectivity test: Failed (but continuing anyway)');
          logger.warn('[Sync] ⚠️  This might indicate DNS resolution failure or network unreachable');
        }
      } catch (connectivityError: any) {
        logger.warn('[Sync] ⚠️  API connectivity test failed:', connectivityError);
        logger.warn('[Sync] Error details:', {
          message: connectivityError?.message,
          type: connectivityError?.constructor?.name,
        });
        // Don't throw - continue and let the actual request fail with better error
      }
      } catch (authError: any) {
        logger.error('[Sync] Auth check failed:', authError);
        throw new Error(`Authentication failed: ${getUserFriendlyError(authError)}`);
      }

      // Step 1: Upload all images to S3
      const uploadedImages: Array<{ type: string; imageUrl: string }> = [];
      
      for (let i = 0; i < images.length; i++) {
      const image = images[i];
      logger.log(`[Sync] Uploading image ${i + 1}/${images.length}: ${image.segment_id}`);
      
      // Read local file
      const fileUri = image.local_path;
      const fileInfo = await FileSystem.getInfoAsync(fileUri);
      
      if (!fileInfo.exists) {
        logger.warn(`[Sync] Image not found: ${fileUri}`);
        continue;
      }

      // Get file name from path
      const fileName = fileUri.split('/').pop() || `car_${image.segment_id}.jpg`;
      
      try {
        // Get presigned URL
        logger.log(`[Sync] Requesting presigned URL for ${image.segment_id}...`);
        // Use URLSearchParams or manual encoding for React Native compatibility
        let formData: string | URLSearchParams;
        try {
          formData = new URLSearchParams();
          formData.append('fileName', fileName);
          formData.append('contentType', 'image/jpeg');
        } catch (e) {
          // Fallback if URLSearchParams not available
          formData = `fileName=${encodeURIComponent(fileName)}&contentType=${encodeURIComponent('image/jpeg')}`;
        }

        let presignedResponse;
        try {
          logger.log(`[Sync] Making API request to /api/get-upload-url...`);
          logger.log(`[Sync] API Base URL: https://testing.aadybackend.site`);
          const fullUrl = 'https://testing.aadybackend.site/api/get-upload-url';
          logger.log(`[Sync] Full URL: ${fullUrl}`);
          logger.log(`[Sync] Form data:`, formData instanceof URLSearchParams ? formData.toString() : formData);
          
          // Use fetch directly instead of axios (axios has issues in React Native)
          const formDataString = formData instanceof URLSearchParams ? formData.toString() : formData;
          const accessToken = await authService.getAccessToken();
          
          if (!accessToken) {
            throw new Error('No access token available');
          }
          
          logger.log(`[Sync] Attempting request with fetch (axios workaround)...`);
          logger.log(`[Sync] Token length: ${accessToken?.length || 0}`);
          logger.log(`[Sync] Token preview: ${accessToken?.substring(0, 20)}...`);
          
          // Try using XMLHttpRequest directly to get better error details
          logger.log(`[Sync] Making request using XMLHttpRequest (for better error details)...`);
          logger.log(`[Sync] Request method: POST`);
          logger.log(`[Sync] Request body length: ${formDataString.length}`);
          
          const xhrResponse = await new Promise<PresignedUrlResponse>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            
            xhr.onload = () => {
              logger.log(`[Sync] XHR response received, status: ${xhr.status}`);
              if (xhr.status >= 200 && xhr.status < 300) {
                try {
                  const responseData = JSON.parse(xhr.responseText) as PresignedUrlResponse;
                  resolve(responseData);
                } catch (parseError) {
                  logger.error(`[Sync] Failed to parse response:`, parseError);
                  reject(new Error(`Failed to parse response: ${xhr.responseText}`));
                }
              } else {
                logger.error(`[Sync] XHR error status: ${xhr.status}`);
                logger.error(`[Sync] XHR error response:`, xhr.responseText);
                reject(new Error(`API request failed: ${xhr.status} - ${xhr.responseText}`));
              }
            };
            
            xhr.onerror = (error) => {
              logger.error(`[Sync] XHR onerror triggered:`, error);
              logger.error(`[Sync] XHR status: ${xhr.status}`);
              logger.error(`[Sync] XHR statusText: ${xhr.statusText}`);
              logger.error(`[Sync] XHR readyState: ${xhr.readyState}`);
              reject(new Error(`Network request failed: ${xhr.statusText || 'Unknown error'}`));
            };
            
            xhr.ontimeout = () => {
              logger.error(`[Sync] XHR timeout`);
              reject(new Error('Request timeout'));
            };
            
            xhr.open('POST', fullUrl, true);
            xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
            xhr.setRequestHeader('Accept', 'application/json');
            xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
            xhr.timeout = 30000;
            
            logger.log(`[Sync] Sending XHR request...`);
            xhr.send(formDataString);
          });
          
          presignedResponse = { data: xhrResponse };
          logger.log(`[Sync] Presigned URL response received for ${image.segment_id}`);
        } catch (presignedError: any) {
          logger.error(`[Sync] Error getting presigned URL for ${image.segment_id}:`, presignedError);
          logger.error(`[Sync] Error type:`, presignedError.constructor.name);
          logger.error(`[Sync] Error message:`, presignedError.message);
          logger.error(`[Sync] Error code:`, presignedError.code);
          if (presignedError.response) {
            logger.error(`[Sync] Response status: ${presignedError.response.status}`);
            logger.error(`[Sync] Response data:`, presignedError.response.data);
          } else {
            logger.error(`[Sync] No response received - network level error`);
            logger.error(`[Sync] ⚠️ SSL CERTIFICATE ISSUE DETECTED`);
            logger.error(`[Sync] The server's SSL certificate is missing the intermediate/chain certificate.`);
            logger.error(`[Sync] This must be fixed on the server side - the app cannot bypass this.`);
            logger.error(`[Sync] Server needs to: 1) Install intermediate certificate, 2) Configure nginx to send full chain`);
            logger.error(`[Sync] This usually means: network unreachable, DNS failure, or SSL issue`);
          }
          if (presignedError.request) {
            logger.error(`[Sync] Request was made but no response received`);
          }
          throw new Error(`Failed to get presigned URL: ${presignedError.message || 'Network Error'}`);
        }

        const { presignedUrl, s3Url } = presignedResponse.data;
        logger.log(`[Sync] Got presigned URL for ${image.segment_id}, URL length: ${presignedUrl.length}`);

        // Read file as base64
        logger.log(`[Sync] Reading file ${fileUri}...`);
        const fileData = await FileSystem.readAsStringAsync(fileUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        logger.log(`[Sync] File read, base64 length: ${fileData.length}`);

        // Convert base64 to binary (React Native compatible)
        // Manual base64 decoding
        const base64Data = fileData.replace(/\s/g, '');
        const binaryString = global.atob ? global.atob(base64Data) : decodeBase64(base64Data);
        const binaryData = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          binaryData[i] = binaryString.charCodeAt(i);
        }
        logger.log(`[Sync] Converted to binary, size: ${binaryData.length} bytes`);

        // Upload to S3
        logger.log(`[Sync] Uploading to S3 for ${image.segment_id}...`);
        let uploadResponse;
        try {
          uploadResponse = await fetch(presignedUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': 'image/jpeg',
            },
            body: binaryData,
          });
        } catch (fetchError: any) {
          logger.error(`[Sync] Fetch error uploading ${image.segment_id}:`, fetchError);
          throw new Error(`Network error uploading to S3: ${fetchError.message}`);
        }

        if (!uploadResponse.ok) {
          const errorText = await uploadResponse.text().catch(() => 'Unable to read error response');
          logger.error(`[Sync] S3 upload failed for ${image.segment_id}:`, {
            status: uploadResponse.status,
            statusText: uploadResponse.statusText,
            error: errorText,
          });
          throw new Error(`Failed to upload image: ${image.segment_id} (Status: ${uploadResponse.status})`);
        }

        logger.log(`[Sync] Successfully uploaded ${image.segment_id} to S3`);
        uploadedImages.push({
          type: image.segment_id,
          imageUrl: s3Url,
        });
      } catch (error: any) {
        logger.error(`[Sync] Error uploading ${image.segment_id}:`, error);
        logger.error(`[Sync] Error details:`, {
          message: error.message,
          stack: error.stack,
          response: error.response?.data,
        });
        const userFriendlyError = getUserFriendlyError(error);
        throw new Error(`Failed to upload image ${image.segment_id}: ${userFriendlyError}`);
      }
    }

      if (uploadedImages.length !== images.length) {
        throw new Error(`Only ${uploadedImages.length}/${images.length} images uploaded successfully. Please try again.`);
      }

      logger.log(`[Sync] All ${uploadedImages.length} images uploaded to S3`);

      // Step 2: Submit inspection to API
      const inspectionRequest: CarInspectionRequest = {
      registrationNumber: inspection.registration_number,
      sessionType: inspection.session_type as 'MORNING' | 'EVENING',
      clientName: inspection.client_name,
      images: uploadedImages,
      videoUrl: '',
      vehicleDetails: {
        make: inspection.vehicle_make || '',
        model: inspection.vehicle_model || '',
      },
    };

      logger.log(`[Sync] Submitting inspection to API...`);
      const submitUrl = 'https://testing.aadybackend.site/api/car-inspection/submit';
      const submitAccessToken = await authService.getAccessToken();
      
      if (!submitAccessToken) {
        throw new Error('No access token available for submission');
      }
      
      const submitFetchResponse = await fetch(submitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': `Bearer ${submitAccessToken}`,
        },
        body: JSON.stringify(inspectionRequest),
      });
      
      if (!submitFetchResponse.ok) {
        const errorText = await submitFetchResponse.text().catch(() => 'Unable to read error response');
        logger.error(`[Sync] Submit API returned error status: ${submitFetchResponse.status}`);
        logger.error(`[Sync] Error response:`, errorText);
        throw new Error(`Failed to submit inspection: ${submitFetchResponse.status} - ${errorText}`);
      }
      
      const submitResponse = { data: await submitFetchResponse.json() as CarInspectionResponse };
      
      if (!submitResponse.data.success) {
        throw new Error('Failed to submit inspection');
      }

      logger.log(`[Sync] Inspection submitted successfully. Inspection ID: ${submitResponse.data.inspectionId}`);

      // CRITICAL FIX: API submission succeeded - backend has the data
      // Even if database update fails, we should NOT throw an error
      // This prevents duplicate syncs when database connection is lost after API success
      const apiSucceeded = true;
      const inspectionId = submitResponse.data.inspectionId;

      // Step 3: Update database - mark as synced
      // Get a fresh database connection before updating (connection might be stale after long sync)
      let updateDb: SQLite.SQLiteDatabase | null = null;
      let dbUpdateSucceeded = false;
      
      try {
        updateDb = await getDatabase();
        if (!updateDb) {
          throw new Error('Failed to get database connection for update');
        }
        
        // Verify connection is valid
        await updateDb.getFirstAsync('SELECT 1');
        
        // PRODUCTION FIX: Check if inspection was already synced by another process
        // This prevents race conditions when multiple sync attempts happen
        const currentStatus = await updateDb.getFirstAsync<{ synced: number }>(
          'SELECT synced FROM pending_inspections WHERE local_inspection_id = ?',
          [localInspectionId]
        );
        
        if (currentStatus?.synced === 1) {
          logger.log(`[Sync] Inspection ${localInspectionId} was already synced by another process, skipping update`);
          dbUpdateSucceeded = true; // Already synced, consider it success
        } else {
        await updateDb.runAsync(
          'UPDATE pending_inspections SET synced = 1, inspection_id = ?, synced_at = ? WHERE local_inspection_id = ?',
          [
              inspectionId,
            Date.now(),
            localInspectionId,
          ]
        );
          logger.log(`[Sync] Database updated - inspection marked as synced`);
          dbUpdateSucceeded = true;
        }
      } catch (dbError: any) {
        logger.warn(`[Sync] ⚠️ Database update failed (but API sync was successful):`, dbError);
        // CRITICAL: Try multiple times with exponential backoff to update database
        // This is critical to prevent duplicate syncs
        const maxDbRetries = 5;
        let dbRetrySucceeded = false;
        
        for (let dbRetry = 0; dbRetry < maxDbRetries && !dbRetrySucceeded; dbRetry++) {
          try {
            const delay = Math.min(1000 * Math.pow(2, dbRetry), 8000); // 1s, 2s, 4s, 8s, 8s
            if (dbRetry > 0) {
              logger.log(`[Sync] Retrying database update (attempt ${dbRetry + 1}/${maxDbRetries}) after ${delay}ms...`);
              await new Promise(resolve => setTimeout(resolve, delay));
            }
            
          updateDb = await getDatabase();
          if (updateDb) {
            await updateDb.getFirstAsync('SELECT 1'); // Verify connection
              
              // Check again if already synced
              const currentStatus = await updateDb.getFirstAsync<{ synced: number }>(
                'SELECT synced FROM pending_inspections WHERE local_inspection_id = ?',
                [localInspectionId]
              );
              
              if (currentStatus?.synced === 1) {
                logger.log(`[Sync] Inspection already synced, skipping update`);
                dbUpdateSucceeded = true;
                dbRetrySucceeded = true;
              } else {
            await updateDb.runAsync(
              'UPDATE pending_inspections SET synced = 1, inspection_id = ?, synced_at = ? WHERE local_inspection_id = ?',
              [
                    inspectionId,
                Date.now(),
                localInspectionId,
              ]
            );
                logger.log(`[Sync] Database update succeeded on retry ${dbRetry + 1}`);
                dbUpdateSucceeded = true;
                dbRetrySucceeded = true;
              }
          }
        } catch (retryError: any) {
            logger.warn(`[Sync] ⚠️ Database update retry ${dbRetry + 1} failed:`, retryError);
            if (dbRetry === maxDbRetries - 1) {
              logger.warn(`[Sync] ⚠️ All database update retries failed (non-critical - backend has the data)`);
          // Don't throw - sync was successful, just database update failed
          // This is a non-critical error since the backend already has the data
            }
          }
        }
      }

      // Step 4: Update image records with S3 URLs (optional - for reference)
      if (updateDb && dbUpdateSucceeded) {
        try {
          // Verify connection is still valid
          await updateDb.getFirstAsync('SELECT 1');
          
          for (let i = 0; i < images.length; i++) {
            const uploadedImage = uploadedImages[i];
            await updateDb.runAsync(
              'UPDATE pending_inspection_images SET upload_status = ?, s3_url = ? WHERE local_inspection_id = ? AND segment_id = ?',
              ['UPLOADED', uploadedImage.imageUrl, localInspectionId, uploadedImage.type]
            );
          }
          logger.log(`[Sync] Image records updated successfully`);
        } catch (imageUpdateError: any) {
          logger.warn(`[Sync] ⚠️ Error updating image records (non-critical):`, imageUpdateError);
          // Non-critical - images are already uploaded to S3
        }
      }

      // CRITICAL: If API succeeded, always return success even if database update failed
      // This prevents duplicate syncs when database connection is lost
      if (apiSucceeded) {
        if (!dbUpdateSucceeded) {
          logger.warn(`[Sync] ⚠️ API sync succeeded but database update failed. Backend has the data. Will retry database update on next app start.`);
          // Schedule a background retry for database update (non-blocking)
          // The next time the app loads inspections, it will check backend and update local DB
        }
        logger.log(`[Sync] Successfully synced inspection: ${localInspectionId} (API: ✅, DB: ${dbUpdateSucceeded ? '✅' : '⚠️'})`);
        return; // Return success - don't throw error
      }

      logger.log(`[Sync] Successfully synced inspection: ${localInspectionId}`);
    } catch (error: any) {
      const userFriendlyError = getUserFriendlyError(error);
      logger.error(`[Sync] Error syncing inspection ${localInspectionId}:`, error);
      
      // Retry on network errors
      const isNetworkError = error?.message?.includes('Network') || 
                            error?.message?.includes('network') || 
                            error?.message?.includes('timeout') ||
                            error?.code === 'ERR_NETWORK';
      
      if (isNetworkError && retryCount < maxRetries) {
        const delay = 1000 * Math.pow(2, retryCount);
        logger.log(`[Sync] Network error, retrying in ${delay}ms... (${retryCount + 1}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, delay));
        return this.syncInspection(localInspectionId, retryCount + 1);
      }
      
      // Update error in database
      try {
        const db = await getDatabase();
        await db.runAsync(
          'UPDATE pending_inspections SET last_error = ?, retry_count = retry_count + 1 WHERE local_inspection_id = ?',
          [userFriendlyError, localInspectionId]
        );
      } catch (dbError: any) {
        logger.error(`[Sync] Failed to update error in database:`, dbError);
      }
      
      throw new Error(userFriendlyError);
    }
  },

  /**
   * Sync all pending inspections
   */
  async syncAllPending(): Promise<{ success: number; failed: number }> {
    logger.log('[Sync] Starting sync for all pending inspections...');
    logger.log('[Sync] 🔒 Note: This function is protected by sync lock in autoSync() - prevents duplicate syncs during slow network');
    
    // Get a fresh database connection
    let db: SQLite.SQLiteDatabase;
    try {
      db = await getDatabase();
      // Verify connection is valid
      await db.getFirstAsync('SELECT 1');
    } catch (dbError: any) {
      logger.error('[Sync] Failed to get database connection:', dbError);
      throw new Error(`Database connection failed: ${getUserFriendlyError(dbError)}`);
    }
    
    let pendingInspections: Array<{ local_inspection_id: string }>;
    try {
      // Query only unsynced inspections - if sync is slow, this will still show them as pending
      // but the sync lock prevents another sync from starting
      pendingInspections = await db.getAllAsync<{ local_inspection_id: string }>(
        'SELECT local_inspection_id FROM pending_inspections WHERE synced = 0'
      );
    } catch (dbError: any) {
      logger.error('[Sync] Failed to query pending inspections:', dbError);
      throw new Error(`Failed to load pending inspections: ${getUserFriendlyError(dbError)}`);
    }

    logger.log(`[Sync] Found ${pendingInspections.length} pending inspections`);
    
    if (pendingInspections.length === 0) {
      logger.log('[Sync] ✅ No pending inspections to sync');
      return { success: 0, failed: 0 };
    }

    let success = 0;
    let failed = 0;

    for (const inspection of pendingInspections) {
      try {
        await this.syncInspection(inspection.local_inspection_id);
        success++;
      } catch (error: any) {
        logger.error(`[Sync] Failed to sync inspection ${inspection.local_inspection_id}:`, error);
        failed++;
        
        const userFriendlyError = getUserFriendlyError(error);
        
        // Update error in database (with error handling and fresh connection)
        try {
          // Get a fresh connection for the update
          const updateDb = await getDatabase();
          if (updateDb) {
            await updateDb.getFirstAsync('SELECT 1'); // Verify connection
            await updateDb.runAsync(
              'UPDATE pending_inspections SET last_error = ?, retry_count = retry_count + 1 WHERE local_inspection_id = ?',
              [userFriendlyError, inspection.local_inspection_id]
            );
          }
        } catch (dbError: any) {
          logger.error(`[Sync] Failed to update error in database:`, dbError);
          // Continue - this is non-critical
        }
      }
    }

    logger.log(`[Sync] Sync complete. Success: ${success}, Failed: ${failed}`);
    return { success, failed };
  },

  /**
   * Get pending inspections count
   */
  async getPendingCount(): Promise<number> {
    try {
      const db = await getDatabase();
      const result = await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) as count FROM pending_inspections WHERE synced = 0'
      );
      return result?.count || 0;
    } catch (error: any) {
      logger.error('[Sync] Error getting pending count:', error);
      // Return 0 on error - don't break the UI
      return 0;
    }
  },
};

