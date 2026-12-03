/**
 * Chat ekrani: buyurtma bo'yicha (yo'lovchi ↔ haydovchi) yoki qo'llab-quvvatlash (foydalanuvchi ↔ admin).
 * Yangi xabarlar socket `chat_message` hodisasi bilan keladi; socket uzilgan bo'lsa — har 5 soniyada so'rov.
 * (client-mobile va driver-mobile'da bir xil fayl)
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, upload } from '../api/client';
import { getSocket } from '../api/socket';
import { API_URL } from '../config';
import { setOpenThread } from '../lib/chat';
import { haptic } from '../lib/haptics';
import { fileForm, pickPhoto, pickVideo } from '../lib/photo';
import { font, useTheme } from '../theme';
import { AudioBubble, mmss, useVoiceRecorder, VideoTile, VideoViewer, type MediaFile } from './ChatMedia';
import { Icon } from './ui';

export type ChatMessage = {
  id: number; thread: string; sender_role: string; text: string; created_at: string | null;
  image_url?: string | null; media_url?: string | null; media_kind?: 'image' | 'audio' | 'video' | null; duration_sec?: number | null;
};
type ChatResp = { items: ChatMessage[]; me: string; can_write: boolean };

const hhmm = (iso: string | null) => (iso ? iso.slice(11, 16) : '');
/** Imzoli havola (server bergan) — to'liq manzil */
const imgSrc = (url: string) => ({ uri: `${API_URL}${url}`, headers: { 'ngrok-skip-browser-warning': '1' } });

export function ChatView({ path, thread, title, subtitle, onBack, empty, quick }: {
  /** API yo'li: '/chat/order/12' yoki '/chat/support' */
  path: string;
  /** socket hodisasi uchun: 'order:12' yoki prefiks 'support:' */
  thread: string;
  title: string;
  subtitle?: string;
  onBack: () => void;
  empty?: string;
  /** Tez javoblar (bosilsa darhol yuboriladi) */
  quick?: string[];
}) {
  const t = useTheme();
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [me, setMe] = useState('user');
  const [canWrite, setCanWrite] = useState(true);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [video, setVideo] = useState<string | null>(null);
  const [attach, setAttach] = useState(false);
  const lastId = useRef(0);
  const list = useRef<FlatList<ChatMessage>>(null);

  const merge = useCallback((more: ChatMessage[]) => {
    if (!more.length) return;
    setItems((cur) => {
      const seen = new Set(cur.map((m) => m.id));
      const next = [...cur, ...more.filter((m) => !seen.has(m.id))].sort((a, b) => a.id - b.id);
      lastId.current = next[next.length - 1]?.id ?? 0;
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await api<ChatResp>(path, { query: { after: lastId.current } });
      setMe(r.me);
      setCanWrite(r.can_write);
      merge(r.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yuklab bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, [path, merge]);

  // Shu chat ochiq — yangi xabarga ovozli signal kerak emas; yopilganda belgi yangilanadi
  const qc = useQueryClient();
  useEffect(() => {
    setOpenThread(thread);
    return () => {
      setOpenThread(null);
      void qc.invalidateQueries({ queryKey: ['chat-unread'] });
    };
  }, [thread, qc]);

  useEffect(() => {
    void load();
    const socket = getSocket();
    const on = (d: { thread?: string; message?: ChatMessage }) => {
      // 'support:' — o'z qo'llab-quvvatlash chatim (xonaga faqat o'zimnikilar keladi)
      if (d?.message && (d.thread === thread || (thread.endsWith(':') && d.thread?.startsWith(thread)))) merge([d.message]);
    };
    socket?.on('chat_message', on);
    const timer = setInterval(() => {
      if (!socket?.connected) void load();
    }, 5000);
    return () => {
      socket?.off('chat_message', on);
      clearInterval(timer);
    };
  }, [load, merge, thread]);

  const send = async (raw?: string) => {
    const body = (raw ?? text).trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const m = await api<ChatMessage>(path, { method: 'POST', body: { text: body } });
      merge([m]);
      if (raw === undefined) setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yuborilmadi');
    } finally {
      setSending(false);
    }
  };

  /** Rasm, ovozli yoki video xabar: yozilgan matn izoh bo'lib ketadi */
  const sendMedia = useCallback(async (file: MediaFile, kind: 'image' | 'audio' | 'video', duration?: number) => {
    setSending(true);
    setError(null);
    try {
      const fields: Record<string, string> = { kind };
      if (duration) fields.duration = String(Math.round(duration));
      const caption = kind === 'audio' ? '' : text.trim();
      if (caption) fields.text = caption;
      const m = await upload<ChatMessage>(`${path}/media`, fileForm(fields, file));
      merge([m]);
      if (caption) setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yuborilmadi');
    } finally {
      setSending(false);
    }
  }, [path, text, merge]);

  const pick = async (what: 'photo' | 'video', src: 'camera' | 'library') => {
    setAttach(false);
    setError(null);
    try {
      if (what === 'photo') {
        const file = await pickPhoto(src);
        if (file) await sendMedia(file, 'image');
      } else {
        const v = await pickVideo(src);
        if (v) await sendMedia(v.file, 'video', v.duration);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yuborilmadi');
    }
  };

  const voice = useVoiceRecorder(
    useCallback((file: MediaFile, sec: number) => void sendMedia(file, 'audio', sec), [sendMedia]),
    useCallback((msg: string) => setError(msg), []),
  );

  const mine = (m: ChatMessage) => m.sender_role === me;

  // Mikrofon: bosib turib gapirish; chapga surilsa — bekor (qo'yib yuborilganda yuborilmaydi)
  const [cancelArmed, setCancelArmed] = useState(false);
  const mic = useRef(voice);
  useEffect(() => {
    mic.current = voice;
  });
  // eslint-disable-next-line react-hooks/refs
  const [micPan] = useState(() => {
    let armed = false;
    const end = (cancel: boolean) => {
      armed = false;
      setCancelArmed(false);
      void mic.current.stop(cancel);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        haptic.hold();
        mic.current.start();
      },
      onPanResponderMove: (_e, g) => {
        const next = g.dx < -CANCEL_AT;
        if (next === armed) return;
        armed = next;
        mic.current.arm(next);
        haptic.tick();
        setCancelArmed(next);
      },
      onPanResponderRelease: () => end(armed),
      onPanResponderTerminate: () => end(true),
    });
  });

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={[s.head, { borderBottomColor: t.line, backgroundColor: t.card }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Orqaga" onPress={onBack} hitSlop={10} style={[s.back, { backgroundColor: t.fill }]}><Icon n="back" size={20} /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: t.text }]} numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={[s.sub, { color: t.muted }]} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {loading ? <ActivityIndicator color={t.primaryInk} style={{ marginTop: 40 }} /> : (
          <FlatList
            ref={list}
            data={items}
            keyExtractor={(m) => String(m.id)}
            contentContainerStyle={{ padding: 16, gap: 8, flexGrow: 1 }}
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
            ListEmptyComponent={
              <View style={s.empty}>
                <Icon n="chat" size={40} color={t.faint} />
                <Text style={[s.emptyText, { color: t.muted }]}>{empty ?? 'Hozircha xabar yo‘q'}</Text>
              </View>
            }
            renderItem={({ item: m }) => (
              <View style={[s.bubble, mine(m)
                ? { alignSelf: 'flex-end', backgroundColor: t.primary, borderBottomRightRadius: 6 }
                : { alignSelf: 'flex-start', backgroundColor: t.card, borderBottomLeftRadius: 6, borderWidth: 1, borderColor: t.line }]}>
                {!mine(m) && m.sender_role === 'admin' ? <Text style={[s.who, { color: t.primaryInk }]}>Chortoq yordam</Text> : null}
                {m.media_url && m.media_kind === 'audio' ? <AudioBubble url={m.media_url} duration={m.duration_sec} mine={mine(m)} /> : null}
                {m.media_url && m.media_kind === 'video' ? <VideoTile duration={m.duration_sec} mine={mine(m)} onPress={() => setVideo(m.media_url!)} /> : null}
                {(m.media_kind === 'image' || (!m.media_kind && m.image_url)) && (m.media_url || m.image_url) ? (
                  <Pressable accessibilityRole="imagebutton" accessibilityLabel="Rasmni kattalashtirish" onPress={() => setViewer((m.media_url || m.image_url)!)}>
                    <Image source={imgSrc((m.media_url || m.image_url)!)} style={s.photo} resizeMode="cover" />
                  </Pressable>
                ) : null}
                {m.text ? <Text style={[s.msg, { color: mine(m) ? t.onPrimary : t.text }]}>{m.text}</Text> : null}
                <Text style={[s.time, { color: mine(m) ? 'rgba(255,255,255,0.7)' : t.faint }]}>{hhmm(m.created_at)}</Text>
              </View>
            )}
          />
        )}

        {error ? <Text style={[s.err, { color: t.redInk }]}>{error}</Text> : null}
        {canWrite ? (
          <View style={{ backgroundColor: t.card, borderTopWidth: 1, borderTopColor: t.line }}>
            {quick?.length && !items.length ? (
              <View style={s.quickRow}>
                {quick.map((q) => (
                  <Pressable key={q} accessibilityRole="button" onPress={() => send(q)} style={[s.quick, { borderColor: t.line, backgroundColor: t.fill }]}>
                    <Text style={[s.quickText, { color: t.text }]}>{q}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {attach ? (
              <View style={s.attachRow}>
                {([['image', 'Rasm', 'photo', 'library'], ['camera', 'Kamera', 'photo', 'camera'],
                  ['video', 'Video', 'video', 'library'], ['videocam', 'Video yozish', 'video', 'camera']] as const).map(([icon, label, what, src]) => (
                  <Pressable key={label} accessibilityRole="button" onPress={() => void pick(what, src)} style={[s.attachBtn, { backgroundColor: t.fill }]}>
                    <Icon n={icon} size={22} color={t.primaryInk} />
                    <Text style={[s.attachText, { color: t.text }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={s.inputRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={attach ? 'Yopish' : 'Fayl biriktirish'} onPress={() => setAttach(!attach)} disabled={sending || voice.recording} hitSlop={6}
                style={[s.send, { backgroundColor: attach ? t.primarySoft : t.fill }]}>
                <Icon n={attach ? 'close' : 'plus'} size={20} color={attach ? t.primaryInk : t.text} />
              </Pressable>
              {voice.recording ? (
                <View style={[s.input, s.recBar, { backgroundColor: t.redSoft }]}>
                  <View style={[s.recDot, { backgroundColor: t.red }]} />
                  <Text style={[s.recText, { color: t.redInk }]} numberOfLines={1}>
                    {mmss(voice.seconds)} · {cancelArmed ? "qo'yib yuboring — bekor bo'ladi" : '‹ bekor qilish uchun suring'}
                  </Text>
                </View>
              ) : (
                <TextInput value={text} onChangeText={setText} placeholder="Xabar yozing…" placeholderTextColor={t.faint}
                  multiline maxLength={2000} style={[s.input, { backgroundColor: t.fill, color: t.text }]} />
              )}
              {text.trim() || sending ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Yuborish" onPress={() => send()} disabled={!text.trim() || sending}
                  style={[s.send, { backgroundColor: text.trim() ? t.primary : t.fill }]}>
                  {sending ? <ActivityIndicator color={t.primaryInk} size="small" /> : <Icon n="send" size={20} color={t.onPrimary} />}
                </Pressable>
              ) : (
                // Ovozli xabar: bosib turib gapiring, qo'yib yuborsangiz yuboriladi. TalkBack: bosish — boshlash/yuborish
                <View {...micPan.panHandlers} accessible accessibilityRole="button"
                  accessibilityLabel={voice.recording ? 'Ovozli xabarni yuborish' : 'Ovozli xabar yozish'}
                  accessibilityActions={[{ name: 'activate' }]}
                  onAccessibilityAction={() => (voice.active() ? void voice.stop(false) : voice.start())}
                  style={[s.send, voice.recording ? s.micOn : null, { backgroundColor: voice.recording ? t.red : t.primary }]}>
                  <Icon n={cancelArmed ? 'close' : 'mic'} size={20} color="#fff" />
                </View>
              )}
            </View>
          </View>
        ) : (
          <Text style={[s.closed, { color: t.muted, backgroundColor: t.card }]}>Safar yakunlangan — chat yopiq</Text>
        )}
      </KeyboardAvoidingView>

      <VideoViewer url={video} onClose={() => setVideo(null)} />

      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)} statusBarTranslucent>
        <Pressable style={s.viewer} onPress={() => setViewer(null)}>
          {viewer ? <Image source={imgSrc(viewer)} style={{ width: '100%', height: '80%' }} resizeMode="contain" /> : null}
          <Text style={s.viewerHint}>Yopish uchun bosing</Text>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

/** Shuncha chapga surilsa ovozli xabar bekor bo'ladi */
const CANCEL_AT = 80;

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: font.bold, fontSize: 17 },
  sub: { fontFamily: font.medium, fontSize: 13 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 60 },
  emptyText: { fontFamily: font.medium, fontSize: 14, textAlign: 'center', paddingHorizontal: 24 },
  photo: { width: 220, height: 220, borderRadius: 12, marginBottom: 4, backgroundColor: 'rgba(127,127,127,0.2)' },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', gap: 16 },
  viewerHint: { color: 'rgba(255,255,255,0.7)', fontFamily: font.medium, fontSize: 13 },
  bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 6 },
  who: { fontFamily: font.bold, fontSize: 12, marginBottom: 2 },
  msg: { fontFamily: font.medium, fontSize: 15, lineHeight: 20 },
  time: { fontFamily: font.medium, fontSize: 11, alignSelf: 'flex-end', marginTop: 2 },
  err: { fontFamily: font.medium, fontSize: 13, textAlign: 'center', paddingVertical: 6 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  quick: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, height: 32, justifyContent: 'center' },
  quickText: { fontFamily: font.semibold, fontSize: 13 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10 },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontFamily: font.medium, fontSize: 15 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  attachRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 10, paddingTop: 10 },
  attachBtn: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 14 },
  attachText: { fontFamily: font.semibold, fontSize: 12 },
  recBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  recDot: { width: 10, height: 10, borderRadius: 5 },
  recText: { fontFamily: font.semibold, fontSize: 14 },
  micOn: { transform: [{ scale: 1.25 }] },
  closed: { textAlign: 'center', padding: 16, fontFamily: font.medium, fontSize: 14 },
});
