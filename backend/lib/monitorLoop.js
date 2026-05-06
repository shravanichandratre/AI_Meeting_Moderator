/**
 * Monitor loop — the central intelligence component.
 *
 * Per Chapter 4 of the report: every MONITOR_INTERVAL_MS, this function
 *   1. Computes per-participant speaking statistics for the recent window
 *   2. Builds an analysis prompt with that context
 *   3. Calls Groq Llama 3.3 (or mock) for structured analysis
 *   4. Routes the result through nudgeRouter to produce concrete nudges
 *   5. Delivers each nudge over WebSocket — privately or broadcast
 *   6. Logs the nudge for evaluation
 */

import { store } from './store.js';
import { analyzeMeetingWindow } from './groqClient.js';
import { routeNudges, clearBroadcastState } from './nudgeRouter.js';

const MONITOR_INTERVAL_MS = Number(process.env.MONITOR_INTERVAL_MS || 20_000);
const NO_DECISION_THRESHOLD_MIN = Number(process.env.NO_DECISION_THRESHOLD_MIN || 15);
const LONG_THRESHOLD_MIN = Number(process.env.MEETING_LONG_THRESHOLD_MIN || 20);

/**
 * Start the periodic monitor loop for a room. Idempotent — calling twice
 * for the same room will not stack timers (store.setRoomTimer clears the
 * previous one).
 */
export function startMonitorLoop(roomCode) {
  console.log(`[monitor] starting loop for room=${roomCode} interval=${MONITOR_INTERVAL_MS}ms`);
  // Run a tick immediately so the first nudge can fire ~20s in, not ~40s in
  const timer = setInterval(() => tick(roomCode).catch(err => {
    console.error(`[monitor] tick failed for ${roomCode}:`, err);
  }), MONITOR_INTERVAL_MS);
  store.setRoomTimer(roomCode, timer);
}

export function stopMonitorLoop(roomCode) {
  console.log(`[monitor] stopping loop for room=${roomCode}`);
  store.clearRoomTimer(roomCode);
  clearBroadcastState(roomCode);
}

async function tick(roomCode) {
  const room = store.getRoom(roomCode);
  if (!room) return;

  const participants = store.getParticipants(roomCode);
  if (participants.length < 2) {
    // No point analyzing a single-person "meeting"
    return;
  }

  const elapsedMinutes = (Date.now() - room.createdAt) / 60_000;
  const recentTranscript = store.getRecentTranscript(roomCode, MONITOR_INTERVAL_MS * 2);
  const windowSpeakingStats = store.getWindowSpeakingStats(roomCode, MONITOR_INTERVAL_MS * 2);

  const cumulativeStats = {};
  for (const s of store.getParticipantStats(roomCode)) {
    cumulativeStats[s.speakerIdentity] = Math.round(s.totalSeconds * 10) / 10;
  }

  // Ensure every participant appears in the maps even with zero seconds —
  // helps the LLM identify quiet speakers.
  for (const p of participants) {
    if (!(p.identity in windowSpeakingStats)) windowSpeakingStats[p.identity] = 0;
    if (!(p.identity in cumulativeStats)) cumulativeStats[p.identity] = 0;
  }

  console.log(
    `[monitor] tick room=${roomCode} elapsed=${elapsedMinutes.toFixed(1)}m ` +
    `participants=${participants.length} chunks_in_window=${recentTranscript.length}`
  );

  let analysis;
  try {
    analysis = await analyzeMeetingWindow({
      elapsedMinutes,
      participantNames: participants.map(p => p.identity),
      windowSpeakingStats,
      cumulativeSpeakingStats: cumulativeStats,
      recentTranscript,
      longThresholdMin: LONG_THRESHOLD_MIN,
    });
  } catch (err) {
    console.error('[monitor] analyzeMeetingWindow failed:', err);
    return;
  }

  console.log(`[monitor] analysis room=${roomCode}:`, analysis);

  const nudges = routeNudges({
    roomCode,
    analysis,
    elapsedMinutes,
    noDecisionThresholdMin: NO_DECISION_THRESHOLD_MIN,
    longThresholdMin: LONG_THRESHOLD_MIN,
    windowSpeakingStats,
    participantNames: participants.map(p => p.identity),
  });

  for (const nudge of nudges) {
    deliverNudge(roomCode, nudge);
  }
}

/**
 * Deliver a nudge through the appropriate channel.
 *  - If recipientIdentity is set: send only to that participant's WebSocket
 *    (this models LiveKit's destination_sids private delivery)
 *  - If null: broadcast to every participant in the room
 */
function deliverNudge(roomCode, nudge) {
  const room = store.getRoom(roomCode);
  if (!room) return;

  const stored = store.logNudge(roomCode, nudge);
  const payload = JSON.stringify({
    type: 'nudge',
    nudge: {
      id: stored.id,
      nudgeType: stored.nudgeType,
      message: stored.message,
      recipientIdentity: stored.recipientIdentity,
      broadcast: stored.recipientIdentity === null,
      deliveredAt: stored.deliveredAt,
    },
  });

  if (nudge.recipientIdentity === null) {
    // Broadcast
    for (const p of room.participants.values()) {
      sendIfOpen(p.ws, payload);
    }
    console.log(`[monitor] broadcast nudge room=${roomCode} type=${nudge.nudgeType}`);
  } else {
    // Private — only to the named recipient
    const target = room.participants.get(nudge.recipientIdentity);
    if (target) {
      sendIfOpen(target.ws, payload);
      console.log(
        `[monitor] private nudge room=${roomCode} to=${nudge.recipientIdentity} type=${nudge.nudgeType}`
      );
    }
  }
}

function sendIfOpen(ws, payload) {
  if (ws && ws.readyState === 1 /* OPEN */) {
    ws.send(payload);
  }
}
