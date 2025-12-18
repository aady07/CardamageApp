import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Image, Modal, Platform, ScrollView, Share, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { generateAndShareReport } from '../utils/reportGenerator';

const { width, height } = Dimensions.get('window');

const DAMAGE_PHOTOS = [

  require('../assets/images/1.png'),
  require('../assets/images/2.png'),

];

const ESTIMATE_BREAKDOWN = [
  { label: 'Outer Door', price: 8000, icon: 'car-door' },
  { label: 'Paint', price: 3000, icon: 'format-paint' },
  { label: 'Labor', price: 1000, icon: 'hammer-wrench' },
];

// Helpers to adapt API response to UI
function parsePriceRangeToMean(priceRange: string): number {
  if (!priceRange) return 0;
  const cleaned = priceRange.replace(/[^0-9\-]/g, '');
  const parts = cleaned
    .split('-')
    .map((v) => parseInt(v, 10))
    .filter((n) => !isNaN(n));
  if (parts.length === 0) return 0;
  if (parts.length === 1) return parts[0];
  const [min, max] = [Math.min(parts[0], parts[1]), Math.max(parts[0], parts[1])];
  return Math.round((min + max) / 2);
}

function confidenceToPercent(confidence?: string): number {
  const c = (confidence || '').toLowerCase();
  if (c.startsWith('low')) return 40;
  if (c.startsWith('medium')) return 65;
  if (c.startsWith('high')) return 90;
  return 75;
}

function deriveFromResults(results?: any[]) {
  if (!results || results.length === 0) {
    const breakdown = ESTIMATE_BREAKDOWN.map((e) => ({ label: e.label, mean: e.price }));
    const totalMean = breakdown.reduce((sum, b) => sum + b.mean, 0);
    return { breakdown, totalMean, avgConfidencePercent: 85 };
  }
  const breakdown = results.map((item) => ({ label: item.part, mean: parsePriceRangeToMean(item.price) }));
  const totalMean = breakdown.reduce((sum, b) => sum + b.mean, 0);
  const avgConfidencePercent = Math.round(
    results.reduce((acc, r) => acc + confidenceToPercent(r.confidence), 0) / results.length
  );
  return { breakdown, totalMean, avgConfidencePercent };
}

export default function DamageReportV2({ results }: any) {
  // Animated progress
  const progressAnim = useRef(new Animated.Value(0)).current;
  const [progress, setProgress] = useState(0);
  const [verified, setVerified] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<number | null>(null);
  const [buttonScale] = useState(new Animated.Value(1));
  const [estimateAnim] = useState(new Animated.Value(0));
  const [estimate, setEstimate] = useState(0);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(50)).current;
  const [derived, setDerived] = useState<{ breakdown: { label: string; mean: number }[]; totalMean: number; avgConfidencePercent: number } | null>(null);

  // Derive UI data from results
  useEffect(() => {
    setDerived(deriveFromResults(results));
  }, [results]);

  // Entry animations
  useEffect(() => {
    // Initial fade in animation
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 800,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 800,
        useNativeDriver: true,
      })
    ]).start();
  }, []);

  // Progress animation to derived confidence
  useEffect(() => {
    if (!derived) return;
    const target = derived.avgConfidencePercent;
    const timer = setTimeout(() => {
      Animated.timing(progressAnim, {
        toValue: target,
        duration: 1200,
        useNativeDriver: false,
      }).start(() => {
        setVerified(true);
        setTimeout(() => setShowCheck(true), 200);
      });
    }, 300);
    progressAnim.addListener(({ value }) => setProgress(value));
    return () => {
      clearTimeout(timer);
      progressAnim.removeAllListeners();
    };
  }, [derived]);

  // Animate estimate count-up to derived total
  useEffect(() => {
    if (!derived) return;
    const timer = setTimeout(() => {
      Animated.timing(estimateAnim, {
        toValue: derived.totalMean,
        duration: 1200,
        useNativeDriver: false,
      }).start();
    }, 500);
    estimateAnim.addListener(({ value }) => setEstimate(Math.round(value)));
    return () => {
      clearTimeout(timer);
      estimateAnim.removeAllListeners();
    };
  }, [derived]);

  // Button press effect
  const handleButtonPressIn = () => {
    Animated.spring(buttonScale, { toValue: 0.95, useNativeDriver: true }).start();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };
  const handleButtonPressOut = () => {
    Animated.spring(buttonScale, { toValue: 1, useNativeDriver: true }).start();
  };

  // Generate report handler
  const handleDownloadReport = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const items = (derived?.breakdown || []).map((b) => ({ part: b.label, price: b.mean }));
      const photoModules = DAMAGE_PHOTOS as unknown as number[];
      await generateAndShareReport({
        claimId: 'N/A',
        vehicleMake: 'User Entered',
        vehicleModel: 'User Entered',
        total: derived?.totalMean,
        items,
        photoModules,
      });
    } catch (e) {
    }
  };

  // Photo carousel
  const handlePhotoPress = (idx: number) => {
    setSelectedPhoto(idx);
    Haptics.selectionAsync();
  };
  const handlePhotoClose = () => setSelectedPhoto(null);
  const handleCarouselScroll = (e: any) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / (width * 0.8));
    setCarouselIndex(idx);
  };

  // Parallax effect for card
  const parallax = useRef(new Animated.Value(0)).current;
  const handleScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { y: parallax } } }],
    { useNativeDriver: false }
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#0A0E1A' }}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0E1A" />
      
      {/* Modern gradient background */}
      <LinearGradient 
        colors={["#0A0E1A", "#1A1F2E", "#0A0E1A"]} 
        style={StyleSheet.absoluteFill}
        start={{x:0, y:0}}
        end={{x:1, y:1}}
      />
      
      
      {/* Header */}
      <Animated.View style={[styles.header, { 
        opacity: fadeAnim,
        transform: [{ translateY: slideAnim }]
      }]}>
        <TouchableOpacity style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Damage Assessment</Text>
        <TouchableOpacity style={styles.menuButton}>
          <Feather name="more-vertical" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </Animated.View>

      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={handleScroll}
        style={{ opacity: fadeAnim }}
      >
        {/* Status Card */}
        <Animated.View style={[styles.statusCard, {
          transform: [{ translateY: slideAnim }]
        }]}>
          <View style={styles.statusHeader}>
            <View style={styles.statusIconContainer}>
              <MaterialCommunityIcons name="car-side" size={32} color="#4F46E5" />
            </View>
            <View style={styles.statusInfo}>
              <Text style={styles.statusTitle}>Vehicle Inspection</Text>
              <Text style={styles.statusSubtitle}>Analysis Complete</Text>
            </View>
            {showCheck && (
              <Animated.View style={styles.verifiedBadgeNew}>
                <Ionicons name="checkmark-circle" size={20} color="#10B981" />
                <Text style={styles.verifiedTextNew}>Verified</Text>
              </Animated.View>
            )}
          </View>
        </Animated.View>

        {/* Progress Section */}
        <View style={styles.progressSection}>
          <Text style={styles.sectionTitleNew}>Assessment Progress</Text>
          <View style={styles.progressCardNew}>
            <View style={styles.progressContent}>
              <View style={styles.progressInfo}>
                <Text style={styles.progressLabel}>Verification Status</Text>
                <Text style={styles.progressPercentage}>{Math.round(progress)}%</Text>
              </View>
              <View style={styles.progressCircleContainer}>
                <Svg width={80} height={80}>
                  <Circle 
                    cx={40} 
                    cy={40} 
                    r={35} 
                    stroke="#1F2937" 
                    strokeWidth={6} 
                    fill="none" 
                  />
                  <Circle 
                    cx={40} 
                    cy={40} 
                    r={35} 
                    stroke="#4F46E5" 
                    strokeWidth={6} 
                    fill="none" 
                    strokeDasharray={219.91} 
                    strokeDashoffset={219.91 - (219.91 * progress) / 100} 
                    strokeLinecap="round"
                    transform="rotate(-90 40 40)"
                  />
                </Svg>
                {showCheck && (
                  <View style={styles.checkmarkContainer}>
                    <Ionicons name="checkmark" size={24} color="#10B981" />
                  </View>
                )}
              </View>
            </View>
          </View>
        </View>

        {/* Damage Alert */}
        <View style={styles.damageAlert}>
          <View style={styles.alertIconWrapper}>
            <Ionicons name="alert-circle" size={24} color="#EF4444" />
          </View>
          <View style={styles.alertContent}>
            <Text style={styles.alertTitle}>Damage Identified</Text>
            <Text style={styles.alertDescription}>
              {(derived?.breakdown || []).length > 0
                ? `Detected parts: ${(derived?.breakdown || []).map(b => b.label).join(', ')}`
                : 'Detected parts will appear here once analysis is complete.'}
            </Text>
          </View>
        </View>

        {/* Photo Gallery */}
        <View style={styles.gallerySection}>
          <Text style={styles.sectionTitleNew}>Damage Documentation</Text>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.photoGallery}
            onScroll={handleCarouselScroll}
            ref={scrollRef}
          >
            {DAMAGE_PHOTOS.map((img, idx) => (
              <TouchableOpacity
                key={idx}
                activeOpacity={0.8}
                onPress={() => handlePhotoPress(idx)}
                style={styles.photoCard}
              >
                <Image source={img} style={styles.photoImage} resizeMode="cover" />
                <LinearGradient
                  colors={['transparent', 'rgba(0,0,0,0.7)']}
                  style={styles.photoGradient}
                />
                <View style={styles.photoLabel}>
                  <Text style={styles.photoLabelText}>Image {idx + 1}</Text>
                  <Feather name="maximize-2" size={18} color="#FFFFFF" />
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
          
          {/* Photo indicators */}
          <View style={styles.photoIndicators}>
            {DAMAGE_PHOTOS.map((_, idx) => (
              <View 
                key={idx} 
                style={[
                  styles.photoIndicator, 
                  carouselIndex === idx && styles.photoIndicatorActive
                ]} 
              />
            ))}
          </View>
        </View>

        {/* Photo Modal */}
        <Modal visible={selectedPhoto !== null} transparent animationType="fade">
          <View style={styles.photoModalWrap}>
            <TouchableOpacity style={styles.photoModalBg} onPress={handlePhotoClose} activeOpacity={1} />
            <Image source={DAMAGE_PHOTOS[selectedPhoto ?? 0]} style={styles.photoModalImg} resizeMode="contain" />
            <TouchableOpacity style={styles.photoModalClose} onPress={handlePhotoClose}>
              <Ionicons name="close" size={28} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </Modal>

        {/* Estimate Breakdown (from response) */}
        <View style={styles.estimateSection}>
          <Text style={styles.sectionTitleNew}>Repair Estimate</Text>
          <View style={styles.estimateCard}>
            {(derived?.breakdown || []).map((item, idx) => (
              <View key={idx} style={styles.estimateItem}>
                <View style={styles.estimateItemLeft}>
                  <View style={styles.estimateIcon}>
                    <MaterialCommunityIcons name={'wrench'} size={20} color="#4F46E5" />
                  </View>
                  <Text style={styles.estimateItemLabel}>{item.label}</Text>
                </View>
                <Text style={styles.estimateItemPrice}>₹{item.mean.toLocaleString()}</Text>
              </View>
            ))}
            
            <View style={styles.estimateDividerNew} />
            
            <View style={styles.estimateTotal}>
              <View style={styles.estimateItemLeft}>
                <View style={[styles.estimateIcon, { backgroundColor: '#10B981' }]}>
                  <Ionicons name="cash-outline" size={20} color="#FFFFFF" />
                </View>
                <Text style={styles.estimateTotalLabel}>Total Amount</Text>
              </View>
              <Animated.Text style={styles.estimateTotalPrice}>₹{(estimate || derived?.totalMean || 0).toLocaleString()}</Animated.Text>
            </View>
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.actionSection}>
          <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
            <TouchableOpacity
              style={styles.primaryButton}
              activeOpacity={0.8}
              onPressIn={handleButtonPressIn}
              onPressOut={handleButtonPressOut}
              onPress={handleDownloadReport}
            >
              <LinearGradient 
                colors={["#4F46E5", "#7C3AED"]} 
                start={{x:0,y:0}} 
                end={{x:1,y:0}} 
                style={styles.primaryButtonGradient}
              >
                <Ionicons name="download-outline" size={22} color="#FFFFFF" />
                <Text style={styles.primaryButtonText}>Download Report</Text>
              </LinearGradient>
            </TouchableOpacity>
          </Animated.View>
          
          <TouchableOpacity style={styles.secondaryButton} onPress={() => Share.share({ message: 'Damage report ready. Please see attached PDF.' })}>
            <Feather name="share-2" size={20} color="#4F46E5" />
            <Text style={styles.secondaryButtonText}>Share Report</Text>
          </TouchableOpacity>
        </View>
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingBottom: 20,
    backgroundColor: 'transparent',
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusCard: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(79,70,229,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  statusInfo: {
    flex: 1,
  },
  statusTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  statusSubtitle: {
    fontSize: 14,
    color: '#9CA3AF',
    fontWeight: '500',
  },
  verifiedBadgeNew: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16,185,129,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
  },
  verifiedTextNew: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
  },
  progressSection: {
    marginHorizontal: 20,
    marginBottom: 24,
  },
  sectionTitleNew: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 16,
    letterSpacing: 0.5,
  },
  progressCardNew: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  progressContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressInfo: {
    flex: 1,
  },
  progressLabel: {
    fontSize: 14,
    color: '#9CA3AF',
    marginBottom: 8,
    fontWeight: '500',
  },
  progressPercentage: {
    fontSize: 32,
    fontWeight: '800',
    color: '#4F46E5',
  },
  progressCircleContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkmarkContainer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  damageAlert: {
    flexDirection: 'row',
    backgroundColor: 'rgba(239,68,68,0.1)',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.2)',
  },
  alertIconWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(239,68,68,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  alertContent: {
    flex: 1,
  },
  alertTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#EF4444',
    marginBottom: 8,
  },
  alertDescription: {
    fontSize: 14,
    color: '#D1D5DB',
    lineHeight: 20,
    fontWeight: '500',
  },
  gallerySection: {
    marginBottom: 24,
  },
  photoGallery: {
    paddingHorizontal: 10,
  },
  photoCard: {
    width: width * 0.8,
    height: width * 0.6,
    borderRadius: 16,
    marginHorizontal: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  photoGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 80,
  },
  photoLabel: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  photoLabelText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  photoIndicators: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  photoIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.3)',
    marginHorizontal: 4,
  },
  photoIndicatorActive: {
    backgroundColor: '#4F46E5',
    width: 24,
  },
  photoModalWrap: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoModalBg: {
    ...StyleSheet.absoluteFillObject,
  },
  photoModalImg: {
    width: width * 0.9,
    height: width * 0.9,
    borderRadius: 20,
  },
  photoModalClose: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 60 : 40,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  estimateSection: {
    marginHorizontal: 20,
    marginBottom: 32,
  },
  estimateCard: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  estimateItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  estimateItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  estimateIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(79,70,229,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  estimateItemLabel: {
    fontSize: 16,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  estimateItemPrice: {
    fontSize: 16,
    color: '#D1D5DB',
    fontWeight: '700',
  },
  estimateDividerNew: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginVertical: 16,
  },
  estimateTotal: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  estimateTotalLabel: {
    fontSize: 18,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  estimateTotalPrice: {
    fontSize: 24,
    color: '#10B981',
    fontWeight: '800',
  },
  actionSection: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  primaryButton: {
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 12,
    shadowColor: '#4F46E5',
    shadowOpacity: 0.3,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  primaryButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    paddingHorizontal: 24,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 8,
    letterSpacing: 0.5,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(79,70,229,0.1)',
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 24,
    borderWidth: 1,
    borderColor: 'rgba(79,70,229,0.3)',
  },
  secondaryButtonText: {
    color: '#4F46E5',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
    letterSpacing: 0.5,
  },
});