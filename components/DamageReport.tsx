import React, { useRef, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Image, TouchableOpacity, Animated, ScrollView, Dimensions, Platform, Share } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { generateAndShareReport } from '../utils/reportGenerator';

const { width, height } = Dimensions.get('window');

const DAMAGE_PHOTOS = [
  require('../assets/images/buffer.png'),
  require('../assets/images/1.png'),
  require('../assets/images/2.png'),
  require('../assets/images/3.png'),
];

export default function DamageReport() {
  // Animated progress
  const progressAnim = useRef(new Animated.Value(0)).current;
  const [progress, setProgress] = useState(0);
  const [verified, setVerified] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<number | null>(null);
  const [buttonScale] = useState(new Animated.Value(1));

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: 100,
      duration: 1200,
      useNativeDriver: false,
    }).start(() => {
      setVerified(true);
      setTimeout(() => setShowCheck(true), 400);
    });
    progressAnim.addListener(({ value }) => setProgress(value));
    return () => progressAnim.removeAllListeners();
  }, []);

  // Button press effect
  const handleButtonPressIn = () => {
    Animated.spring(buttonScale, { toValue: 0.96, useNativeDriver: true }).start();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };
  const handleButtonPressOut = () => {
    Animated.spring(buttonScale, { toValue: 1, useNativeDriver: true }).start();
  };

  // Generate and share PDF
  const handleDownloadReport = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const items = [
        { part: 'Outer Door', price: 12000 },
      ];
      const photoModules = DAMAGE_PHOTOS as unknown as number[];
      await generateAndShareReport({
        claimId: 'N/A',
        vehicleMake: 'User Entered',
        vehicleModel: 'User Entered',
        total: 12000,
        items,
        photoModules,
      });
    } catch (e) {
    }
  };

  // Photo gallery swipe/expand
  const handlePhotoPress = (idx: number) => {
    setSelectedPhoto(idx);
    Haptics.selectionAsync();
  };
  const handlePhotoClose = () => setSelectedPhoto(null);

  return (
    <View style={{ flex: 1, backgroundColor: '#181C23' }}>
      {/* Blurred, glassy background gradient */}
      <LinearGradient colors={["#232946", "#181C23"]} style={StyleSheet.absoluteFill} start={{x:0.5,y:0}} end={{x:0.5,y:1}} />
      <BlurView intensity={60} tint="dark" style={StyleSheet.absoluteFill} />
      <ScrollView contentContainerStyle={{ minHeight: height, alignItems: 'center', justifyContent: 'center', paddingVertical: 40 }} showsVerticalScrollIndicator={false}>
        {/* Glassy Card */}
        <View style={styles.card}>
          {/* Header */}
          <View style={{ alignItems: 'center', marginTop: 18, marginBottom: 10 }}>
            <Ionicons name="car-sport" size={40} color="#6e8efb" style={{ marginBottom: 8 }} />
            <Text style={styles.title}>Damage Report</Text>
            <Text style={styles.subtitle}>360° Vehicle Assessment</Text>
          </View>
          {/* Animated Progress */}
          <View style={{ alignItems: 'center', marginBottom: 18, marginTop: 8 }}>
            <Animated.View style={styles.progressCircleWrap}>
              <Svg width={150} height={150}>
                <Circle cx={75} cy={75} r={66} stroke="#e0e0e0" strokeWidth={13} fill="none" />
                <Circle cx={75} cy={75} r={66} stroke="#6e8efb" strokeWidth={13} fill="none" strokeDasharray={414.69} strokeDashoffset={414.69 - (414.69 * progress) / 100} strokeLinecap="round" />
              </Svg>
              <Text style={styles.progressText}>{Math.round(progress)}%</Text>
              {/* Animated checkmark badge */}
              {showCheck && (
                <Animated.View style={styles.verifiedBadge}>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <Text style={styles.verifiedText}>Verified</Text>
                </Animated.View>
              )}
            </Animated.View>
            <Text style={styles.confidenceLabel}>Verification Confidence</Text>
          </View>
          {/* Status pill */}
          <View style={styles.statusPill}>
            <Ionicons name="alert-circle" size={22} color="#fff" style={{ marginRight: 8 }} />
            <Text style={styles.statusText}>Damage Detected</Text>
          </View>
          {/* Photo Gallery */}
          <Text style={styles.sectionTitle}>Damage Photos</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoGallery}>
            {DAMAGE_PHOTOS.map((img, idx) => (
              <TouchableOpacity
                key={idx}
                activeOpacity={0.85}
                onPress={() => handlePhotoPress(idx)}
                style={styles.photoThumbWrap}
              >
                <Image source={img} style={styles.photoThumb} resizeMode="cover" />
                <View style={styles.photoOverlay} />
                <Ionicons name="expand" size={18} color="#fff" style={styles.photoExpandIcon} />
              </TouchableOpacity>
            ))}
          </ScrollView>
          {/* Expanded Photo Modal */}
          {selectedPhoto !== null && (
            <View style={styles.photoModalWrap}>
              <TouchableOpacity style={styles.photoModalBg} onPress={handlePhotoClose} activeOpacity={1} />
              <Image source={DAMAGE_PHOTOS[selectedPhoto]} style={styles.photoModalImg} resizeMode="contain" />
              <TouchableOpacity style={styles.photoModalClose} onPress={handlePhotoClose}>
                <Ionicons name="close" size={32} color="#fff" />
              </TouchableOpacity>
            </View>
          )}
          {/* Repair Estimate Card */}
          <View style={styles.estimateCard}>
            <Ionicons name="construct" size={28} color="#6e8efb" style={{ marginRight: 14 }} />
            <View>
              <Text style={styles.estimateLabel}>Outer Door</Text>
              <Text style={styles.estimatePrice}>Rs 12,000</Text>
            </View>
          </View>
          {/* Download/Share Button */}
          <Animated.View style={{ transform: [{ scale: buttonScale }], alignSelf: 'center', marginTop: 18, width: '100%' }}>
            <TouchableOpacity
              style={styles.downloadBtn}
              activeOpacity={0.85}
              onPressIn={handleButtonPressIn}
              onPressOut={handleButtonPressOut}
              onPress={handleDownloadReport}
            >
              <LinearGradient colors={["#6e8efb", "#43cea2"]} start={{x:0,y:0}} end={{x:1,y:0}} style={styles.downloadBtnGradient}>
                <Ionicons name="download" size={24} color="#fff" style={{ marginRight: 10 }} />
                <Text style={styles.downloadBtnText}>Download/Share Report</Text>
              </LinearGradient>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '92%',
    maxWidth: 430,
    borderRadius: 36,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.18)',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
    alignItems: 'center',
    padding: 0,
    marginBottom: 0,
    zIndex: 3,
    overflow: 'visible',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: 'white',
    textAlign: 'center',
    letterSpacing: 0.2,
    fontFamily: Platform.OS === 'ios' ? 'System' : 'Poppins_700Bold',
  },
  subtitle: {
    fontSize: 16,
    color: '#cbd5e1',
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 2,
    letterSpacing: 0.1,
  },
  progressCircleWrap: {
    width: 150,
    height: 150,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    backgroundColor: 'rgba(110,142,251,0.10)',
    borderRadius: 75,
    shadowColor: '#6e8efb',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  progressText: {
    fontSize: 38,
    fontWeight: 'bold',
    color: '#6e8efb',
    position: 'absolute',
    alignSelf: 'center',
    top: 54,
    left: 0,
    right: 0,
    textAlign: 'center',
    textShadowColor: '#fff',
    textShadowOffset: {width:0, height:2},
    textShadowRadius: 8,
  },
  verifiedBadge: {
    position: 'absolute',
    top: 18,
    right: 18,
    backgroundColor: '#6e8efb',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
    shadowColor: '#6e8efb',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    flexDirection: 'row',
    alignItems: 'center',
    opacity: 1,
    transform: [{ scale: 1 }],
  },
  verifiedText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 13,
    marginLeft: 4,
  },
  confidenceLabel: {
    fontSize: 15,
    color: '#fff',
    marginTop: 2,
    fontWeight: '700',
    letterSpacing: 0.2,
    textShadowColor: '#232946cc',
    textShadowOffset: {width:0, height:1},
    textShadowRadius: 6,
    opacity: 0.85,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e53935',
    borderRadius: 18,
    paddingHorizontal: 26,
    paddingVertical: 10,
    marginBottom: 18,
    shadowColor: '#e53935',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
    alignSelf: 'center',
  },
  statusText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 20,
    letterSpacing: 0.2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
    marginTop: 12,
    marginBottom: 10,
    alignSelf: 'flex-start',
    letterSpacing: 0.2,
    textShadowColor: '#232946cc',
    textShadowOffset: {width:0, height:1},
    textShadowRadius: 6,
    paddingLeft: 18,
  },
  photoGallery: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    marginBottom: 24,
  },
  photoThumbWrap: {
    width: 90,
    height: 90,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.13)',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    shadowColor: '#3a3a8c',
    shadowOpacity: 0.10,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    marginHorizontal: 7,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  photoThumb: {
    width: '100%',
    height: '100%',
    borderRadius: 18,
  },
  photoOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.08)',
    borderRadius: 18,
  },
  photoExpandIcon: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    backgroundColor: 'rgba(110,142,251,0.85)',
    borderRadius: 12,
    padding: 2,
  },
  photoModalWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 100,
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoModalBg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.85)',
  },
  photoModalImg: {
    width: width * 0.85,
    height: width * 0.85,
    borderRadius: 24,
    alignSelf: 'center',
    marginTop: 40,
  },
  photoModalClose: {
    position: 'absolute',
    top: 60,
    right: 30,
    backgroundColor: 'rgba(30,40,60,0.85)',
    borderRadius: 20,
    padding: 4,
  },
  estimateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 14,
    shadowColor: '#6e8efb',
    shadowOpacity: 0.10,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    marginBottom: 24,
    marginTop: 8,
    width: '90%',
    alignSelf: 'center',
  },
  estimateLabel: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '700',
    letterSpacing: 0.2,
    marginBottom: 2,
  },
  estimatePrice: {
    fontSize: 28,
    fontWeight: '900',
    color: '#6e8efb',
    letterSpacing: 0.2,
    textShadowColor: '#fff',
    textShadowOffset: {width:0, height:2},
    textShadowRadius: 8,
  },
  downloadBtn: {
    borderRadius: 18,
    overflow: 'hidden',
    shadowColor: '#6e8efb',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
    width: '100%',
  },
  downloadBtnGradient: {
    borderRadius: 18,
    paddingVertical: 18,
    paddingHorizontal: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    position: 'relative',
    width: '100%',
  },
  downloadBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 20,
    letterSpacing: 0.2,
    textShadowColor: '#fff8',
    textShadowOffset: {width:0, height:2},
    textShadowRadius: 8,
  },
}); 