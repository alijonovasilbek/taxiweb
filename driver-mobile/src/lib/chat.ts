/**
 * Chat: o'qilmagan xabarlar soni (chat tugmasi ustidagi belgi) va yangi xabar kelganda ovozli bildirishnoma.
 * Ochiq chat ekranidagi xabarlar uchun signal chalinmaydi. Ilova fonda bo'lsa — server FCM push yuboradi.
 * (client-mobile va driver-mobile'da bir xil fayl)
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { api } from '../api/client';
import { getSocket } from '../api/socket';

let openThread: string | null = null;
/** ChatView ochilganda/yopilganda chaqiradi */
export const setOpenThread = (thread: string | null) => {
  openThread = thread;
};

export type ChatUnread = { support: number; order: number };
export const chatUnreadKey = (orderId?: number | null) => ['chat-unread', orderId ?? 0];

export function useChatUnread(orderId?: number | null, enabled = true) {
  return useQuery({
    queryKey: chatUnreadKey(orderId),
    queryFn: () => api<ChatUnread>('/chat/unread', { query: orderId ? { order_id: orderId } : {} }),
    refetchInterval: 15_000,
    enabled,
  });
}

/** Butun ilova uchun bitta tinglovchi ((tabs)/_layout'da): belgi yangilanadi va ovoz chiqadi */
export function useChatAlerts(enabled: boolean, otherTitle: string) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const socket = getSocket();
    if (!socket) return;
    const on = (d: { thread?: string; message?: { text?: string; sender_role?: string } }) => {
      void qc.invalidateQueries({ queryKey: ['chat-unread'] });
      const thread = d?.thread ?? '';
      if (!d?.message || thread === openThread || (openThread === 'support:' && thread.startsWith('support:'))) return;
      if (AppState.currentState !== 'active') return;
      const who = d.message.sender_role === 'admin' ? "Qo'llab-quvvatlash" : otherTitle;
      void Notifications.scheduleNotificationAsync({
        content: { title: `💬 ${who}`, body: d.message.text ?? '', sound: true, data: { type: 'chat', thread } },
        trigger: { channelId: 'orders' },
      }).catch(() => undefined);
    };
    socket.on('chat_message', on);
    return () => {
      socket.off('chat_message', on);
    };
  }, [enabled, otherTitle, qc]);
}
