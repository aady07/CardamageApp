import { Ionicons } from '@expo/vector-icons';
import * as Audio from 'expo-av';
import { CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library';
import * as ScreenOrientation from 'expo-screen-orientation';
import { Accelerometer } from 'expo-sensors';
import LottieView from 'lottie-react-native';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Dimensions,
  Image,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import DamageReportV2 from '../../components/DamageReportV2';

const { width, height } = Dimensions.get('window');

// Position configuration - Updated order: Front → Left → Back → Right
const RECORDING_POSITIONS = [
  { id: 'front', label: 'Front', image: require('../../assets/images/1.png'), angle: 0, color: '#4CAF50' },
  { id: 'left', label: 'Left', image: require('../../assets/images/2.png'), angle: 270, color: '#9C27B0' },
  { id: 'back', label: 'Back', image: require('../../assets/images/3.png'), angle: 180, color: '#FF9800' },
  { id: 'right', label: 'Right', image: require('../../assets/images/4.png'), angle: 90, color: '#2196F3' }
];

// BufferingScreen component (premium UI/UX)
function BufferingScreen({ onDone }: { onDone: () => void }) {
  const progressAnim = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    Animated.timing(progressAnim, { toValue: 1, duration: 5000, useNativeDriver: false }).start();
    const timer = setTimeout(onDone, 5000);
    return () => clearTimeout(timer);
  }, []);
  const progressWidth = progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={{ flex: 1 }}>
      {/* Elegant dark-to-light gradient background, no green */}
      <View style={{ ...StyleSheet.absoluteFillObject, zIndex: 0 }}>
        <LinearGradient colors={["#232946", "#e0e7ef"]} start={{x:0.5,y:0}} end={{x:0.5,y:1}} style={{ flex: 1 }} />
      </View>
      {/* Centered Lottie car animation with no box */}
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <LottieView source={require('../../assets/images/test.json')} autoPlay loop style={{ width: 180, height: 180, alignSelf: 'center', marginTop: 40, zIndex: 2 }} />
        {/* Progress bar below car */}
        <View style={{ width: 180, height: 10, backgroundColor: '#e0e0e0', borderRadius: 5, marginTop: 32, overflow: 'hidden', borderWidth: 1, borderColor: '#232946', alignSelf: 'center' }}>
          <Animated.View style={{ width: progressWidth, height: '100%', backgroundColor: '#232946', borderRadius: 5 }} />
        </View>
        {/* Only show 'Processing' text below progress bar */}
        <Text style={{ color: '#232946', fontSize: 18, fontWeight: '700', marginTop: 18, textAlign: 'center', letterSpacing: 0.2 }}>Processing</Text>
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const [facing, setFacing] = useState<CameraType>('back');
  const [isRecording, setIsRecording] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [permission, requestPermission] = useCameraPermissions();
  const [mediaLibraryPermission, requestMediaLibraryPermission] = MediaLibrary.usePermissions();
  const [audioPermission, setAudioPermission] = useState<boolean | null>(null);
  const [carDetected, setCarDetected] = useState(true);
  const [showDamageSubmitted, setShowDamageSubmitted] = useState(false);
  
  // New state for 4-position recording
  const [currentPosition, setCurrentPosition] = useState(0);
  const [completedPositions, setCompletedPositions] = useState<number[]>([]);
  const [positionStatus, setPositionStatus] = useState<'idle' | 'detecting' | 'ready' | 'recording' | 'completed'>('idle');
  const [recordingTimer, setRecordingTimer] = useState(0);
  const [totalProgress, setTotalProgress] = useState(0);
  const [demoMode, setDemoMode] = useState(true); // For demo video
  const [autoRecording, setAutoRecording] = useState(false); // Disabled auto-recording
  
  // Add state for detection notification and guiding popup
  const [detectionError, setDetectionError] = useState('');
  const [showGuidePopup, setShowGuidePopup] = useState(false);
  const [guideMessage, setGuideMessage] = useState('');

  // Add state for professional guidance system
  const [guidanceMessage, setGuidanceMessage] = useState('');
  const [showGuidance, setShowGuidance] = useState(false);
  const [guidanceOpacity] = useState(new Animated.Value(0));

  // Add state for continuous recording
  const [isContinuousRecording, setIsContinuousRecording] = useState(false);
  const [recordingStartTime, setRecordingStartTime] = useState(0);

  // Add state for recording flow
  const [recordingStarted, setRecordingStarted] = useState(false);
  const [greenDuration, setGreenDuration] = useState(0);
  const [messageShown, setMessageShown] = useState(false);

  // Add state for post-recording screens
  const [showBuffering, setShowBuffering] = useState(false);
  const [showDamageReport, setShowDamageReport] = useState(false);

  const cameraRef = useRef<CameraView>(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const positionAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const autoRecordTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Add animation values for notifications
  const notificationAnim = useRef(new Animated.Value(-100)).current;
  const recordingButtonScale = useRef(new Animated.Value(1)).current;

  const analysisSteps = [
    {
      title: "Vehicle Overview",
      description: "Record a 360° walk around your vehicle",
      icon: "car-outline",
      color: "#4CAF50"
    },
    {
      title: "Damage Areas",
      description: "Focus on each damaged area for detailed analysis",
      icon: "scan-outline",
      color: "#2196F3"
    },
    {
      title: "Close-up Detail",
      description: "Get close-up shots of scratches, dents, and damage",
      icon: "camera-outline",
      color: "#FF9800"
    },
    {
      title: "Interior Check",
      description: "If applicable, record any interior damage",
      icon: "library-outline",
      color: "#9C27B0"
    }
  ];

  useEffect(() => {
    (async () => {
      try {
        const { status } = await Audio.Audio.requestPermissionsAsync();
        setAudioPermission(status === 'granted');
      } catch (error) {
      }
    })();
  }, []);

  useEffect(() => {
    if (showCamera) {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
    } else {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.DEFAULT);
    }
  }, [showCamera]);

  // Professional detection timing - exactly 3 seconds
  useEffect(() => {
    if (showCamera && positionStatus === 'detecting') {
      setDetectionError('');
      setShowGuidePopup(false);
      setGuideMessage('');
      setShowGuidance(false);
      setMessageShown(false);
      
      // Exact 3 second detection timer
      const detectionTimer = setTimeout(() => {
        // Always succeed after 3 seconds
        setPositionStatus('ready');
        
        // Only show "Start recording" for first position if recording hasn't started
        if (currentPosition === 0 && !recordingStarted) {
          setGuidanceMessage('Start recording');
          setShowGuidance(true);
          setMessageShown(true);
          Animated.timing(guidanceOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }).start();
        }
        
        Animated.timing(positionAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }).start();
      }, 3000); // 3 seconds
      
      return () => clearTimeout(detectionTimer);
    }
  }, [showCamera, positionStatus, currentPosition, recordingStarted]);



  // Pulse animation for recording button
  useEffect(() => {
    if (isRecording) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.2,
            duration: 1000,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1000,
            useNativeDriver: true,
          }),
        ])
      ).start();
    } else {
      pulseAnim.setValue(1);
    }
  }, [isRecording]);

  // Recording timer
  useEffect(() => {
    if (isRecording && positionStatus === 'recording') {
      timerRef.current = setInterval(() => {
        setRecordingTimer(prev => {
          const newTimer = prev + 1;
          if (newTimer >= 5) { // 5 seconds for demo
            // Stop the timer first
            if (timerRef.current) {
              clearInterval(timerRef.current);
              timerRef.current = null;
            }
            // Continuous recording - no need to call completePositionRecording
            return 0;
          }
          return newTimer;
        });
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [isRecording, positionStatus]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
      if (autoRecordTimerRef.current) {
        clearTimeout(autoRecordTimerRef.current);
      }
      if (cameraRef.current && isRecording) {
        try {
          cameraRef.current.stopRecording();
        } catch (e) {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  // Update total progress
  useEffect(() => {
    const progress = (completedPositions.length / 4) * 100;
    setTotalProgress(progress);
    
    Animated.timing(progressAnim, {
      toValue: progress,
      duration: 500,
      useNativeDriver: false,
    }).start();
  }, [completedPositions]);

  // Simulated detection: green if still, red if moving
  useEffect(() => {
    let last = { x: 0, y: 0, z: 0 };
    let stillCount = 0;
    const subscription = Accelerometer.addListener(({ x, y, z }) => {
      const delta = Math.abs(x - last.x) + Math.abs(y - last.y) + Math.abs(z - last.z);
      last = { x, y, z };
      if (delta < 0.08) {
        stillCount++;
      } else {
        stillCount = 0;
      }
      // If still for 5+ samples, consider car detected
      if (stillCount > 5) {
        setCarDetected(true);
      } else if (delta > 0.15) {
        setCarDetected(false);
      }
    });
    Accelerometer.setUpdateInterval(200);
    return () => subscription && subscription.remove();
  }, []);

  // Simplified hardcoded recording flow
  const [recordingPhase, setRecordingPhase] = useState<'idle' | 'front' | 'left' | 'back' | 'right' | 'complete'>('idle');
  const [phaseTimer, setPhaseTimer] = useState(0);
  const [isPhaseRecording, setIsPhaseRecording] = useState(false);

  // Reset all complex states and use simple approach
  const startAnalysis = async () => {
    try {
      // Request camera permission
      if (!permission?.granted) {
        const result = await requestPermission();
        if (!result.granted) {
          Alert.alert('Camera Permission Required', 'Please grant camera permission to analyze car damage.');
          return;
        }
      }

      // Request audio permission
      if (!audioPermission) {
        try {
          const { status } = await Audio.Audio.requestPermissionsAsync();
          if (status !== 'granted') {
            Alert.alert('Audio Permission Required', 'Please grant audio permission.');
            return;
          }
          setAudioPermission(true);
        } catch (error) {
          Alert.alert('Error', 'Failed to request audio permissions. Please try again.');
          return;
        }
      }

      // Request media library permission
      if (!mediaLibraryPermission?.granted) {
        const result = await requestMediaLibraryPermission();
        if (!result.granted) {
          Alert.alert('Media Library Permission Required', 'Please grant media library permission to save your analysis.');
          return;
        }
      }

      // Reset all states and start simple flow
      setShowCamera(true);
      setRecordingPhase('front');
      setPhaseTimer(0);
      setIsPhaseRecording(false);
      setCurrentPosition(0);
      setPositionStatus('detecting');
      setRecordingTimer(0);
      setShowDamageSubmitted(false);
      setDetectionError('');
      setShowGuidePopup(false);
      setGuideMessage('');
      setRecordingStarted(false);
      setIsContinuousRecording(false);
      setMessageShown(false);
      setShowGuidance(false);
      
      // Show initial guidance
      setGuidanceMessage('Keep camera stable and steady');
      setShowGuidance(true);
      guidanceOpacity.setValue(1); // Force immediate visibility
      
      // Hide initial message after 2 seconds
      setTimeout(() => {
        setShowGuidance(false);
        guidanceOpacity.setValue(0);
      }, 2000);
    } catch (error) {
      Alert.alert('Error', 'Failed to start analysis. Please try again.');
    }
  };

  // Simple phase timer effect
  useEffect(() => {
    if (recordingPhase === 'idle' || recordingPhase === 'complete') return;

    setPhaseTimer(0); // Reset timer when phase changes

    const timer = setInterval(() => {
      setPhaseTimer(prev => {
        const newTimer = prev + 1;
        
        if (recordingPhase === 'front') {
          if (newTimer === 4) {
            // Front stencil ready for recording after 4 seconds
            setPositionStatus('ready');
            // Hide guidance message when stencil turns green
            setShowGuidance(false);
            guidanceOpacity.setValue(0);
          }
        } else if (recordingPhase === 'right' || recordingPhase === 'back' || recordingPhase === 'left') {
          if (newTimer === 4) {
            // Other stencils ready for recording after 4 seconds
            setPositionStatus('ready');
            // Hide guidance message when stencil turns green
            setShowGuidance(false);
            guidanceOpacity.setValue(0);
          } else if (newTimer === 5) {
            // Start recording automatically after 1 second of green
            setPositionStatus('recording');
          } else if (newTimer === 10) {
            // Move to next phase after 6 seconds of recording (4s red + 6s green)
            moveToNextPhase();
            return 0; // Reset timer for next phase
          }
        }
        
        return newTimer;
      });
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, [recordingPhase]);

  // Simple phase transition
  const moveToNextPhase = () => {
    
    if (recordingPhase === 'front') {
      setRecordingPhase('right');
      setCurrentPosition(1);
      setPhaseTimer(0);
      setPositionStatus('detecting');
      
      // Show guidance message during red stencil phase
      setGuidanceMessage('Turn to the right of the car');
      setShowGuidance(true);
      guidanceOpacity.setValue(1); // Force immediate visibility
      
      // Hide before stencil turns green
      setTimeout(() => {
        setShowGuidance(false);
        guidanceOpacity.setValue(0);
      }, 2000);
    } else if (recordingPhase === 'right') {
      setRecordingPhase('back');
      setCurrentPosition(2);
      setPhaseTimer(0);
      setPositionStatus('detecting');
      
      // Show guidance message during red stencil phase
      setGuidanceMessage('Turn to the back of the car');
      setShowGuidance(true);
      guidanceOpacity.setValue(1); // Force immediate visibility
      
      // Hide before stencil turns green
      setTimeout(() => {
        setShowGuidance(false);
        guidanceOpacity.setValue(0);
      }, 2000);
    } else if (recordingPhase === 'back') {
      setRecordingPhase('left');
      setCurrentPosition(3);
      setPhaseTimer(0);
      setPositionStatus('detecting');
      
      // Show guidance message during red stencil phase
      setGuidanceMessage('Turn to the left of the car');
      setShowGuidance(true);
      guidanceOpacity.setValue(1); // Force immediate visibility
      
      // Hide before stencil turns green
      setTimeout(() => {
        setShowGuidance(false);
        guidanceOpacity.setValue(0);
      }, 2000);
    } else if (recordingPhase === 'left') {
      setRecordingPhase('complete');
      setShowDamageSubmitted(true);
      setGuidanceMessage('360° analysis complete!');
      setTimeout(() => {
        setShowCamera(false);
      }, 2000);
    }
    

  };

  // Simplified record button handler
  const handleRecordPress = async () => {
    
    if (recordingPhase === 'front' && phaseTimer >= 4 && !isPhaseRecording) {
      setIsPhaseRecording(true);
      setPositionStatus('recording');
      
      // Start recording then move to next phase
      setTimeout(() => {
        moveToNextPhase();
      }, 6000); // 6 seconds recording
    }
  };



  // Add a debug effect to monitor position changes
  useEffect(() => {
  }, [currentPosition, positionStatus]);

  // Debug effect to monitor guidance state
  useEffect(() => {
  }, [showGuidance, guidanceMessage]);
  

  // Debug effect to monitor stencil color
  useEffect(() => {
    const shouldBeGreen = (recordingPhase === 'front' && phaseTimer >= 4) || 
                         (recordingPhase === 'right' && phaseTimer >= 4) || 
                         (recordingPhase === 'back' && phaseTimer >= 4) || 
                         (recordingPhase === 'left' && phaseTimer >= 4);
  }, [recordingPhase, phaseTimer]);

  // Remove the old completePositionRecording function since we're using continuous recording
  // const completePositionRecording = () => { ... };

  const resetRecordingState = () => {
    setCurrentPosition(0);
    setCompletedPositions([]);
    setPositionStatus('idle');
    setRecordingTimer(0);
    setTotalProgress(0);
    positionAnim.setValue(0);
    progressAnim.setValue(0);
    
    // Ensure any recording is stopped
    if (cameraRef.current) {
      try {
        cameraRef.current.stopRecording();
      } catch (e) {
        // Ignore error if no recording was in progress
      }
    }
  };

  const stopRecording = () => {
    if (cameraRef.current && isRecording) {
      try {
        cameraRef.current.stopRecording();
        setIsRecording(false);
        setPositionStatus('ready');
      } catch (error) {
      }
    }
  };

  // Demo controls for video recording
  const nextPosition = () => {
    if (currentPosition < 3) {
      setCurrentPosition(currentPosition + 1);
      setPositionStatus('detecting');
      positionAnim.setValue(0);
    }
  };

  const previousPosition = () => {
    if (currentPosition > 0) {
      setCurrentPosition(currentPosition - 1);
      setPositionStatus('detecting');
      positionAnim.setValue(0);
    }
  };

  const getCurrentPositionData = () => {
    return RECORDING_POSITIONS[currentPosition];
  };

  const getPositionStatus = (positionIndex: number) => {
    if (positionIndex < currentPosition) return 'completed';
    if (positionIndex === currentPosition) return positionStatus;
    return 'pending';
  };

  if (!permission) {
    return <View style={styles.container}><Text>Requesting camera permission...</Text></View>;
  }

  if (showBuffering) {
    return <BufferingScreen onDone={() => { setShowBuffering(false); setShowDamageReport(true); }} />;
  }
  if (showDamageReport) {
    // Wire the analysis results (replace with real API response)
    const results = [
      { claimId: 58, confidence: 'Medium', id: 41, part: 'bonnet', price: '5000-10000' },
      { claimId: 58, confidence: 'Medium', id: 42, part: 'front bumper', price: '3000-8000' },
    ];
    return <DamageReportV2 results={results} />;
  }

  if (showCamera) {
    if (showDamageSubmitted) {
      return (
        <SafeAreaView style={styles.cameraContainer}>
          <View style={styles.damageSubmittedContainer}>
            <Text style={styles.damageSubmittedText}>360° Analysis Complete!</Text>
            <Text style={styles.damageSubmittedSubtext}>All positions recorded successfully</Text>
          </View>
        </SafeAreaView>
      );
    }
    
    const currentPosData = getCurrentPositionData();
    
    return (
      <SafeAreaView style={styles.cameraContainer}>
        <StatusBar barStyle="light-content" />
        <View style={styles.cameraWrapper}>
          <CameraView
            ref={cameraRef as any}
            style={StyleSheet.absoluteFill}
            facing={facing}
            mode="video"
          />

          {/* Large Car Stencil - Like Face Validation Circle */}
          <View style={styles.carStencilOverlay} pointerEvents="none">
            <Animated.View
              style={[
                styles.carStencilContainer,
                {
                  opacity: positionAnim,
                  transform: [{ scale: positionAnim }]
                }
              ]}
            >
              <Image
                source={currentPosData.image}
                style={[
                  styles.carStencil,
                  currentPosition === 0 && {
                    height: '100%', // Keep vertical height same
                    width: '70%', // Decreased horizontal width for front
                    marginLeft: '15%', // Center it with new width
                  },
                  currentPosition === 2 && {
                    height: '100%', // Keep vertical height same
                    width: '70%', // Decreased horizontal width for back
                    marginLeft: '15%', // Center it with new width
                  },
                  {
                    tintColor:
                      (recordingPhase === 'front' && phaseTimer >= 4) || 
                      (recordingPhase === 'right' && phaseTimer >= 4) || 
                      (recordingPhase === 'back' && phaseTimer >= 4) || 
                      (recordingPhase === 'left' && phaseTimer >= 4)
                        ? '#4CAF50' // Green when ready/recording
                        : '#e53935', // Red when detecting
                  },
                ]}
                resizeMode={currentPosition === 0 || currentPosition === 2 ? "stretch" : "cover"}
              />
            </Animated.View>
          </View>

          {/* Back Button */}
          <TouchableOpacity
            style={styles.landscapeBackButton}
            onPress={() => setShowCamera(false)}
          >
            <Ionicons name="arrow-back" size={28} color="#43cea2" />
          </TouchableOpacity>

          {/* Manual Recording Controls - Moved to Right */}
          <View style={styles.landscapeRecordingControls}>
            <Animated.View
              style={[
                styles.modernRecordingButton,
                {
                  transform: [{ scale: recordingButtonScale }],
                },
              ]}
            >
              <TouchableOpacity
                onPress={handleRecordPress}
                style={[
                  styles.recordButtonInner,
                  positionStatus === 'recording' && styles.recordingActive,
                ]}
                disabled={!(recordingPhase === 'front' && phaseTimer >= 4 && !isPhaseRecording)}
              >
                <View style={styles.recordButtonIcon}>
                  {positionStatus === 'recording' ? (
                    <View style={styles.stopIcon} />
                  ) : (
                    <View style={styles.playIcon} />
                  )}
                </View>
              </TouchableOpacity>
            </Animated.View>
            {(positionStatus === 'recording' || (recordingPhase !== 'front' && phaseTimer >= 4)) && (
              <Text style={styles.landscapeRecordingText}>Recording...</Text>
            )}
          </View>

          {/* Demo Controls (for video recording) */}
          {/* Remove the navigation buttons - they should not be shown */}
          {/* 
<View style={styles.landscapeDemoControls}>
  <TouchableOpacity style={styles.landscapeDemoButton} onPress={previousPosition}>
    <Ionicons name="chevron-back" size={24} color="#fff" />
  </TouchableOpacity>
  <TouchableOpacity style={styles.landscapeDemoButton} onPress={nextPosition}>
    <Ionicons name="chevron-forward" size={24} color="#fff" />
  </TouchableOpacity>
</View>
*/}
          {/* Clean Guidance Message */}
          {showGuidance && guidanceMessage ? (
            <Animated.View 
              style={[
                styles.guidanceMessageContainer,
                {
                  opacity: guidanceOpacity,
                },
              ]}
            >
              <Text style={styles.guidanceMessageText}>{guidanceMessage}</Text>
            </Animated.View>
          ) : null}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.landingContainer}>
      <StatusBar barStyle="light-content" />
      <View style={styles.gradientBg} />
      <ScrollView contentContainerStyle={styles.landingScrollContent} showsVerticalScrollIndicator={false}>
        {/* MIRAISTA Logo */}
        <View style={styles.logoContainer}>
          <Image source={require('../../assets/images/logo.png')} style={styles.logoImage} />
          <Text style={styles.logoText}>MIRAISTA</Text>
        </View>
        
        <View style={styles.landingHeaderCard}>
          <Text style={styles.landingTitle}>360° Car Damage Analysis</Text>
          <Text style={styles.landingSubtitle}>Complete Vehicle Assessment</Text>
          <Text style={styles.landingDesc}>
            Record all four sides of your vehicle for comprehensive damage analysis. Follow the guided 360° recording process.
          </Text>
        </View>
        <View style={styles.landingCard}>
          <Text style={styles.landingSectionTitle}>Recording Process</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.landingStepsRow}
          >
            <View style={styles.landingStepCard}>
              <View style={styles.landingStepIconBg}>
                <Ionicons name="car-outline" size={28} color="#4CAF50" />
              </View>
              <Text style={styles.landingStepTitle}>Front View</Text>
              <Text style={styles.landingStepDesc}>Start from the front of your vehicle</Text>
            </View>
            <View style={styles.landingStepCard}>
              <View style={styles.landingStepIconBg}>
                <Ionicons name="arrow-back" size={28} color="#2196F3" />
              </View>
              <Text style={styles.landingStepTitle}>Right Side</Text>
              <Text style={styles.landingStepDesc}>Move clockwise to the right side</Text>
            </View>
            <View style={styles.landingStepCard}>
              <View style={styles.landingStepIconBg}>
                <Ionicons name="arrow-back" size={28} color="#FF9800" />
              </View>
              <Text style={styles.landingStepTitle}>Back View</Text>
              <Text style={styles.landingStepDesc}>Continue to the rear of vehicle</Text>
            </View>
            <View style={styles.landingStepCard}>
              <View style={styles.landingStepIconBg}>
                <Ionicons name="arrow-forward" size={28} color="#9C27B0" />
              </View>
              <Text style={styles.landingStepTitle}>Left Side</Text>
              <Text style={styles.landingStepDesc}>Complete with the left side</Text>
            </View>
          </ScrollView>
        </View>
        <TouchableOpacity style={styles.landingStartButton} onPress={startAnalysis} activeOpacity={0.85}>
          <LinearGradient colors={["#43cea2", "#185a9d"]} style={styles.landingStartButtonGradient}>
            <Ionicons name="camera" size={24} color="white" />
            <Text style={styles.landingStartButtonText}>Start 360° Analysis</Text>
          </LinearGradient>
        </TouchableOpacity>
        <TouchableOpacity style={styles.landingStartButton} onPress={() => setShowBuffering(true)} activeOpacity={0.85}>
          <LinearGradient colors={["#43cea2", "#185a9d"]} style={styles.landingStartButtonGradient}>
            <Ionicons name="car-sport" size={24} color="white" />
            <Text style={styles.landingStartButtonText}>Go to Buffering Screen</Text>
          </LinearGradient>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  scrollContent: {
    paddingBottom: 40,
  },
  header: {
    paddingTop: Platform.OS === 'ios' ? 40 : 20,
    paddingBottom: 30,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    marginBottom: 30,
  },
  headerContent: {
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: 'white',
    marginTop: 15,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 16,
    color: 'rgba(255,255,255,0.9)',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 22,
  },
  processSection: {
    marginBottom: 30,
    paddingHorizontal: 20,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 20,
  },
  stepsContainer: {
    gap: 15,
  },
  stepCard: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
    borderLeftWidth: 4,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepIconContainer: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  stepContent: {
    flex: 1,
  },
  stepCardTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  stepDescription: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  instructionsSection: {
    marginBottom: 30,
    paddingHorizontal: 20,
  },
  instructionsList: {
    gap: 15,
  },
  instructionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 15,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  checkmarkContainer: {
    marginRight: 12,
  },
  instructionText: {
    fontSize: 16,
    color: '#333',
    flex: 1,
  },
  startButton: {
    marginHorizontal: 20,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#2196F3',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  startButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
    gap: 12,
  },
  startButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
  cameraContainer: {
    flex: 1,
    backgroundColor: 'black',
  },
  cameraWrapper: {
    flex: 1,
    position: 'relative',
  },
  cameraHeader: {
    paddingTop: Platform.OS === 'ios' ? 40 : 20,
    paddingBottom: 20,
    paddingHorizontal: 20,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepInfo: {
    alignItems: 'center',
  },
  stepText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '500',
  },
  stepTitle: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 2,
  },
  flipButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  instructionsOverlay: {
    display: 'none', // Hide the old overlay
  },
  instructionsText: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 22,
  },
  cameraControls: {
    position: 'absolute',
    bottom: 50,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  recordButtonContainer: {
    alignItems: 'center',
  },
  recordButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#FF4444',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: 'white',
  },
  recordingButton: {
    backgroundColor: '#FF6B6B',
  },
  recordingText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
  },
  stencilOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  stencilImage: {
    width: '230%',
    height: '230%',
    alignSelf: 'center',
    opacity: 0.7,
    marginTop: 120,
    marginLeft: -40,
  },
  stencilImageBottom: {
    width: '230%',
    height: '230%',
    alignSelf: 'center',
    opacity: 0.7,
    marginTop: 120,
    marginLeft: -40,
  },
  overlayTop: {
    display: 'none', // Remove overlay top
  },
  stepInfoTop: {
    display: 'none',
  },
  stepTextTop: {
    display: 'none',
  },
  stepTitleTop: {
    display: 'none',
  },
  instructionsTextTop: {
    display: 'none',
  },
  stepTitleOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    alignItems: 'center',
    paddingTop: 24,
  },
  stepTitleText: {
    color: '#2196F3',
    fontSize: 22,
    fontWeight: 'bold',
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  cameraControlsRight: {
    position: 'absolute',
    top: '50%',
    right: 30,
    transform: [{ translateY: -40 }], // Adjust for button height
    alignItems: 'flex-end',
    zIndex: 40,
  },
  landingContainer: {
    flex: 1,
    backgroundColor: '#10141a',
  },
  gradientBg: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 0,
    backgroundColor: 'transparent',
  },
  landingScrollContent: {
    paddingBottom: 40,
    paddingTop: 40,
    alignItems: 'center',
    zIndex: 1,
  },
  logoContainer: {
    alignItems: 'center',
    marginTop: 30,
    marginBottom: 30,
  },
  logoImage: {
    width: 200,
    height: 200,
    marginBottom: 16,
  },
  logoText: {
    fontSize: 48,
    fontWeight: 'bold',
    color: 'white',
    letterSpacing: 3,
  },
  landingHeaderCard: {
    marginTop: 20,
    marginBottom: 24,
    padding: 28,
    borderRadius: 24,
    backgroundColor: 'rgba(30,40,60,0.85)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 8,
    alignItems: 'center',
    width: '92%',
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.12)',
  },
  landingTitle: {
    fontSize: 32,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    marginBottom: 6,
  },
  landingSubtitle: {
    fontSize: 20,
    fontWeight: 'bold',
    textAlign: 'center',
    backgroundColor: 'transparent',
    color: '#43cea2',
    marginBottom: 10,
  },
  landingDesc: {
    fontSize: 16,
    color: '#cbd5e1',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 2,
    lineHeight: 22,
  },
  landingCard: {
    width: '92%',
    backgroundColor: 'rgba(30,40,60,0.85)',
    borderRadius: 20,
    padding: 22,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
  },
  landingSectionTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#43cea2',
    marginBottom: 18,
    textAlign: 'center',
  },
  landingStepsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 16,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  landingStepCard: {
    backgroundColor: 'rgba(16,20,26,0.92)',
    borderRadius: 16,
    padding: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.08)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
    minWidth: 160,
    maxWidth: 200,
    marginHorizontal: 4,
  },
  landingStepIconBg: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(67,206,162,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  landingStepTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 2,
    textAlign: 'center',
  },
  landingStepDesc: {
    fontSize: 13,
    color: '#cbd5e1',
    textAlign: 'center',
    marginBottom: 2,
  },
  landingStartButton: {
    width: '92%',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#43cea2',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
    marginTop: 10,
  },
  landingStartButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
    gap: 12,
    borderRadius: 16,
  },
  landingStartButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  cameraHeaderNew: {
    paddingTop: Platform.OS === 'ios' ? 40 : 20,
    paddingBottom: 20,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    backgroundColor: 'transparent',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    marginBottom: 0,
    zIndex: 20,
  },
  backButtonNew: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    backgroundColor: 'transparent',
    borderWidth: 0,
    shadowColor: 'transparent',
    elevation: 0,
  },
  cameraControlsRightNew: {
    position: 'absolute',
    top: '50%',
    right: 30,
    transform: [{ translateY: -40 }],
    alignItems: 'flex-end',
    zIndex: 40,
  },
  recordButtonNew: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(67,206,162,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: '#43cea2',
    shadowColor: '#43cea2',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 6,
  },
  recordingButtonNew: {
    backgroundColor: '#e53935',
    borderColor: '#fff',
  },
  recordingTextNew: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
    backgroundColor: 'rgba(229,57,53,0.85)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
    alignSelf: 'flex-end',
    marginRight: 4,
  },
  damageSubmittedContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(16,20,26,0.92)',
  },
  damageSubmittedText: {
    color: '#43cea2',
    fontSize: 28,
    fontWeight: 'bold',
    textAlign: 'center',
    padding: 24,
    borderRadius: 16,
    backgroundColor: 'rgba(30,40,60,0.85)',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.12)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 8,
  },
  damageSubmittedSubtext: {
    color: '#cbd5e1',
    fontSize: 16,
    marginTop: 8,
  },
  positionGuideOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 20,
  },
  positionGuideContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '80%',
    marginTop: 20,
  },
  positionIndicator: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  positionStencil: {
    width: '100%',
    height: '100%',
  },
  positionLabel: {
    fontSize: 12,
    marginTop: 5,
  },
  currentStencilOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 25,
  },
  currentStencilContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 4,
    borderColor: 'transparent',
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  currentStencil: {
    width: '100%',
    height: '100%',
  },
  progressContainer: {
    position: 'absolute',
    bottom: 100,
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 30,
  },
  progressBar: {
    width: '100%',
    height: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 5,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 5,
    backgroundColor: '#43cea2',
  },
  progressText: {
    color: '#fff',
    fontSize: 14,
    marginTop: 5,
  },
  instructionsContainer: {
    position: 'absolute',
    bottom: 150,
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 30,
  },
  instructionTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  instructionSubtitle: {
    color: '#cbd5e1',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  recordButtonDisabled: {
    opacity: 0.5,
  },
  demoControls: {
    position: 'absolute',
    bottom: 100,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 30,
  },
  demoButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#fff',
  },
  // Position indicator styles
  position1: {
    transform: [{ translateX: -120 }, { translateY: -120 }],
  },
  position2: {
    transform: [{ translateX: 120 }, { translateY: -120 }],
  },
  position3: {
    transform: [{ translateX: 120 }, { translateY: 120 }],
  },
  position4: {
    transform: [{ translateX: -120 }, { translateY: 120 }],
  },
  // Position status styles
  positionpending: {
    borderColor: '#e53935',
    backgroundColor: 'rgba(229,57,53,0.2)',
  },
  positiondetecting: {
    borderColor: '#FF9800',
    backgroundColor: 'rgba(255,152,0,0.2)',
  },
  positionready: {
    borderColor: '#4CAF50',
    backgroundColor: 'rgba(76,175,80,0.2)',
  },
  positionrecording: {
    borderColor: '#FFD700',
    backgroundColor: 'rgba(255,215,0,0.2)',
  },
  positioncompleted: {
    borderColor: '#4CAF50',
    backgroundColor: 'rgba(76,175,80,0.3)',
  },
  positionidle: {
    borderColor: '#e53935',
    backgroundColor: 'rgba(229,57,53,0.2)',
  },
  // New styles for the redesigned UI
  mainStencilOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 25,
  },
  mainStencilContainer: {
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 4,
    borderColor: 'transparent',
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainStencil: {
    width: '100%',
    height: '100%',
  },
  sideGuidancePanel: {
    position: 'absolute',
    top: 100,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(16,20,26,0.95)',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
    zIndex: 35,
  },
  progressIndicators: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 15,
  },
  progressIndicator: {
    alignItems: 'center',
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  progressNumber: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 4,
  },
  progressLabel: {
    fontSize: 12,
    color: '#cbd5e1',
  },
  progressCompleted: {
    borderColor: '#4CAF50',
    backgroundColor: 'rgba(76,175,80,0.3)',
  },
  progressRecording: {
    borderColor: '#FFD700',
    backgroundColor: 'rgba(255,215,0,0.3)',
  },
  progressReady: {
    borderColor: '#4CAF50',
    backgroundColor: 'rgba(76,175,80,0.2)',
  },
  compactProgressContainer: {
    width: '100%',
    height: 20,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 10,
    marginBottom: 15,
    overflow: 'hidden',
  },
  compactProgressBar: {
    height: '100%',
    backgroundColor: '#43cea2',
    borderRadius: 10,
  },
  compactProgressFill: {
    height: '100%',
    borderRadius: 10,
    backgroundColor: '#43cea2',
  },
  compactProgressText: {
    color: '#fff',
    fontSize: 12,
    textAlign: 'right',
    paddingRight: 5,
  },
  currentPositionInfo: {
    alignItems: 'center',
    marginBottom: 15,
  },
  currentPositionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 4,
  },
  currentPositionStatus: {
    fontSize: 14,
    color: '#cbd5e1',
  },
  instructionsPanel: {
    backgroundColor: 'rgba(16,20,26,0.95)',
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
    zIndex: 35,
  },
  autoRecordingIndicator: {
    position: 'absolute',
    bottom: 100,
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(16,20,26,0.95)',
    borderRadius: 20,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
    zIndex: 35,
  },
  autoRecordingPulse: {
    transform: [{ scale: 1 }],
  },
  autoRecordingText: {
    color: '#fff',
    fontSize: 14,
    marginLeft: 8,
  },
  progressNumberCompleted: {
    color: '#4CAF50',
  },
  progressLabelCompleted: {
    color: '#4CAF50',
  },
  // New styles for the redesigned UI
  carStencilOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 25,
  },
  carStencilContainer: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    right: 0, // full screen width - no right margin needed
    width: undefined,
    height: undefined,
    borderRadius: 0,
    borderWidth: 0,
    borderColor: 'transparent',
    backgroundColor: 'rgba(0,0,0,0.04)',
    alignItems: 'stretch',
    justifyContent: 'center',
    zIndex: 20,
  },
  carStencil: {
    width: '100%',
    height: '100%',
    alignSelf: 'stretch',
  },
  landscapeGuidancePanel: {
    position: 'absolute',
    top: 20,
    right: 10,
    width: 50,
    backgroundColor: 'rgba(16,20,26,0.95)',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 0,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
    zIndex: 35,
    alignItems: 'center',
  },
  landscapeProgressIndicators: {
    flexDirection: 'column',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    height: 140,
  },
  landscapeProgressIndicator: {
    alignItems: 'center',
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'transparent',
    marginVertical: 2,
  },
  landscapeProgressNumber: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 0,
  },
  landscapeProgressLabel: {
    fontSize: 7,
    color: '#cbd5e1',
  },
  landscapeProgressCompleted: {
    borderColor: '#4CAF50',
    backgroundColor: 'rgba(76,175,80,0.3)',
  },
  landscapeProgressRecording: {
    borderColor: '#FFD700',
    backgroundColor: 'rgba(255,215,0,0.3)',
  },
  landscapeProgressReady: {
    borderColor: '#4CAF50',
    backgroundColor: 'rgba(76,175,80,0.2)',
  },
  landscapeProgressNumberCompleted: {
    color: '#4CAF50',
  },
  landscapeProgressLabelCompleted: {
    color: '#4CAF50',
  },
  landscapeProgressContainer: {
    alignItems: 'center',
    marginBottom: 15,
  },
  landscapeProgressText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  landscapeCurrentPositionInfo: {
    alignItems: 'center',
    marginBottom: 15,
  },
  landscapeCurrentPositionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 4,
  },
  landscapeCurrentPositionStatus: {
    fontSize: 12,
    color: '#cbd5e1',
  },
  landscapeInstructionsPanel: {
    backgroundColor: 'rgba(16,20,26,0.95)',
    borderRadius: 15,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
  },
  landscapeInstructionText: {
    fontSize: 12,
    color: '#cbd5e1',
    textAlign: 'center',
    lineHeight: 16,
  },
  landscapeBackButton: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 40 : 20,
    left: 20,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  landscapeRecordingControls: {
    position: 'absolute',
    bottom: 50,
    right: 20,
    alignItems: 'center',
    zIndex: 40,
  },
  landscapeRecordButtonContainer: {
    alignItems: 'center',
  },
  landscapeRecordButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(67,206,162,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: '#43cea2',
    shadowColor: '#43cea2',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 6,
  },
  landscapeRecordingButton: {
    backgroundColor: '#e53935',
    borderColor: '#fff',
  },
  landscapeRecordButtonDisabled: {
    opacity: 0.5,
  },
  landscapeRecordingText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
    backgroundColor: 'rgba(229,57,53,0.85)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
  },
  landscapeDemoControls: {
    position: 'absolute',
    bottom: 150,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 30,
  },
  landscapeDemoButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#fff',
  },
  detectionErrorPopup: {
    position: 'absolute',
    top: 80,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 100,
    backgroundColor: 'rgba(229,57,53,0.95)',
    padding: 16,
    borderRadius: 20,
    marginHorizontal: 40,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    borderWidth: 2,
    borderColor: '#fff',
  },
  detectionErrorText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  guidePopup: {
    position: 'absolute',
    top: 140,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 100,
    backgroundColor: 'rgba(67,206,162,0.95)',
    padding: 16,
    borderRadius: 20,
    marginHorizontal: 40,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    borderWidth: 2,
    borderColor: '#fff',
  },
  guidePopupText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  modernGuidePopup: {
    position: 'absolute',
    top: 80,
    alignSelf: 'center',
    width: '80%',
    maxWidth: 400,
    zIndex: 100,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 8,
    },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 16,
    borderWidth: 2,
    borderColor: '#4CAF50',
    borderLeftWidth: 6,
  },
  modernErrorPopup: {
    position: 'absolute',
    top: 80,
    alignSelf: 'center',
    width: '80%',
    maxWidth: 400,
    zIndex: 100,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 8,
    },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 16,
    borderWidth: 2,
    borderColor: '#f44336',
    borderLeftWidth: 6,
  },
  notificationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  notificationIcon: {
    fontSize: 20,
    marginRight: 8,
  },
  notificationTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#333',
    letterSpacing: 0.3,
  },
  notificationContent: {
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modernGuideText: {
    color: '#333',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 0.3,
    flex: 1,
  },
  modernErrorText: {
    color: '#333',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  notificationArrow: {
    marginLeft: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#4CAF50',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  arrowText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  modernRecordingButton: {
    position: 'absolute',
    right: 20,
    bottom: 40,
    zIndex: 10,
  },
  recordButtonInner: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    borderWidth: 3,
    borderColor: '#4CAF50',
  },
  recordingActive: {
    backgroundColor: '#f44336',
    borderColor: '#d32f2f',
  },
  recordButtonIcon: {
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playIcon: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 0,
    borderTopWidth: 6,
    borderBottomWidth: 6,
    borderLeftColor: '#4CAF50',
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    marginLeft: 2,
  },
  stopIcon: {
    width: 12,
    height: 12,
    backgroundColor: '#fff',
    borderRadius: 2,
  },
  professionalGuidanceOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    justifyContent: 'center',
    alignItems: 'center',
    pointerEvents: 'none', // Doesn't interfere with touch
  },
  guidanceContainer: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 25,
    paddingHorizontal: 24,
    paddingVertical: 16,
    maxWidth: '80%',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 8,
    },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  guidanceText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 0.5,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  professionalNotification: {
    position: 'absolute',
    top: 80,
    alignSelf: 'center',
    width: '85%',
    maxWidth: 450,
    zIndex: 100,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 12,
    },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 24,
    borderWidth: 2,
    borderColor: '#4CAF50',
    borderLeftWidth: 8,
  },
  professionalErrorNotification: {
    position: 'absolute',
    top: 80,
    alignSelf: 'center',
    width: '85%',
    maxWidth: 450,
    zIndex: 100,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 12,
    },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 24,
    borderWidth: 2,
    borderColor: '#f44336',
    borderLeftWidth: 8,
  },
  guidanceMessageContainer: {
    position: 'absolute',
    top: 100,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.8)',
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingVertical: 16,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 12,
    zIndex: 1000,
    pointerEvents: 'none',
  },
  guidanceMessageText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
});

