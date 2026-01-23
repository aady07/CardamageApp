import * as FileSystem from 'expo-file-system';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { WebView } from 'react-native-webview';
import { ImageStorageService } from '../services/ImageStorageService';
import { InspectionQueueManager } from '../services/InspectionQueueManager';
import { logger } from '../utils/logger';

interface CarDamageAnalyzerWebViewProps {
  onInspectionSaved?: (localInspectionId: string) => void;
}

export const CarDamageAnalyzerWebView: React.FC<CarDamageAnalyzerWebViewProps> = ({
  onInspectionSaved,
}) => {
  const webViewRef = useRef<WebView>(null);
  const imageStorage = useRef(new ImageStorageService());
  // Use singleton instance - ensures single database connection across app
  const queueManager = useRef(InspectionQueueManager.getInstance());

  useEffect(() => {
    // Initialize database when WebView mounts
    queueManager.current.initialize().catch((error) => {
      logger.error('❌ WebView: Database initialization failed:', error);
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
              uri: `${bundlePath}?regNumber=${encodeURIComponent(regNumber)}`,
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
            
            // Override console.log, console.error, console.warn
            const originalConsoleLog = console.log;
            const originalConsoleError = console.error;
            const originalConsoleWarn = console.warn;
            
            console.log = function(...args) {
              originalConsoleLog.apply(console, args);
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
            
            console.error = function(...args) {
              originalConsoleError.apply(console, args);
              if (window.ReactNativeWebView) {
                try {
                  window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'console',
                    level: 'error',
                    message: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
                  }));
                } catch(e) {}
              }
            };
            
            console.warn = function(...args) {
              originalConsoleWarn.apply(console, args);
              if (window.ReactNativeWebView) {
                try {
                  window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'console',
                    level: 'warn',
                    message: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
                  }));
                } catch(e) {}
              }
            };
            
            // Also override logger if it exists
            if (typeof logger !== 'undefined') {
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
                  try {
                    window.ReactNativeWebView.postMessage(JSON.stringify({
                      type: 'console',
                      level: 'error',
                      message: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
                    }));
                  } catch(e) {}
                }
              };
              
              logger.warn = function(...args) {
                originalWarn.apply(console, args);
                if (window.ReactNativeWebView) {
                  try {
                    window.ReactNativeWebView.postMessage(JSON.stringify({
                      type: 'console',
                      level: 'warn',
                      message: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
                    }));
                  } catch(e) {}
                }
              };
            }
            
            console.log('✅ Console logging set up');
            console.log('📍 Document location:', window.location.href);
            console.log('📍 Document baseURI:', document.baseURI);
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

