/**
 * Chatdagi ovozli va video xabarlar: yozish (bosib turib gapirish), tinglash pufakchasi, video ko'rish oynasi.
 * Bepul Expo modullari: expo-audio (yozish/tinglash), expo-video (ko'rish). Fayllar o'z serverimizda.
 * (client-mobile va driver-mobile'da bir xil fayl)
 */
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus,
  useAudioRecorder, useAudioRecorderState, type RecordingOptions,
} from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { API_URL } from '../config';
import { font, useTheme } from '../theme';
import { Icon } from './ui';

export const VOICE_MAX_SEC = 120;
/** Nutq uchun yetarli sifat: mono, 64 kbit/s (1 daqiqa ≈ 0,5 MB) */
const VOICE: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, sampleRate: 22050, bitRate: 64000 };

export const mediaSrc = (url: string) => ({ uri: `${API_URL}${url}`, headers: { 'ngrok-skip-browser-warning': '1' } });
export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export type MediaFile = { uri: string; name: string; type: string };

/**
 * Ovoz yozish: start() — bosilganda, stop(false) — qo'yib yuborilganda (yuboriladi), stop(true) — bekor.
 * 1 soniyadan qisqa yozuv yuborilmaydi; 2 daqiqada o'zi to'xtaydi.
 */
export function useVoiceRecorder(onDone: (file: MediaFile, durationSec: number) => void, onError: (msg: string) => void) {
  const recorder = useAudioRecorder(VOICE);
  const state = useAudioRecorderState(recorder, 200);
  const starting = useRef<Promise<boolean> | null>(null);
  const startedAt = useRef(0);
  // Bekor qilish holatida (chapga surilgan) — vaqt tugab avtomatik to'xtasa ham yuborilmaydi
  const armed = useRef(false);

  const start = useCallback(() => {
    // Yozuv boshlanayotgan yoki ketayotgan bo'lsa ikkinchisi ochilmaydi (aks holda to'xtatib bo'lmay qoladi)
    if (starting.current) return;
    armed.current = false;
    const attempt = (async () => {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          onError("Ovozli xabar uchun mikrofonga ruxsat bering");
          return false;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        startedAt.current = Date.now();
        return true;
      } catch (e) {
        onError(e instanceof Error ? e.message : "Yozib bo'lmadi");
        return false;
      }
    })();
    starting.current = attempt;
    void attempt.then((ok) => {
      if (!ok && starting.current === attempt) starting.current = null;
    });
  }, [recorder, onError]);

  const stop = useCallback(async (cancel: boolean) => {
    const p = starting.current;
    starting.current = null;
    if (!p || !(await p)) return;
    try {
      await recorder.stop();
    } catch {
      // allaqachon to'xtagan
    }
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    const sec = Math.round((Date.now() - startedAt.current) / 1000);
    if (cancel) return;
    if (sec < 1 || !recorder.uri) {
      onError('Ovozli xabar uchun tugmani bosib turing');
      return;
    }
    onDone({ uri: recorder.uri, name: `voice-${Date.now()}.m4a`, type: 'audio/mp4' }, Math.min(sec, VOICE_MAX_SEC));
  }, [recorder, onDone, onError]);

  useEffect(() => {
    if (state.isRecording && state.durationMillis >= VOICE_MAX_SEC * 1000) void stop(armed.current);
  }, [state.isRecording, state.durationMillis, stop]);

  return { recording: state.isRecording, seconds: Math.floor((state.durationMillis ?? 0) / 1000), start, stop,
    /** Yozuv so'ralgan (hali boshlanmagan bo'lsa ham) — `recording` biroz kechikadi */
    active: () => starting.current !== null,
    arm: (cancel: boolean) => { armed.current = cancel; },
  };
}

/** Ovozli xabar pufakchasi: o'ynatish/pauza, chiziq va vaqt */
export function AudioBubble({ url, duration, mine }: { url: string; duration?: number | null; mine: boolean }) {
  const t = useTheme();
  const player = useAudioPlayer(mediaSrc(url));
  const st = useAudioPlayerStatus(player);
  const total = st.duration || duration || 0;
  const pos = st.currentTime || 0;
  const fg = mine ? t.onPrimary : t.text;

  const toggle = () => {
    if (st.playing) return player.pause();
    if (st.didJustFinish || (total && pos >= total - 0.2)) void player.seekTo(0);
    player.play();
  };

  return (
    <View style={s.audio}>
      <Pressable accessibilityRole="button" accessibilityLabel={st.playing ? 'Pauza' : 'Tinglash'} onPress={toggle} hitSlop={8} style={[s.play, { backgroundColor: mine ? 'rgba(255,255,255,0.22)' : t.primary }]}>
        <Icon n={st.playing ? 'pause' : 'play'} size={18} color="#fff" />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={[s.track, { backgroundColor: mine ? 'rgba(255,255,255,0.3)' : t.line }]}>
          <View style={[s.fill, { backgroundColor: fg, width: `${total ? Math.min(100, (pos / total) * 100) : 0}%` }]} />
        </View>
        <Text style={[s.dur, { color: mine ? 'rgba(255,255,255,0.8)' : t.muted }]}>{mmss(st.playing || pos > 0 ? pos : total)}</Text>
      </View>
    </View>
  );
}

/** Video xabar: chatda — o'ynatish belgili kvadrat; bosilganda to'liq ekranda */
export function VideoTile({ duration, mine, onPress }: { duration?: number | null; mine: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Videoni ko‘rish" onPress={onPress} style={[s.video, { backgroundColor: mine ? 'rgba(0,0,0,0.25)' : '#1b1b1a' }]}>
      <View style={s.bigPlay}><Icon n="play" size={28} color="#fff" /></View>
      <Text style={s.videoDur}>🎬 {duration ? mmss(duration) : 'Video'}</Text>
    </Pressable>
  );
}

export function VideoViewer({ url, onClose }: { url: string | null; onClose: () => void }) {
  return (
    <Modal visible={!!url} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.viewer}>
        {url ? <Player url={url} /> : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Yopish" onPress={onClose} style={s.close} hitSlop={10}><Icon n="close" size={22} color="#fff" /></Pressable>
      </View>
    </Modal>
  );
}

function Player({ url }: { url: string }) {
  const player = useVideoPlayer(mediaSrc(url), (p) => p.play());
  return <VideoView player={player} style={{ width: '100%', height: '80%' }} nativeControls contentFit="contain" />;
}

const s = StyleSheet.create({
  audio: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 220, paddingVertical: 2 },
  play: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  dur: { fontFamily: font.medium, fontSize: 12, fontVariant: ['tabular-nums'] },
  video: { width: 220, height: 160, borderRadius: 12, marginBottom: 4, alignItems: 'center', justifyContent: 'center' },
  bigPlay: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  videoDur: { position: 'absolute', left: 10, bottom: 8, color: '#fff', fontFamily: font.semibold, fontSize: 12 },
  viewer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  close: { position: 'absolute', top: 48, right: 20, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
});
