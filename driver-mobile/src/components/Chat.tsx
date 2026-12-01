/**
 * Chat ekrani: buyurtma bo'yicha (yo'lovchi ↔ haydovchi) yoki qo'llab-quvvatlash (foydalanuvchi ↔ admin).
 * Yangi xabarlar socket `chat_message` hodisasi bilan keladi; socket uzilgan bo'lsa — har 5 soniyada so'rov.
 * (client-mobile va driver-mobile'da bir xil fayl)
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, upload } from '../api/client';
import { getSocket } from '../api/socket';
import { API_URL } from '../config';
import { setOpenThread } from '../lib/chat';
import { fileForm, pickPhoto } from '../lib/photo';
import { font, useTheme } from '../theme';
import { Icon } from './ui';

export type ChatMessage = {
  id: number; thread: string; sender_role: string; text: string; image_url?: string | null; created_at: string | null;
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

  const sendPhoto = async (src: 'camera' | 'library') => {
    setError(null);
    try {
      const file = await pickPhoto(src);
      if (!file) return;
      setSending(true);
      const caption = text.trim();
      const m = await upload<ChatMessage>(`${path}/image`, fileForm(caption ? { text: caption } : {}, file));
      merge([m]);
      if (caption) setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rasm yuborilmadi');
    } finally {
      setSending(false);
    }
  };
  const askPhoto = () => Alert.alert('Rasm yuborish', undefined, [
    { text: 'Bekor', style: 'cancel' },
    { text: 'Galereya', onPress: () => void sendPhoto('library') },
    { text: 'Kamera', onPress: () => void sendPhoto('camera') },
  ]);

  const mine = (m: ChatMessage) => m.sender_role === me;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={[s.head, { borderBottomColor: t.line, backgroundColor: t.card }]}>
        <Pressable onPress={onBack} hitSlop={10} style={[s.back, { backgroundColor: t.fill }]}><Icon n="back" size={20} /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: t.text }]} numberOfLines={1}>{title}</Text>
          {subtitle ? <Text style={[s.sub, { color: t.muted }]} numberOfLines={1}>{subtitle}</Text> : null}
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {loading ? <ActivityIndicator color={t.primary} style={{ marginTop: 40 }} /> : (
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
                {!mine(m) && m.sender_role === 'admin' ? <Text style={[s.who, { color: t.primary }]}>Chortoq yordam</Text> : null}
                {m.image_url ? (
                  <Pressable onPress={() => setViewer(m.image_url!)}>
                    <Image source={imgSrc(m.image_url)} style={s.photo} resizeMode="cover" />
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
                  <Pressable key={q} onPress={() => send(q)} style={[s.quick, { borderColor: t.line, backgroundColor: t.fill }]}>
                    <Text style={[s.quickText, { color: t.text }]}>{q}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={s.inputRow}>
              <Pressable onPress={askPhoto} disabled={sending} hitSlop={6} style={[s.send, { backgroundColor: t.fill }]}>
                <Icon n="image" size={20} color={t.text} />
              </Pressable>
              <TextInput value={text} onChangeText={setText} placeholder="Xabar yozing…" placeholderTextColor={t.faint}
                multiline maxLength={2000} style={[s.input, { backgroundColor: t.fill, color: t.text }]} />
              <Pressable onPress={() => send()} disabled={!text.trim() || sending}
                style={[s.send, { backgroundColor: text.trim() ? t.primary : t.fill }]}>
                {sending ? <ActivityIndicator color="#fff" size="small" /> : <Icon n="send" size={20} color={text.trim() ? t.onPrimary : t.faint} />}
              </Pressable>
            </View>
          </View>
        ) : (
          <Text style={[s.closed, { color: t.muted, backgroundColor: t.card }]}>Safar yakunlangan — chat yopiq</Text>
        )}
      </KeyboardAvoidingView>

      <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)} statusBarTranslucent>
        <Pressable style={s.viewer} onPress={() => setViewer(null)}>
          {viewer ? <Image source={imgSrc(viewer)} style={{ width: '100%', height: '80%' }} resizeMode="contain" /> : null}
          <Text style={s.viewerHint}>Yopish uchun bosing</Text>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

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
  closed: { textAlign: 'center', padding: 16, fontFamily: font.medium, fontSize: 14 },
});
