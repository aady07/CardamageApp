import * as FileSystem from 'expo-file-system';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { WebView } from 'react-native-webview';
import { authService } from '../services/authService';
import { ImageStorageService } from '../services/ImageStorageService';
import { InspectionQueueManager } from '../services/InspectionQueueManager';
import { logger } from '../utils/logger';

interface CarDamageAnalyzerWebViewProps {
  onInspectionSaved?: (localInspectionId: string) => void;
}

// Helper function to decode base64 (for React Native compatibility)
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

// Helper function to upload image to S3 and call queue-image API
async function uploadImageAndQueue(
  base64Data: string,
  carNumber: string,
  imageType: string,
  clientName: string = 'REFUX'
): Promise<{ inspectionId: number }> {
  try {
    logger.log(`[QueueImage] Starting upload for ${imageType}, car: ${carNumber}`);
    
    // Get presigned URL
    const fileName = `car_${carNumber}_${imageType}_${Date.now()}.jpg`;
    let formData: string | URLSearchParams;
    try {
      formData = new URLSearchParams();
      formData.append('fileName', fileName);
      formData.append('contentType', 'image/jpeg');
    } catch (e) {
      formData = `fileName=${encodeURIComponent(fileName)}&contentType=${encodeURIComponent('image/jpeg')}`;
    }

    const formDataString = formData instanceof URLSearchParams ? formData.toString() : formData;
    const accessToken = await authService.getAccessToken();
    
    if (!accessToken) {
      throw new Error('No access token available');
    }

    // Get presigned URL using XMLHttpRequest
    const presignedResponse = await new Promise<{ presignedUrl: string; s3Url: string }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const responseData = JSON.parse(xhr.responseText);
            resolve(responseData);
          } catch (parseError) {
            reject(new Error(`Failed to parse response: ${xhr.responseText}`));
          }
        } else {
          reject(new Error(`API request failed: ${xhr.status} - ${xhr.responseText}`));
        }
      };
      
      xhr.onerror = () => {
        reject(new Error(`Network request failed: ${xhr.statusText || 'Unknown error'}`));
      };
      
      xhr.ontimeout = () => {
        reject(new Error('Request timeout'));
      };
      
      xhr.open('POST', 'https://testing.aadybackend.site/api/get-upload-url', true);
      xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded');
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
      xhr.timeout = 30000;
      xhr.send(formDataString);
    });

    const { presignedUrl, s3Url } = presignedResponse;
    logger.log(`[QueueImage] Got presigned URL for ${imageType}`);

    // Convert base64 to binary
    const base64 = base64Data.startsWith('data:') 
      ? base64Data.split(',')[1] 
      : base64Data;
    const base64DataClean = base64.replace(/\s/g, '');
    const binaryString = global.atob ? global.atob(base64DataClean) : decodeBase64(base64DataClean);
    const binaryData = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      binaryData[i] = binaryString.charCodeAt(i);
    }

    // Upload to S3
    logger.log(`[QueueImage] Uploading to S3 for ${imageType}...`);
    const uploadResponse = await fetch(presignedUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'image/jpeg',
      },
      body: binaryData,
    });

    if (!uploadResponse.ok) {
      const errorText = await uploadResponse.text().catch(() => 'Unable to read error response');
      throw new Error(`Failed to upload image: ${imageType} (Status: ${uploadResponse.status})`);
    }

    logger.log(`[QueueImage] Successfully uploaded ${imageType} to S3: ${s3Url}`);

    // Call queue-image API
    logger.log(`[QueueImage] Calling queue-image API for ${imageType}...`);
    const requestBody = JSON.stringify({
      carNumber,
      imageUrl: s3Url,
      imageType,
      clientName,
    });
    
    const queueResponse = await fetch('https://testing.aadybackend.site/api/manual-inspection/queue-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: requestBody,
    });

    if (!queueResponse.ok) {
      const errorText = await queueResponse.text().catch(() => 'Unable to read error response');
      throw new Error(`Queue API request failed: ${queueResponse.status} - ${errorText}`);
    }

    const queueResponseData = await queueResponse.json();
    logger.log(`[QueueImage] Successfully queued ${imageType}`, queueResponseData);
    
    // Return inspectionId from response
    if (queueResponseData.inspectionId) {
      return { inspectionId: queueResponseData.inspectionId };
    }
    throw new Error('No inspectionId in response');
  } catch (error: any) {
    logger.error(`[QueueImage] Error processing ${imageType}:`, error);
    throw error;
  }
}

export const CarDamageAnalyzerWebView: React.FC<CarDamageAnalyzerWebViewProps> = ({
  onInspectionSaved,
}) => {
  const webViewRef = useRef<WebView>(null);
  const imageStorage = useRef(new ImageStorageService());
  // Use singleton instance - ensures single database connection across app
  const queueManager = useRef(InspectionQueueManager.getInstance());
  
  // Track status of all 14 image queue calls
  const imageQueueStatusRef = useRef<{
    total: number;
    completed: number;
    failed: number;
    inProgress: Set<string>;
  }>({
    total: 14,
    completed: 0,
    failed: 0,
    inProgress: new Set(),
  });

  // Track completed inspections: carNumber -> { inspectionId, allQueued }
  const completedInspectionsRef = useRef<Map<string, { inspectionId: number; allQueued: boolean }>>(new Map());
  
  const [imageQueueStatus, setImageQueueStatus] = useState<{
    total: number;
    completed: number;
    failed: number;
    inProgress: string[];
  }>({
    total: 14,
    completed: 0,
    failed: 0,
    inProgress: [],
  });

  useEffect(() => {
    // Initialize database when WebView mounts
    queueManager.current.initialize().catch((error) => {
      logger.error('❌ WebView: Database initialization failed:', error);
    });
    
    // Reset queue status when component mounts (new inspection session)
    imageQueueStatusRef.current = {
      total: 14,
      completed: 0,
      failed: 0,
      inProgress: new Set(),
    };
    setImageQueueStatus({
      total: 14,
      completed: 0,
      failed: 0,
      inProgress: [],
    });
  }, []);

  // Inject JavaScript to set up bridges
  const injectedJavaScript = `
    (function() {
      // Initialize message handlers storage
      window.messageHandlers = window.messageHandlers || {};
      
      // Function to handle messages from React Native
      function handleReactNativeMessage(data) {
        try {
          const parsedData = typeof data === 'string' ? JSON.parse(data) : data;
          
          if (parsedData.messageId && window.messageHandlers[parsedData.messageId]) {
            const handler = window.messageHandlers[parsedData.messageId];
            delete window.messageHandlers[parsedData.messageId];
            
            if (parsedData.success !== false) {
              if (handler.resolve) {
                handler.resolve(parsedData.path || parsedData.localInspectionId || parsedData.status);
              }
            } else {
              if (handler.reject) {
                handler.reject(new Error(parsedData.error || 'Unknown error'));
              }
            }
          }
        } catch (error) {
          logger.error('Error handling message:', error);
        }
      }
      
      // Set up message listeners for responses from React Native
      // React Native WebView uses document.addEventListener for messages
      if (document.addEventListener) {
        document.addEventListener('message', function(event) {
          handleReactNativeMessage(event.data);
        });
      }
      
      // Also listen on window (for compatibility)
      window.addEventListener('message', function(event) {
        handleReactNativeMessage(event.data);
      });
      
      // Expose handler for direct calls from React Native via injectJavaScript
      window.handleReactNativeMessage = handleReactNativeMessage;
      
      // Image Storage Bridge
      window.AndroidImageStore = {
        saveImage: function(fileName, base64Data, contentType) {
          return new Promise((resolve, reject) => {
            const messageId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
            window.messageHandlers[messageId] = { resolve, reject };
            
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'saveImage',
                messageId,
                fileName,
                base64Data,
                contentType
              }));
            } else {
              reject(new Error('ReactNativeWebView not available'));
            }
          });
        }
      };

      // Inspection Bridge
      window.AndroidBridge = {
        savePendingInspection: function(inspectionDataJson) {
          return new Promise((resolve, reject) => {
            const messageId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
            window.messageHandlers[messageId] = { resolve, reject };
            
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'savePendingInspection',
                messageId,
                inspectionDataJson
              }));
            } else {
              reject(new Error('ReactNativeWebView not available'));
            }
          });
        },
        
        getInspectionStatus: function(localInspectionId) {
          return new Promise((resolve, reject) => {
            const messageId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
            window.messageHandlers[messageId] = { resolve, reject };
            
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'getInspectionStatus',
                messageId,
                localInspectionId
              }));
            } else {
              reject(new Error('ReactNativeWebView not available'));
            }
          });
        },
        
        triggerSync: function() {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'triggerSync'
            }));
          }
        },
        
        queueImage: function(carNumber, base64Data, imageType) {
          return new Promise((resolve, reject) => {
            const messageId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
            window.messageHandlers[messageId] = { resolve, reject };
            
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'queueImage',
                messageId,
                carNumber,
                base64Data,
                imageType
              }));
            } else {
              reject(new Error('ReactNativeWebView not available'));
            }
          });
        },
        
        getQueueStatus: function() {
          return new Promise((resolve, reject) => {
            const messageId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
            window.messageHandlers[messageId] = { resolve, reject };
            
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'getQueueStatus',
                messageId
              }));
            } else {
              reject(new Error('ReactNativeWebView not available'));
            }
          });
        },
        
        resetQueue: function() {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'resetQueue'
            }));
          }
        }
      };
      
      logger.log('Bridges initialized');
    })();
    true; // Required for iOS
  `;

      const handleMessage = async (event: any) => {
        try {
          const message = JSON.parse(event.nativeEvent.data);
          const { messageId, type } = message;
          
          // Handle console messages from WebView
          if (type === 'console') {
            const level = message.level || 'log';
            const msg = message.message || '';
            // Always log console messages - they're critical for debugging
            if (level === 'error') {
              logger.error('🌐🌐🌐 WebView Console ERROR:', msg);
            } else if (level === 'warn') {
              logger.warn('🌐🌐 WebView Console WARN:', msg);
            } else {
              logger.log('🌐 WebView Console LOG:', msg);
            }
            return; // Don't process console messages as bridge messages
          }

      switch (type) {
        case 'saveImage': {
          try {
            logger.log('📸 Received saveImage request:', {
              fileName: message.fileName,
              contentType: message.contentType,
              dataLength: message.base64Data?.length || 0,
            });
            
            const path = await imageStorage.current.saveImage(
              message.fileName,
              message.base64Data,
              message.contentType
            );
            
            logger.log('✅ Image saved successfully:', path);
            
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'saveImageResponse',
                messageId,
                success: true,
                path,
              })
            );
          } catch (error: any) {
            logger.error('❌ Failed to save image:', error);
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'saveImageResponse',
                messageId,
                success: false,
                error: error.message,
              })
            );
          }
          break;
        }

        case 'savePendingInspection': {
          try {
            logger.log('📋 Received savePendingInspection request');
            const inspectionData = JSON.parse(message.inspectionDataJson);
            logger.log('📋 Inspection data:', {
              registrationNumber: inspectionData.registrationNumber,
              sessionType: inspectionData.sessionType,
              clientName: inspectionData.clientName,
              imageCount: inspectionData.images?.length || 0,
              images: inspectionData.images?.map((img: any) => ({
                segmentId: img.segmentId,
                localPath: img.localPath,
              })),
            });

            // Ensure database is initialized before saving
            logger.log('🗄️ Ensuring database is initialized before save...');
            try {
              await queueManager.current.initialize();
            } catch (initError: any) {
              const errorMsg = initError?.message || String(initError);
              // Log detailed error for debugging
              logger.error('❌ Database initialization failed:', errorMsg);
              
              // If initialization completely failed, show generic error and stop
              if (errorMsg.includes('failed after') || errorMsg.includes('not ready after') || errorMsg.includes('restart the app')) {
                const userMessage = 'Please restart the app and try again.';
                
                // Show alert to user (generic message, no mention of database)
                Alert.alert(
                  'Error',
                  userMessage,
                  [{ text: 'OK', style: 'default' }]
                );
                
                // Send error to WebView
                webViewRef.current?.postMessage(
                  JSON.stringify({
                    type: 'savePendingInspectionResponse',
                    messageId,
                    success: false,
                    error: userMessage,
                  })
                );
                return; // Stop here, don't try to save
              }
              
              // For other errors, log warning but continue (might still work)
              logger.warn('⚠️ Database initialization warning (continuing):', errorMsg);
            }

            const localInspectionId = await queueManager.current.savePendingInspection(
              inspectionData
            );
            
            logger.log('✅ Inspection saved successfully:', localInspectionId);
            
            // Check if this inspection was already fully queued via queue-image API
            const carNumber = inspectionData.registrationNumber;
            const completedInspection = completedInspectionsRef.current.get(carNumber);
            
            if (completedInspection?.allQueued && completedInspection.inspectionId) {
              logger.log(`[QueueImage] ✅ All 14 images already queued for ${carNumber}, marking inspection as synced immediately`);
              
              // Mark as synced immediately since all images are already uploaded
              try {
                await queueManager.current.markInspectionAsSynced(
                  localInspectionId,
                  completedInspection.inspectionId
                );
                logger.log(`[QueueImage] ✅ Inspection ${localInspectionId} marked as synced (inspectionId: ${completedInspection.inspectionId})`);
              } catch (markError: any) {
                logger.error(`[QueueImage] ⚠️ Failed to mark as synced, but inspection is saved:`, markError);
                // Continue anyway - inspection is saved, sync will happen later
              }
            }
            
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'savePendingInspectionResponse',
                messageId,
                success: true,
                localInspectionId,
              })
            );
            onInspectionSaved?.(localInspectionId);
          } catch (error: any) {
            logger.error('❌ Failed to save inspection:', error);
            
            // Convert technical errors to user-friendly messages
            let userMessage = 'Failed to save inspection';
            
            if (error.message?.includes('Database') || error.message?.includes('NullPointerException')) {
              userMessage = 'Database error occurred. Please try again.';
            } else if (error.message?.includes('network') || error.message?.includes('Network')) {
              userMessage = 'Network error. Your inspection is saved locally and will sync when network is available.';
            } else if (error.message?.includes('already exists') || error.message?.includes('duplicate')) {
              // Extract registration number and session type from error message
              // Format: "Inspection for DL8car6251 (EVENING) already exists and has been synced."
              const duplicateMatch = error.message.match(/Inspection for (\w+) \(([A-Z]+)\)/);
              if (duplicateMatch) {
                const registrationNumber = duplicateMatch[1];
                const sessionType = duplicateMatch[2];
                userMessage = `Duplicate inspection: ${sessionType} inspection for ${registrationNumber.toUpperCase()} already exists.`;
                
                // Show popup alert
                Alert.alert(
                  'Duplicate Inspection',
                  `${sessionType} inspection for ${registrationNumber.toUpperCase()} already exists and has been synced.`,
                  [{ text: 'OK', style: 'default' }]
                );
              } else {
                userMessage = error.message;
              }
            } else if (error.message) {
              userMessage = error.message;
            }
            
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'savePendingInspectionResponse',
                messageId,
                success: false,
                error: userMessage,
              })
            );
          }
          break;
        }

        case 'getInspectionStatus': {
          try {
            const status = await queueManager.current.getInspectionStatus(
              message.localInspectionId
            );
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'getInspectionStatusResponse',
                messageId,
                status,
              })
            );
          } catch (error: any) {
            webViewRef.current?.postMessage(
              JSON.stringify({
                type: 'getInspectionStatusResponse',
                messageId,
                status: { synced: false, error: error.message },
              })
            );
          }
          break;
        }

        case 'triggerSync': {
          await queueManager.current.triggerSync();
          break;
        }

        case 'queueImage': {
          const { carNumber, base64Data, imageType, messageId } = message;
          
          logger.log(`[QueueImage] 📥 Received image from webview:`, {
            imageType,
            carNumber,
            dataLength: base64Data?.length || 0,
            messageId,
            currentStatus: {
              completed: imageQueueStatusRef.current.completed,
              failed: imageQueueStatusRef.current.failed,
              inProgress: Array.from(imageQueueStatusRef.current.inProgress),
            },
          });
          
          // Mark as in progress immediately
          imageQueueStatusRef.current.inProgress.add(imageType);
          setImageQueueStatus({
            total: imageQueueStatusRef.current.total,
            completed: imageQueueStatusRef.current.completed,
            failed: imageQueueStatusRef.current.failed,
            inProgress: Array.from(imageQueueStatusRef.current.inProgress),
          });
          
          // Process image in parallel (don't wait for previous ones)
          uploadImageAndQueue(base64Data, carNumber, imageType)
            .then((result) => {
              logger.log(`[QueueImage] Successfully queued ${imageType} for ${carNumber}`);
              
              // Store inspectionId (all responses should have the same inspectionId)
              if (result.inspectionId) {
                const existing = completedInspectionsRef.current.get(carNumber);
                if (!existing || existing.inspectionId !== result.inspectionId) {
                  completedInspectionsRef.current.set(carNumber, {
                    inspectionId: result.inspectionId,
                    allQueued: false,
                  });
                }
              }
              
              // Update status
              imageQueueStatusRef.current.inProgress.delete(imageType);
              imageQueueStatusRef.current.completed += 1;
              
              const newCompleted = imageQueueStatusRef.current.completed;
              
              logger.log(`[QueueImage] ✅ Status update: ${newCompleted}/14 completed, ${imageQueueStatusRef.current.failed} failed, ${imageQueueStatusRef.current.inProgress.size} in progress`);
              
              // Check if all 14 are done
              if (newCompleted === 14) {
                logger.log('[QueueImage] 🎉 All 14 images queued successfully! Inspection complete!');
                
                // Mark this inspection as fully queued
                const inspectionInfo = completedInspectionsRef.current.get(carNumber);
                if (inspectionInfo) {
                  inspectionInfo.allQueued = true;
                  logger.log(`[QueueImage] ✅ Marked inspection as fully queued: carNumber=${carNumber}, inspectionId=${inspectionInfo.inspectionId}`);
                }
                
                // Notify webview that inspection is done
                webViewRef.current?.postMessage(
                  JSON.stringify({
                    type: 'inspectionComplete',
                    success: true,
                  })
                );
              }
              
              setImageQueueStatus({
                total: imageQueueStatusRef.current.total,
                completed: imageQueueStatusRef.current.completed,
                failed: imageQueueStatusRef.current.failed,
                inProgress: Array.from(imageQueueStatusRef.current.inProgress),
              });
              
              webViewRef.current?.postMessage(
                JSON.stringify({
                  type: 'queueImageResponse',
                  messageId,
                  success: true,
                  imageType,
                })
              );
            })
            .catch((error: any) => {
              logger.error(`[QueueImage] ❌ Failed to queue ${imageType}:`, error);
              
              // Update status
              imageQueueStatusRef.current.inProgress.delete(imageType);
              imageQueueStatusRef.current.failed += 1;
              
              logger.log(`[QueueImage] ⚠️ Status update after failure: ${imageQueueStatusRef.current.completed}/14 completed, ${imageQueueStatusRef.current.failed} failed, ${imageQueueStatusRef.current.inProgress.size} in progress`);
              
              setImageQueueStatus({
                total: imageQueueStatusRef.current.total,
                completed: imageQueueStatusRef.current.completed,
                failed: imageQueueStatusRef.current.failed,
                inProgress: Array.from(imageQueueStatusRef.current.inProgress),
              });
              
              webViewRef.current?.postMessage(
                JSON.stringify({
                  type: 'queueImageResponse',
                  messageId,
                  success: false,
                  error: error.message || 'Failed to queue image',
                  imageType,
                })
              );
            });
          
          break;
        }

        case 'getQueueStatus': {
          const { messageId } = message;
          const status = imageQueueStatusRef.current;
          const isComplete = status.completed === 14;
          const isPending = status.completed < 14 && status.inProgress.size > 0;
          
          webViewRef.current?.postMessage(
            JSON.stringify({
              type: 'getQueueStatusResponse',
              messageId,
              status: {
                total: status.total,
                completed: status.completed,
                failed: status.failed,
                inProgress: Array.from(status.inProgress),
                isComplete,
                isPending,
              },
            })
          );
          break;
        }

        case 'resetQueue': {
          // Reset queue status for new inspection
          imageQueueStatusRef.current = {
            total: 14,
            completed: 0,
            failed: 0,
            inProgress: new Set(),
          };
          setImageQueueStatus({
            total: 14,
            completed: 0,
            failed: 0,
            inProgress: [],
          });
          // Clear completed inspections for new inspection session
          completedInspectionsRef.current.clear();
          logger.log('[QueueImage] Queue status reset for new inspection');
          break;
        }
      }
    } catch (error) {
      logger.error('Error handling message:', error);
    }
  };

  const [htmlSource, setHtmlSource] = useState<any>(null);

  useEffect(() => {
    const loadHtml = async () => {
      try {
        // For Android, use Android asset protocol (files copied by Gradle task)
            if (Platform.OS === 'android') {
          const androidAssetUri = 'file:///android_asset/webview/index.html';
                const androidAssetBaseUrl = 'file:///android_asset/webview/';
                
                logger.log('✅ Using Android asset URI:', androidAssetUri);
                logger.log('✅ Base URL:', androidAssetBaseUrl);
                
                setHtmlSource({ 
                  uri: androidAssetUri,
                  baseUrl: androidAssetBaseUrl
                });
                return;
              }
              
        // For iOS, try bundle directory
        const bundlePath = `${FileSystem.bundleDirectory}assets/webview/index.html`;
        const fileInfo = await FileSystem.getInfoAsync(bundlePath);
        
        if (fileInfo.exists) {
          logger.log('✅ Found HTML in bundle:', bundlePath);
          
          // Read HTML and set baseUrl for relative paths
          try {
            const htmlContent = await FileSystem.readAsStringAsync(bundlePath);
            const baseUrl = `${FileSystem.bundleDirectory}assets/webview/`;
              
            logger.log('✅ Using HTML with baseUrl:', baseUrl);
            
              setHtmlSource({ 
              html: htmlContent, 
              baseUrl: baseUrl
              });
              return;
            } catch (readError) {
            logger.log('Reading HTML content failed, trying direct URI:', readError);
            // Fallback to direct URI with baseUrl
            const baseUrl = `${FileSystem.bundleDirectory}assets/webview/`;
                
                setHtmlSource({ 
              uri: bundlePath,
              baseUrl: baseUrl
                });
                return;
              }
        }

        // If bundle directory doesn't exist, show error
        throw new Error(`HTML file not found at: ${bundlePath}`);
      } catch (error: any) {
        logger.error('Error loading HTML:', error);
        // Show error page with helpful message
        setHtmlSource({
          html: `
            <!DOCTYPE html>
            <html>
              <head>
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Car Damage Analyzer - Error</title>
                <style>
                  body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    height: 100vh;
                    margin: 0;
                    background: #f5f5f5;
                    padding: 20px;
                  }
                  .error-container {
                    text-align: center;
                    padding: 30px;
                    background: white;
                    border-radius: 12px;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.1);
                    max-width: 400px;
                  }
                  h1 { 
                    color: #d32f2f; 
                    margin-bottom: 16px;
                  }
                  p { 
                    color: #666; 
                    line-height: 1.6;
                    margin-bottom: 8px;
                  }
                  .error-detail {
                    font-size: 12px; 
                    color: #999;
                    margin-top: 16px;
                    padding: 12px;
                    background: #f5f5f5;
                    border-radius: 6px;
                    word-break: break-all;
                  }
                </style>
              </head>
              <body>
                <div class="error-container">
                  <h1>⚠️ Error Loading WebView</h1>
                  <p>Please check that the webview files are properly bundled in the assets folder.</p>
                  <p style="font-size: 14px; color: #999;">Make sure <code>assets/webview/index.html</code> exists.</p>
                  <div class="error-detail">${error?.message || 'Unknown error'}</div>
                </div>
              </body>
            </html>
          `,
        });
      }
    };

    loadHtml();
  }, []);

  if (!htmlSource) {
    return null;
  }

  return (
    <WebView
      ref={webViewRef}
      source={htmlSource}
      injectedJavaScript={injectedJavaScript}
      injectedJavaScriptBeforeContentLoaded={`
        // Set up base tag for relative path resolution
        (function() {
          // Create base tag in head for proper relative path resolution
          const base = document.createElement('base');
          if (window.location.protocol === 'file:') {
            // For file:// protocol, use the current directory
            base.href = window.location.href.substring(0, window.location.href.lastIndexOf('/') + 1);
          }
          if (document.head) {
            document.head.insertBefore(base, document.head.firstChild);
          } else {
            // If head doesn't exist yet, wait for it
            const observer = new MutationObserver(function() {
              if (document.head) {
                document.head.insertBefore(base, document.head.firstChild);
                observer.disconnect();
              }
            });
            observer.observe(document.documentElement, { childList: true });
          }
          
          logger.log('✅ Base tag set up for relative paths');
          
          // Send confirmation to React Native
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'console',
              level: 'log',
              message: '✅ WebView initialized with relative path support'
            }));
            }
          })();
          true;
        `}
      onMessage={handleMessage}
      javaScriptEnabled={true}
      domStorageEnabled={true}
      allowFileAccess={true}
      allowUniversalAccessFromFileURLs={true}
      allowFileAccessFromFileURLs={true}
      mediaPlaybackRequiresUserAction={false}
      style={{ flex: 1 }}
      originWhitelist={['*']}
      mixedContentMode="always"
      onError={(syntheticEvent) => {
        const { nativeEvent } = syntheticEvent;
        logger.error('❌❌❌ WebView ERROR: ', JSON.stringify(nativeEvent, null, 2));
        logger.error('❌ Error description: ', nativeEvent.description);
        logger.error('❌ Error domain: ', nativeEvent.domain);
        logger.error('❌ Error code: ', nativeEvent.code);
        logger.error('❌ Failing URL: ', nativeEvent.url || 'N/A');
        
        // If it's an image that failed, log it specifically
        if (nativeEvent.url && nativeEvent.url.match(/\.(png|jpg|jpeg|svg|gif|webp|ico)/i)) {
          logger.error('🖼️ IMAGE LOAD FAILED:', nativeEvent.url);
        }
      }}
      onShouldStartLoadWithRequest={(request) => {
        // Allow all requests - relative paths should work with baseUrl
        return true;
      }}
      onHttpError={(syntheticEvent) => {
        const { nativeEvent } = syntheticEvent;
        logger.error('❌ WebView HTTP error: ', nativeEvent);
        logger.error('HTTP error status code: ', nativeEvent.statusCode);
        logger.error('HTTP error URL: ', nativeEvent.url);
        
        // If it's an image that failed, log it specifically
        if (nativeEvent.url && nativeEvent.url.match(/\.(png|jpg|jpeg|svg|gif|webp|ico)/i)) {
          logger.error('🖼️ IMAGE HTTP ERROR:', nativeEvent.statusCode, nativeEvent.url);
        }
      }}
      onLoadStart={(syntheticEvent) => {
        const { nativeEvent } = syntheticEvent;
        logger.error('🚀🚀🚀 WebView started loading:', nativeEvent.url || 'no URL');
      }}
      onLoadEnd={() => {
        logger.log('✅ WebView finished loading');
        
        // Set up console logging from WebView
        const setupConsoleLogging = `
          (function() {
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'console',
                level: 'log',
                message: '✅ WebView loaded - Console logging active'
              }));
            }
            
            const originalLog = logger.log;
            const originalError = logger.error;
            const originalWarn = logger.warn;
            
            logger.log = function(...args) {
              originalLog.apply(console, args);
              if (window.ReactNativeWebView) {
                try {
                  window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'console',
                    level: 'log',
                    message: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
                  }));
                } catch(e) {}
              }
            };
            
            logger.error = function(...args) {
              originalError.apply(console, args);
              if (window.ReactNativeWebView) {
                window.ReactNativeWebView.postMessage(JSON.stringify({
                  type: 'console',
                  level: 'error',
                  message: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
                }));
              }
            };
            
            logger.warn = function(...args) {
              originalWarn.apply(console, args);
              if (window.ReactNativeWebView) {
                window.ReactNativeWebView.postMessage(JSON.stringify({
                  type: 'console',
                  level: 'warn',
                  message: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
                }));
              }
            };
            
            logger.log('✅ Console logging set up');
            logger.log('📍 Document location:', window.location.href);
            logger.log('📍 Document baseURI:', document.baseURI);
          })();
          true;
        `;
        
        webViewRef.current?.injectJavaScript(setupConsoleLogging);
        
        // Re-inject JavaScript after page loads to ensure bridges are set up
        webViewRef.current?.injectJavaScript(injectedJavaScript);
      }}
      onLoadProgress={({ nativeEvent }) => {
        logger.log('WebView loading progress:', Math.round(nativeEvent.progress * 100) + '%');
      }}
    />
  );
};

