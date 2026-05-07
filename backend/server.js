/**
 * AI Meeting Moderator — Backend server.
 *
 * - Express HTTP server for REST endpoints (room lifecycle, summary fetch)
 * - WebSocket server for real-time transcript ingestion + nudge delivery
 *
 * Replaces the LiveKit-based architecture in the report with a simpler
 * WebSocket transport for the prototype. The core monitor-loop intelligence
 * is unchanged — that is the actual contribution of the project.
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { store } from './lib/store.js';
import { startMonitorLoop, stopMonitorLoop } from './lib/monitorLoop.js';
import { generateMeetingSummary, isMockMode } from './lib/groqClient.js';

const PORT = Number(process.env.PORT || 3001);
const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Serve the built React frontend in production
const frontendDist = join(__dirname, '..', 'frontend', 'dist');
app.use(express.static(frontendDist));

// ---------------------------------------------------------------------------
// REST endpoints
// ---------------------------------------------------------------------------

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    mode: isMockMode ? 'mock' : 'live',
    activeRooms: store.listRoomCodes(),
  });
});

/**
 * End the meeting, generate the structured summary, and persist it.
 * The frontend redirects to the post-meeting report after this returns.
 */
app.post('/api/rooms/:roomCode/end', async (req, res) => {
  const { roomCode } = req.params;
  const room = store.getRoom(roomCode);
  if (!room) {
    return res.status(404).json({ error: 'Room not found' });
  }

  const fullTranscript = store.getFullTranscript(roomCode);
  const participants = store.getParticipants(roomCode);

  console.log(
    `[api] ending room=${roomCode} chunks=${fullTranscript.length} ` +
    `participants=${participants.length}`
  );

  let summary;
  try {
    summary = await generateMeetingSummary({
      fullTranscript,
      participantNames: participants.map(p => p.identity),
      nudgeLog: store.getNudgeLog(roomCode),
    });
  } catch (err) {
    console.error('[api] summary generation failed:', err);
    return res.status(500).json({ error: 'Summary generation failed' });
  }

  const durationMinutes = Math.round((Date.now() - room.createdAt) / 60000 * 10) / 10;
  store.saveSummary(roomCode, { ...summary, durationMinutes });
  stopMonitorLoop(roomCode);

  // Notify any still-connected clients
  for (const p of room.participants.values()) {
    if (p.ws && p.ws.readyState === 1) {
      p.ws.send(JSON.stringify({ type: 'meeting_ended', roomCode }));
    }
  }

  // Build the analytics payload that goes onto the post-meeting page
  const stats = store.getParticipantStats(roomCode).map(s => ({
    identity: s.speakerIdentity,
    totalSeconds: Math.round(s.totalSeconds * 10) / 10,
    turnCount: s.turnCount,
  }));

  res.json({
    summary,
    stats,
    nudgeLog: store.getNudgeLog(roomCode),
    transcript: fullTranscript,
    participants,
    durationMinutes,
  });
});

/**
 * Fetch a previously-generated meeting report (for the read-only post-meeting
 * page).
 */
app.get('/api/rooms/:roomCode/report', (req, res) => {
  const { roomCode } = req.params;
  const summary = store.getSummary(roomCode);
  if (!summary) {
    return res.status(404).json({ error: 'No summary for this room' });
  }
  const stats = store.getParticipantStats(roomCode).map(s => ({
    identity: s.speakerIdentity,
    totalSeconds: Math.round(s.totalSeconds * 10) / 10,
    turnCount: s.turnCount,
  }));
  res.json({
    summary,
    stats,
    nudgeLog: store.getNudgeLog(roomCode),
    participants: store.getParticipants(roomCode),
    durationMinutes: summary?.durationMinutes || 0,
  });
});

// ---------------------------------------------------------------------------
// WebSocket — transcript ingestion + nudge delivery
// ---------------------------------------------------------------------------

const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

wss.on('connection', (ws, req) => {
  console.log('[ws] connection opened');
  let participantContext = null; // { roomCode, identity }

  ws.on('message', async raw => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return ws.send(JSON.stringify({ type: 'error', error: 'Invalid JSON' }));
    }

    switch (msg.type) {
      case 'join': {
        const { roomCode, identity } = msg;
        if (!roomCode || !identity) {
          return ws.send(JSON.stringify({ type: 'error', error: 'roomCode and identity required' }));
        }
        participantContext = { roomCode, identity };

        // Reject duplicate identities to keep the demo clean
        const existing = store.getRoom(roomCode);
        if (existing && existing.participants.has(identity) && existing.participants.get(identity).ws !== ws) {
          return ws.send(JSON.stringify({
            type: 'error',
            error: `Name "${identity}" is already in this room. Pick another.`,
          }));
        }

        store.addParticipant(roomCode, identity, ws);

        // Start the monitor loop for this room (idempotent)
        startMonitorLoop(roomCode);

        // Notify everyone of the new participant list
        broadcastParticipants(roomCode);

        // Send back the current state so a late joiner sees prior transcript
        ws.send(JSON.stringify({
          type: 'joined',
          roomCode,
          identity,
          mode: isMockMode ? 'mock' : 'live',
          recentTranscript: store.getFullTranscript(roomCode).slice(-30),
          participants: store.getParticipants(roomCode),
        }));

        console.log(`[ws] join room=${roomCode} identity=${identity}`);
        break;
      }

      case 'transcript': {
        if (!participantContext) {
          return ws.send(JSON.stringify({ type: 'error', error: 'Not joined' }));
        }
        const { roomCode, identity } = participantContext;
        const text = String(msg.text || '').trim();
        if (!text) return;
        const chunk = store.addTranscriptChunk(roomCode, {
          speakerIdentity: identity,
          text,
          timestamp: Date.now(),
          durationMs: Number(msg.durationMs) || undefined,
        });
        // Echo to all participants so everyone sees a live transcript
        broadcastToRoom(roomCode, {
          type: 'transcript',
          chunk: {
            id: chunk.id,
            speakerIdentity: chunk.speakerIdentity,
            text: chunk.text,
            timestamp: chunk.timestamp,
          },
        });
        break;
      }

      case 'nudge_dismissed': {
        // Could update the nudge_log here — left as a no-op for the prototype
        break;
      }

      case 'ping':
        ws.send(JSON.stringify({ type: 'pong' }));
        break;

      default:
        console.log('[ws] unknown message type:', msg.type);
    }
  });

  ws.on('close', () => {
    if (participantContext) {
      const { roomCode, identity } = participantContext;
      store.removeParticipant(roomCode, identity);
      broadcastParticipants(roomCode);
      console.log(`[ws] disconnect room=${roomCode} identity=${identity}`);
      // If room is empty, stop the monitor loop to save resources
      if (store.getParticipants(roomCode).length === 0) {
        stopMonitorLoop(roomCode);
      }
    }
  });

  ws.on('error', err => console.error('[ws] socket error:', err.message));
});

function broadcastToRoom(roomCode, message) {
  const room = store.getRoom(roomCode);
  if (!room) return;
  const payload = JSON.stringify(message);
  for (const p of room.participants.values()) {
    if (p.ws && p.ws.readyState === 1) p.ws.send(payload);
  }
}

function broadcastParticipants(roomCode) {
  broadcastToRoom(roomCode, {
    type: 'participants',
    participants: store.getParticipants(roomCode),
  });
}

// Fallback — serve index.html for any non-API route (React hash routing)
app.get('*', (_req, res) => {
  res.sendFile(join(frontendDist, 'index.html'));
});

// ---------------------------------------------------------------------------
httpServer.listen(PORT, () => {
  console.log('━'.repeat(60));
  console.log(`  AI Meeting Moderator backend listening on :${PORT}`);
  console.log(`  Mode: ${isMockMode ? 'MOCK (no GROQ_API_KEY)' : 'LIVE (Groq Llama 3.3)'}`);
  console.log(`  WebSocket: ws://localhost:${PORT}/ws`);
  console.log(`  Health:    http://localhost:${PORT}/health`);
  console.log('━'.repeat(60));
});
