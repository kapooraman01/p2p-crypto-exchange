'use client';

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

interface Message {
  id: string;
  body: string;
  authorId: string | null;
  author?: { id: string; username: string; displayName: string } | null;
  createdAt: string;
}

export function ChatPanel({ orderId, supportRoom }: { orderId?: string; supportRoom?: boolean }) {
  const { data: me } = useMe();
  const [roomId, setRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    (async () => {
      try {
        const room = orderId
          ? await api.post<{ id: string }>(`/chat/order/${orderId}/ensure`)
          : supportRoom
            ? await api.post<{ id: string }>(`/chat/support/ensure`)
            : null;
        if (!room || cancelled) return;
        setRoomId(room.id);
        setError(null);
        const msgs = await api.get<Message[]>(`/chat/${room.id}/messages`);
        if (cancelled) return;
        setMessages(msgs);

        const apiOrigin = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
        const socket = io(apiOrigin, {
          path: '/realtime',
          withCredentials: true,
          transports: ['websocket', 'polling'],
        });
        socketRef.current = socket;
        socket.on('chat:message', (msg: Message & { roomId?: string }) => {
          if (msg.roomId === undefined || msg.roomId === room.id) {
            setMessages((cur) => (cur.find((m) => m.id === msg.id) ? cur : [...cur, msg]));
          }
        });
        if (orderId) {
          socket.emit('chat:joinOrder', { orderId });
        } else if (supportRoom) {
          socket.emit('chat:joinSupport');
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message ?? 'Could not load chat');
      }
    })();

    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, orderId, supportRoom]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  async function send() {
    if (!roomId || !text.trim()) return;
    const body = text;
    setText('');
    const msg = await api.post<Message>(`/chat/${roomId}/messages`, { body });
    setMessages((cur) => (cur.find((m) => m.id === msg.id) ? cur : [...cur, msg]));
  }

  if (!me) return null;

  return (
    <div className="card space-y-3">
      <h2 className="font-medium">{supportRoom ? 'Support chat' : 'Order chat'}</h2>
      {error && (
        <p className="text-xs text-red-500" role="alert">
          {error}
        </p>
      )}
      <div
        ref={listRef}
        className="h-64 overflow-y-auto rounded-md border border-border bg-muted/30 p-3 space-y-2 text-sm"
      >
        {messages.length === 0 && (
          <p className="text-muted-foreground text-xs">No messages yet — say hello.</p>
        )}
        {messages.map((m) => {
          const mine = m.authorId === me.id;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[75%] rounded-md px-3 py-1.5 ${
                  mine ? 'bg-primary text-primary-foreground' : 'bg-accent text-foreground'
                }`}
              >
                {!mine && (
                  <div className="text-[10px] text-muted-foreground mb-0.5">
                    {m.author?.displayName ?? 'system'}
                  </div>
                )}
                <div className="whitespace-pre-wrap">{m.body}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-2">
        <input
          className="input flex-1"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message…"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="btn-primary text-xs" onClick={send}>
          Send
        </button>
      </div>
    </div>
  );
}
