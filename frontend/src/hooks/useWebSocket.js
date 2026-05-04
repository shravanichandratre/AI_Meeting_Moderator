import { useEffect, useRef, useState, useCallback } from 'react';

/**
 * Connects to the backend WebSocket, sends a join frame, and exposes
 * helpers for sending transcript chunks and receiving server events.
 */
export function useRoomSocket({ roomCode, identity, onEvent }) {
  const wsRef = useRef(null);
  const [status, setStatus] = useState('connecting'); // connecting | open | closed | error
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!roomCode || !identity) return;

    // Build WS URL — works through Vite's dev proxy and in production behind same origin
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const host = import.meta.env.DEV
      ? window.location.host                 // dev: vite proxies /ws → backend
      : window.location.host;
    const url = `${proto}://${host}/ws`;

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus('open');
      ws.send(JSON.stringify({ type: 'join', roomCode, identity }));
    };

    ws.onmessage = ev => {
      try {
        const msg = JSON.parse(ev.data);
        onEventRef.current?.(msg);
      } catch (err) {
        console.error('Bad WS message', err);
      }
    };

    ws.onclose = () => setStatus('closed');
    ws.onerror = () => setStatus('error');

    return () => {
      try { ws.close(); } catch {}
    };
  }, [roomCode, identity]);

  const send = useCallback(payload => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const sendTranscript = useCallback((text, durationMs) => {
    send({ type: 'transcript', text, durationMs });
  }, [send]);

  return { status, sendTranscript, send };
}
