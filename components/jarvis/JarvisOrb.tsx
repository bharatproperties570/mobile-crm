import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Animated,
  Dimensions,
  PanResponder,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import jarvisMobileService from '@/services/jarvis.service';
import { useTheme } from '@/context/ThemeContext';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export const JARVIS_ORB_POS_KEY = '@jarvis_orb_position_v1';
const ORB_SIZE = 58;
const DEFAULT_ORB_RIGHT = 20;
const DEFAULT_ORB_BOTTOM = 84;
const EDGE_MARGIN = 10;

export function clampOrbOffset(
  x: number,
  y: number,
  winWidth: number,
  winHeight: number,
  topInset = 0,
  bottomInset = 0
): { x: number; y: number } {
  const minX = -(Math.max(0, winWidth - ORB_SIZE - DEFAULT_ORB_RIGHT - EDGE_MARGIN));
  const maxX = DEFAULT_ORB_RIGHT - EDGE_MARGIN;
  const minY = -(Math.max(0, winHeight - ORB_SIZE - DEFAULT_ORB_BOTTOM - topInset - EDGE_MARGIN));
  const maxY = Math.max(0, DEFAULT_ORB_BOTTOM - Math.max(bottomInset, EDGE_MARGIN));

  return {
    x: Math.min(maxX, Math.max(minX, Number.isFinite(x) ? x : 0)),
    y: Math.min(maxY, Math.max(minY, Number.isFinite(y) ? y : 0)),
  };
}

const QUICK_COMMANDS = [
  "Puri sales team ki performance batao",
  "Mohali team ka status kya hai?",
  "Daily briefing batao",
  "Kya proactive suggestions hain?",
  "Naya lead banao Suresh 9876543210 1.5 Cr Sector 68",
  "Kal 3 baje site visit schedule karo"
];

export const JarvisOrb: React.FC = () => {
  const router = useRouter();
  const { theme } = useTheme();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [modalVisible, setModalVisible] = useState(false);
  const [status, setStatus] = useState<'idle' | 'processing' | 'streaming' | 'speaking'>('idle');
  const [inputText, setInputText] = useState('');
  const [speechResponse, setSpeechResponse] = useState('');
  const [displayData, setDisplayData] = useState<any>(null);
  const [pendingAction, setPendingAction] = useState<any>(null);
  const [isDrivingMode, setIsDrivingMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Animations & Draggable Position State
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const currentOffsetRef = useRef({ x: 0, y: 0 });
  const dragStartRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const lastDragEndAtRef = useRef(0);
  const boundsRef = useRef({ winWidth, winHeight, top: insets?.top ?? 0, bottom: insets?.bottom ?? 0 });
  boundsRef.current = { winWidth, winHeight, top: insets?.top ?? 0, bottom: insets?.bottom ?? 0 };

  // Restore saved position and clamp cleanly on screen size changes
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(JARVIS_ORB_POS_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          const clamped = clampOrbOffset(
            parsed.x,
            parsed.y,
            boundsRef.current.winWidth,
            boundsRef.current.winHeight,
            boundsRef.current.top,
            boundsRef.current.bottom
          );
          currentOffsetRef.current = clamped;
          pan.setValue(clamped);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [pan]);

  useEffect(() => {
    const clamped = clampOrbOffset(
      currentOffsetRef.current.x,
      currentOffsetRef.current.y,
      winWidth,
      winHeight,
      insets?.top ?? 0,
      insets?.bottom ?? 0
    );
    if (clamped.x !== currentOffsetRef.current.x || clamped.y !== currentOffsetRef.current.y) {
      currentOffsetRef.current = clamped;
      pan.setValue(clamped);
    }
  }, [winWidth, winHeight, insets?.top, insets?.bottom, pan]);

  const finishDrag = useCallback((dx: number, dy: number) => {
    if (!isDraggingRef.current) return;
    const rawX = dragStartRef.current.x + dx;
    const rawY = dragStartRef.current.y + dy;
    const clamped = clampOrbOffset(
      rawX,
      rawY,
      boundsRef.current.winWidth,
      boundsRef.current.winHeight,
      boundsRef.current.top,
      boundsRef.current.bottom
    );
    currentOffsetRef.current = clamped;
    pan.setValue(clamped);
    isDraggingRef.current = false;
    lastDragEndAtRef.current = Date.now();
    setIsDragging(false);
    AsyncStorage.setItem(JARVIS_ORB_POS_KEY, JSON.stringify(clamped)).catch(() => {});
  }, [pan]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gestureState) =>
          Math.hypot(gestureState.dx, gestureState.dy) > 6,
        onMoveShouldSetPanResponderCapture: (_evt, gestureState) =>
          Math.hypot(gestureState.dx, gestureState.dy) > 6,
        onPanResponderGrant: () => {
          isDraggingRef.current = true;
          setIsDragging(true);
          dragStartRef.current = { ...currentOffsetRef.current };
          Haptics.selectionAsync?.().catch?.(() => {});
        },
        onPanResponderMove: (_evt, gestureState) => {
          const clamped = clampOrbOffset(
            dragStartRef.current.x + gestureState.dx,
            dragStartRef.current.y + gestureState.dy,
            boundsRef.current.winWidth,
            boundsRef.current.winHeight,
            boundsRef.current.top,
            boundsRef.current.bottom
          );
          currentOffsetRef.current = clamped;
          pan.setValue(clamped);
        },
        onPanResponderRelease: (_evt, gestureState) => {
          finishDrag(gestureState.dx, gestureState.dy);
        },
        onPanResponderTerminate: (_evt, gestureState) => {
          finishDrag(gestureState.dx, gestureState.dy);
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [pan, finishDrag]
  );

  useEffect(() => {
    // Ambient breathing pulse animation
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.08,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
      ])
    );

    // Subtle rotation for arc-reactor ring
    const rotateLoop = Animated.loop(
      Animated.timing(rotateAnim, {
        toValue: 1,
        duration: 12000,
        useNativeDriver: true,
      })
    );

    pulseLoop.start();
    rotateLoop.start();

    return () => {
      pulseLoop.stop();
      rotateLoop.stop();
    };
  }, [pulseAnim, rotateAnim]);

  const spin = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const handleOpenJarvis = () => {
    if (isDraggingRef.current || Date.now() - lastDragEndAtRef.current < 180) {
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setModalVisible(true);
  };

  const handleCloseJarvis = () => {
    jarvisMobileService.stopSpeaking();
    setStatus('idle');
    setModalVisible(false);
  };

  const executeCommand = async (commandText: string) => {
    const text = commandText.trim();
    if (!text) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setStatus('processing');
    setSpeechResponse('');
    setInputText('');

    const res = await jarvisMobileService.sendCommandStream(text, 'voice', {
      onDelta: ({ accumulated }) => {
        setStatus('streaming');
        setSpeechResponse(accumulated);
      }
    });

    if (res.success) {
      setSpeechResponse(res.speechResponse);
      setDisplayData(res.displayData);

      // Check Tier 2 Confirmation
      if (res.requiresConfirmation && res.pendingAction) {
        setPendingAction({
          actionId: res.actionId,
          ...res.pendingAction
        });
      } else {
        setPendingAction(null);
      }

      setStatus('speaking');
      jarvisMobileService.speak(res.speechResponse, () => {
        setStatus('idle');
      });

      // Handle Mobile Navigation
      if (res.action === 'navigate' && res.targetUrl) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setTimeout(() => {
          setModalVisible(false);
          const page = res.displayData?.page || '';
          if (page === 'leads' || page === 'lead') router.push('/(tabs)/leads');
          else if (page === 'deals' || page === 'deal') router.push('/(tabs)/deals');
          else if (page === 'dashboard' || page === 'home') router.push('/(tabs)');
          else if (page === 'contacts' || page === 'contact') router.push('/(tabs)/contacts');
          else if (page === 'inventory') router.push('/(tabs)/inventory');
          else if (page === 'projects' || page === 'project') router.push('/(tabs)/projects');
          else if (page === 'activities' || page === 'activity') router.push('/(tabs)/activities');
          else if (page === 'booking' || page === 'bookings') router.push('/(tabs)/bookings');
          else if (page === 'communication' || page === 'inbox') router.push('/(tabs)/communication');
          else if (page === 'marketing') router.push('/(tabs)/marketing');
          else router.push('/(tabs)');
        }, 1200);
      }
    } else {
      setSpeechResponse(res.speechResponse || "Sir, command execute nahi ho paayi.");
      setStatus('idle');
    }
  };

  const handleConfirmAction = async (actionId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus('processing');
    const res = await jarvisMobileService.confirmAction(actionId);
    if (res.success) {
      setSpeechResponse(res.speechResponse);
      setPendingAction(null);
      setStatus('speaking');
      jarvisMobileService.speak(res.speechResponse, () => setStatus('idle'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      setSpeechResponse(res.speechResponse || "Error executing action");
      setStatus('idle');
    }
  };

  const handleCancelAction = async (actionId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setStatus('processing');
    const res = await jarvisMobileService.cancelAction(actionId);
    setSpeechResponse(res.speechResponse || "Action cancelled.");
    setPendingAction(null);
    setStatus('speaking');
    jarvisMobileService.speak(res.speechResponse, () => setStatus('idle'));
  };

  /**
   * Phase 4: Fetch & Audio-Play Daily Briefing
   */
  const handleDailyBriefing = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus('processing');
    setSpeechResponse('');
    const res = await jarvisMobileService.getDailyBriefing();
    if (res?.success) {
      setSpeechResponse(res.speechResponse);
      setDisplayData({ type: 'daily_briefing', briefing: res.briefing });
      setStatus('speaking');
      jarvisMobileService.speak(res.speechResponse, () => setStatus('idle'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      setSpeechResponse(res?.speechResponse || "Sir, daily briefing fetch nahi ho saki.");
      setStatus('idle');
    }
  };

  /**
   * Phase 4: Fetch & Audio-Play Proactive Suggestions
   */
  const handleProactiveSuggestions = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus('processing');
    setSpeechResponse('');
    const res = await jarvisMobileService.getProactiveSuggestions();
    if (res?.success) {
      setSpeechResponse(res.speechResponse);
      setDisplayData({ type: 'proactive_suggestions', suggestions: res.suggestions });
      setStatus('speaking');
      jarvisMobileService.speak(res.speechResponse, () => setStatus('idle'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      setSpeechResponse(res?.speechResponse || "Sir, proactive suggestions fetch nahi ho sake.");
      setStatus('idle');
    }
  };

  /**
   * Phase 5: Fetch Team Performance in Manager Mode
   */
  const handleTeamPerformance = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus('processing');
    setSpeechResponse('');
    const res = await jarvisMobileService.getTeamPerformance();
    if (res?.success) {
      setSpeechResponse(res.speechResponse);
      setDisplayData({ type: 'team_performance', ...res });
      setStatus('speaking');
      jarvisMobileService.speak(res.speechResponse, () => setStatus('idle'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      setSpeechResponse(res?.speechResponse || "Sir, team performance fetch nahi ho paayi.");
      setStatus('idle');
    }
  };

  /**
   * Phase 5: Toggle Driving Mode
   */
  const handleToggleDrivingMode = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setIsDrivingMode((prev) => {
      const next = !prev;
      if (next) {
        jarvisMobileService.speak("Driving mode activated. Safety layout engaged, Sir.");
      }
      return next;
    });
  };

  return (
    <>
      {/* ⚛️ FLOATING TRIGGER ORB (Mobile Tab Bar Layer - Draggable) */}
      <Animated.View
        testID="jarvis-floating-orb"
        style={[
          styles.floatingContainer,
          {
            transform: pan.getTranslateTransform(),
          },
          Platform.OS === 'web' ? ({ cursor: isDragging ? 'grabbing' : 'grab', userSelect: 'none' } as any) : null,
        ]}
        pointerEvents="box-none"
        {...panResponder.panHandlers}
      >
        <TouchableOpacity
          onPress={handleOpenJarvis}
          onLongPress={() => {
            if (isDraggingRef.current || Date.now() - lastDragEndAtRef.current < 180) return;
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            setModalVisible(true);
            setTimeout(() => {
              handleDailyBriefing();
            }, 300);
          }}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Jarvis AI Assistant"
          accessibilityHint="Tap to open Jarvis or drag to move"
          style={[styles.orbTouchable, isDragging && styles.orbTouchableDragging]}
        >
          <Animated.View
            style={[
              styles.orbOuterRing,
              {
                transform: [{ scale: pulseAnim }, { rotate: spin }],
              },
            ]}
          />
          <View style={[styles.orbCore, isDragging && styles.orbCoreDragging]}>
            <Ionicons name="hardware-chip-outline" size={24} color="#38bdf8" />
          </View>
        </TouchableOpacity>
      </Animated.View>

      {/* 🌌 JARVIS HUD MODAL */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={handleCloseJarvis}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.hudCard, { backgroundColor: '#090d16' }]}>
            {/* Header */}
            <View style={styles.hudHeader}>
              <View style={styles.hudHeaderTitleBox}>
                <View style={[
                  styles.statusDot,
                  { backgroundColor: status === 'speaking' ? '#10b981' : status === 'processing' ? '#f59e0b' : '#38bdf8' }
                ]} />
                <Text style={styles.hudTitle}>
                  {isDrivingMode ? 'JARVIS // DRIVING MODE 🚗' : 'JARVIS // MOBILE HUD 2.0'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity
                  onPress={handleToggleDrivingMode}
                  style={[styles.closeBtn, isDrivingMode && { backgroundColor: 'rgba(56, 189, 248, 0.25)' }]}
                >
                  <Ionicons name="car-sport" size={18} color={isDrivingMode ? "#38bdf8" : "#94a3b8"} />
                </TouchableOpacity>
                <TouchableOpacity onPress={handleCloseJarvis} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color="#94a3b8" />
                </TouchableOpacity>
              </View>
            </View>

            {isDrivingMode ? (
              /* 🚗 DRIVING SAFETY HUD VIEW (Big Tap Targets, Voice Prioritized) */
              <View style={{ padding: 20, gap: 16 }}>
                {speechResponse ? (
                  <View style={{ backgroundColor: 'rgba(56, 189, 248, 0.12)', borderWidth: 1, borderColor: '#38bdf8', padding: 16, borderRadius: 16 }}>
                    <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700', lineHeight: 22, textAlign: 'center' }}>
                      {speechResponse}
                    </Text>
                  </View>
                ) : (
                  <Text style={{ color: '#94a3b8', fontSize: 14, textAlign: 'center', fontWeight: '600' }}>
                    Hands-free safety mode active. Select a quick action or tap mic:
                  </Text>
                )}

                <View style={{ gap: 12 }}>
                  <TouchableOpacity
                    onPress={handleDailyBriefing}
                    style={{ backgroundColor: '#0284c7', height: 64, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}
                  >
                    <Ionicons name="sunny" size={26} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800' }}>Today's Briefing</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleTeamPerformance}
                    style={{ backgroundColor: '#0f766e', height: 64, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}
                  >
                    <Ionicons name="people" size={26} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800' }}>Team Status</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleProactiveSuggestions}
                    style={{ backgroundColor: '#d97706', height: 64, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}
                  >
                    <Ionicons name="flash" size={26} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800' }}>Proactive Alerts</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleToggleDrivingMode}
                    style={{ backgroundColor: 'rgba(255, 255, 255, 0.08)', height: 50, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                  >
                    <Ionicons name="arrow-back" size={18} color="#94a3b8" />
                    <Text style={{ color: '#cbd5e1', fontSize: 14, fontWeight: '700' }}>Exit Driving Mode</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <>
                {/* Normal Scrollable HUD */}
                <ScrollView
                style={styles.scrollArea}
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
              >
                {/* Jarvis Visual Orb Display */}
                <View style={styles.visualOrbContainer}>
                  <Animated.View
                    style={[
                      styles.largeOrbRing,
                      { transform: [{ scale: pulseAnim }, { rotate: spin }] },
                      (status === 'processing' || status === 'streaming') && { borderColor: '#f59e0b' },
                      status === 'speaking' && { borderColor: '#10b981' },
                    ]}
                  >
                    <View style={styles.largeOrbCore}>
                      {(status === 'processing' || status === 'streaming') ? (
                        <Ionicons name="sync" size={32} color="#f59e0b" />
                      ) : status === 'speaking' ? (
                        <Ionicons name="volume-high" size={32} color="#10b981" />
                      ) : (
                        <Ionicons name="mic-outline" size={32} color="#38bdf8" />
                      )}
                    </View>
                  </Animated.View>
                  <Text style={styles.statusSubtitle}>
                    {status === 'streaming' ? '✨ Streaming response...' :
                     status === 'processing' ? '⚡ Processing command...' :
                     status === 'speaking' ? '🔊 Speaking...' : 'Ready for voice command, Sir'}
                  </Text>
                </View>

                {/* Executive Action Quick Triggers */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: 'rgba(56, 189, 248, 0.15)',
                      borderWidth: 1,
                      borderColor: 'rgba(56, 189, 248, 0.4)',
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 20
                    }}
                    onPress={handleDailyBriefing}
                  >
                    <Ionicons name="sunny" size={15} color="#38bdf8" />
                    <Text style={{ color: '#38bdf8', fontSize: 12, fontWeight: '700' }}>Briefing</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: 'rgba(16, 185, 129, 0.15)',
                      borderWidth: 1,
                      borderColor: 'rgba(16, 185, 129, 0.4)',
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 20
                    }}
                    onPress={handleTeamPerformance}
                  >
                    <Ionicons name="people" size={15} color="#34d399" />
                    <Text style={{ color: '#34d399', fontSize: 12, fontWeight: '700' }}>Team Status</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: 'rgba(245, 158, 11, 0.15)',
                      borderWidth: 1,
                      borderColor: 'rgba(245, 158, 11, 0.4)',
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 20
                    }}
                    onPress={handleProactiveSuggestions}
                  >
                    <Ionicons name="flash" size={15} color="#fbbf24" />
                    <Text style={{ color: '#fbbf24', fontSize: 12, fontWeight: '700' }}>Alerts</Text>
                  </TouchableOpacity>
                </View>

              {/* 🔒 TIER 2 CONFIRMATION CARD */}
              {Boolean(pendingAction) && (
                <View style={styles.confirmationCard}>
                  <View style={styles.confirmationHeader}>
                    <Ionicons name="shield-checkmark" size={18} color="#fbbf24" />
                    <Text style={styles.confirmationBadge}>CONFIRMATION REQUIRED (TIER 2)</Text>
                  </View>
                  <Text style={styles.confirmationSummary}>
                    {pendingAction.summary}
                  </Text>
                  <View style={styles.confirmationActionsRow}>
                    <TouchableOpacity
                      style={styles.confirmBtn}
                      onPress={() => handleConfirmAction(pendingAction.actionId)}
                    >
                      <Ionicons name="checkmark-circle" size={16} color="#fff" />
                      <Text style={styles.confirmBtnText}>Confirm</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.cancelBtn}
                      onPress={() => handleCancelAction(pendingAction.actionId)}
                    >
                      <Ionicons name="close-circle" size={16} color="#f87171" />
                      <Text style={styles.cancelBtnText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.confirmationTip}>
                    Tip: You can also say "Haan" or "Cancel" aloud.
                  </Text>
                </View>
              )}

              {/* Speech Response Box */}
              {Boolean(speechResponse) && (
                <View style={styles.responseBox}>
                  <View style={styles.responseHeader}>
                    <Ionicons name="sparkles" size={16} color="#38bdf8" />
                    <Text style={styles.responseLabel}>JARVIS RESPONSE</Text>
                  </View>
                  <Text style={styles.responseText}>{speechResponse}</Text>
                </View>
              )}

              {/* Metrics Display Grid */}
              {displayData?.type === 'dashboard_metrics' && Boolean(displayData.metrics) && (
                <View style={styles.metricsGrid}>
                  <View style={[styles.metricCard, { borderColor: 'rgba(99, 102, 241, 0.4)' }]}>
                    <Text style={styles.metricLabel}>TOTAL LEADS</Text>
                    <Text style={styles.metricVal}>{displayData.metrics.totalLeads}</Text>
                  </View>
                  <View style={[styles.metricCard, { borderColor: 'rgba(244, 63, 94, 0.4)' }]}>
                    <Text style={styles.metricLabel}>HOT LEADS</Text>
                    <Text style={[styles.metricVal, { color: '#fb7185' }]}>{displayData.metrics.hotLeads}</Text>
                  </View>
                  <View style={[styles.metricCard, { borderColor: 'rgba(16, 185, 129, 0.4)' }]}>
                    <Text style={styles.metricLabel}>ACTIVE DEALS</Text>
                    <Text style={[styles.metricVal, { color: '#34d399' }]}>{displayData.metrics.totalDeals}</Text>
                  </View>
                  <View style={[styles.metricCard, { borderColor: 'rgba(139, 92, 246, 0.4)' }]}>
                    <Text style={styles.metricLabel}>INVENTORY</Text>
                    <Text style={[styles.metricVal, { color: '#c084fc' }]}>{displayData.metrics.totalInventory}</Text>
                  </View>
                </View>
              )}

              {/* Daily Briefing Schedule Cards */}
              {displayData?.type === 'daily_briefing' && Boolean(displayData.briefing) && (
                <View style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.7)',
                  borderWidth: 1,
                  borderColor: 'rgba(56, 189, 248, 0.35)',
                  borderRadius: 16,
                  padding: 14,
                  gap: 10
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: '#38bdf8', fontSize: 12, fontWeight: '800' }}>
                      ☀️ TODAY'S AGENDA
                    </Text>
                    <Text style={{ color: '#94a3b8', fontSize: 11 }}>
                      {displayData.briefing.stats?.todayActivitiesCount || 0} Scheduled
                    </Text>
                  </View>

                  {displayData.briefing.todayActivities?.slice(0, 3).map((act: any, i: number) => (
                    <View key={i} style={{
                      backgroundColor: 'rgba(255, 255, 255, 0.04)',
                      padding: 10,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: 'rgba(56, 189, 248, 0.2)'
                    }}>
                      <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>
                        {act.type === 'Site Visit' ? '🏡' : act.type === 'Call' ? '📞' : '📅'} {act.title}
                      </Text>
                      <Text style={{ color: '#94a3b8', fontSize: 11, marginTop: 2 }}>
                        {act.time || 'Today'} {act.leadName ? `• ${act.leadName}` : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Proactive Suggestions Cards */}
              {displayData?.type === 'proactive_suggestions' && Boolean(displayData.suggestions) && (
                <View style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.7)',
                  borderWidth: 1,
                  borderColor: 'rgba(245, 158, 11, 0.35)',
                  borderRadius: 16,
                  padding: 14,
                  gap: 8
                }}>
                  <Text style={{ color: '#fbbf24', fontSize: 12, fontWeight: '800' }}>
                    ⚡ PROACTIVE RECOMMENDATIONS ({displayData.suggestions.length})
                  </Text>
                  {displayData.suggestions.slice(0, 3).map((sug: any, i: number) => (
                    <View key={i} style={{
                      backgroundColor: 'rgba(255, 255, 255, 0.04)',
                      padding: 10,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: sug.priority === 'urgent' ? 'rgba(239, 68, 68, 0.4)' : 'rgba(245, 158, 11, 0.2)'
                    }}>
                      <Text style={{ color: sug.priority === 'urgent' ? '#f87171' : '#fbbf24', fontSize: 12, fontWeight: '700' }}>
                        {sug.title}
                      </Text>
                      <Text style={{ color: '#cbd5e1', fontSize: 11, marginTop: 2 }}>
                        {sug.reason}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Team Performance Intelligence Card */}
              {displayData?.type === 'team_performance' && Boolean(displayData.kpis) && (
                <View style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.7)',
                  borderWidth: 1,
                  borderColor: '#0284c7',
                  borderRadius: 16,
                  padding: 14,
                  gap: 10
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: '#38bdf8', fontSize: 12, fontWeight: '800' }}>
                      📊 {displayData.teamName?.toUpperCase() || 'TEAM'} PERFORMANCE
                    </Text>
                    <Text style={{ color: '#10b981', fontSize: 11, fontWeight: '700' }}>
                      {displayData.timeframeLabel}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <View style={{ flex: 1, minWidth: '45%', backgroundColor: 'rgba(255, 255, 255, 0.04)', padding: 10, borderRadius: 10 }}>
                      <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '700' }}>DEALS WON</Text>
                      <Text style={{ color: '#34d399', fontSize: 15, fontWeight: '900', marginTop: 2 }}>
                        {displayData.kpis.dealsWonCount} ({displayData.kpis.totalWonValueCr})
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: '45%', backgroundColor: 'rgba(255, 255, 255, 0.04)', padding: 10, borderRadius: 10 }}>
                      <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '700' }}>LEADS PROCESSED</Text>
                      <Text style={{ color: '#fff', fontSize: 15, fontWeight: '900', marginTop: 2 }}>
                        {displayData.kpis.totalLeadsHandled}
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: '45%', backgroundColor: 'rgba(255, 255, 255, 0.04)', padding: 10, borderRadius: 10 }}>
                      <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '700' }}>SITE VISITS</Text>
                      <Text style={{ color: '#fbbf24', fontSize: 15, fontWeight: '900', marginTop: 2 }}>
                        {displayData.kpis.siteVisitsCount}
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: '45%', backgroundColor: 'rgba(255, 255, 255, 0.04)', padding: 10, borderRadius: 10 }}>
                      <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '700' }}>CALLS COMPLETED</Text>
                      <Text style={{ color: '#38bdf8', fontSize: 15, fontWeight: '900', marginTop: 2 }}>
                        {displayData.kpis.callsCount}
                      </Text>
                    </View>
                  </View>

                  {Boolean(displayData.topPerformers?.length) && (
                    <View style={{ borderTopWidth: 1, borderTopColor: 'rgba(56, 189, 248, 0.2)', paddingTop: 8 }}>
                      <Text style={{ color: '#94a3b8', fontSize: 11, fontWeight: '700', marginBottom: 4 }}>
                        🏆 TOP PERFORMERS:
                      </Text>
                      {displayData.topPerformers.map((p: any, idx: number) => (
                        <Text key={idx} style={{ color: '#e2e8f0', fontSize: 12 }}>
                          {idx + 1}. {p.name} ({p.role}) - <Text style={{ color: '#38bdf8', fontWeight: '700' }}>{p.completedTasks} tasks</Text>
                        </Text>
                      ))}
                    </View>
                  )}
                </View>
              )}

              {/* Smart Meeting Notes Card */}
              {displayData?.type === 'meeting_notes' && (
                <View style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.7)',
                  borderWidth: 1,
                  borderColor: '#0284c7',
                  borderRadius: 16,
                  padding: 14,
                  gap: 8
                }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: '#38bdf8', fontSize: 12, fontWeight: '800' }}>
                      📝 SMART MEETING LOGGED
                    </Text>
                    <Text style={{ color: '#10b981', fontSize: 11, fontWeight: '700' }}>
                      {displayData.createdTasksCount} Follow-ups
                    </Text>
                  </View>
                  <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>
                    {displayData.clientName} {displayData.projectName ? `• ${displayData.projectName}` : ''}
                  </Text>
                  {displayData.meetingSummary && (
                    <Text style={{ color: '#cbd5e1', fontSize: 12, lineHeight: 17, backgroundColor: 'rgba(0,0,0,0.25)', padding: 8, borderRadius: 8 }}>
                      {displayData.meetingSummary}
                    </Text>
                  )}
                  {Boolean(displayData.keyDecisions?.length) && (
                    <View style={{ gap: 2 }}>
                      <Text style={{ color: '#38bdf8', fontSize: 11, fontWeight: '700' }}>KEY DECISIONS:</Text>
                      {displayData.keyDecisions.map((dec: string, i: number) => (
                        <Text key={i} style={{ color: '#e2e8f0', fontSize: 11 }}>• {dec}</Text>
                      ))}
                    </View>
                  )}
                </View>
              )}

              {/* Quick Prompts */}
              <View style={styles.quickCommandsSection}>
                <Text style={styles.quickCommandsTitle}>TAP OR SAY A COMMAND:</Text>
                <View style={styles.quickPillsRow}>
                  {QUICK_COMMANDS.map((cmd, idx) => (
                    <TouchableOpacity
                      key={idx}
                      style={styles.quickPill}
                      onPress={() => executeCommand(cmd)}
                    >
                      <Text style={styles.quickPillText}>"{cmd}"</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </ScrollView>

            {/* Bottom Input Area */}
            <View style={styles.inputBar}>
              <TextInput
                style={styles.textInput}
                placeholder="Speak or type: e.g. Naya lead banao..."
                placeholderTextColor="#64748b"
                value={inputText}
                onChangeText={setInputText}
                onSubmitEditing={() => executeCommand(inputText)}
                returnKeyType="send"
              />
              <TouchableOpacity
                style={[styles.sendBtn, !inputText.trim() && { opacity: 0.5 }]}
                disabled={!inputText.trim()}
                onPress={() => executeCommand(inputText)}
              >
                <Ionicons name="arrow-up" size={20} color="#fff" />
              </TouchableOpacity>
            </View>
            </>
          )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  floatingContainer: {
    position: 'absolute',
    bottom: 84,
    right: 20,
    zIndex: 9999,
  },
  orbTouchable: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbTouchableDragging: {
    transform: [{ scale: 1.08 }],
  },
  orbOuterRing: {
    position: 'absolute',
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1.5,
    borderColor: '#38bdf8',
    borderStyle: 'dashed',
  },
  orbCore: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    shadowColor: '#38bdf8',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 10,
    elevation: 8,
  },
  orbCoreDragging: {
    borderColor: '#38bdf8',
    shadowOpacity: 1,
    shadowRadius: 16,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  hudCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    maxHeight: SCREEN_HEIGHT * 0.82,
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
  },
  hudHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(56, 189, 248, 0.15)',
  },
  hudHeaderTitleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  hudTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#38bdf8',
    letterSpacing: 1,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  scrollArea: {
    flexGrow: 0,
  },
  scrollContent: {
    padding: 20,
    gap: 16,
  },
  visualOrbContainer: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  largeOrbRing: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 2,
    borderColor: '#38bdf8',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  largeOrbCore: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
  },
  statusSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 10,
    fontWeight: '500',
  },
  confirmationCard: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1.5,
    borderColor: 'rgba(245, 158, 11, 0.5)',
    borderRadius: 16,
    padding: 16,
  },
  confirmationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  confirmationBadge: {
    fontSize: 11,
    fontWeight: '900',
    color: '#fbbf24',
    letterSpacing: 0.5,
  },
  confirmationSummary: {
    fontSize: 13,
    color: '#fff',
    fontWeight: '600',
    marginBottom: 14,
    lineHeight: 18,
  },
  confirmationActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  confirmBtn: {
    flex: 1,
    backgroundColor: '#10b981',
    borderRadius: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  cancelBtnText: {
    color: '#f87171',
    fontWeight: '700',
    fontSize: 13,
  },
  confirmationTip: {
    fontSize: 10,
    color: '#fde68a',
    textAlign: 'center',
    marginTop: 8,
  },
  responseBox: {
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    borderRadius: 16,
    padding: 16,
  },
  responseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  responseLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#38bdf8',
    letterSpacing: 0.5,
  },
  responseText: {
    fontSize: 14,
    color: '#f8fafc',
    lineHeight: 20,
    fontWeight: '500',
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCard: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94a3b8',
  },
  metricVal: {
    fontSize: 20,
    fontWeight: '900',
    color: '#fff',
    marginTop: 4,
  },
  quickCommandsSection: {
    marginTop: 8,
  },
  quickCommandsTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  quickPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickPill: {
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  quickPillText: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '600',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(56, 189, 248, 0.15)',
  },
  textInput: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 14,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#0284c7',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default JarvisOrb;
