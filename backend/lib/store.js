/**
 * In-memory store — prototype substitute for Supabase.
 *
 * Mirrors the four tables from the project report:
 *   - transcript_chunks
 *   - participant_stats
 *   - nudge_log
 *   - meeting_summaries
 *
 * Swapping this file out for a real Supabase client (or any SQL store)
 * is a one-file change; the rest of the backend just calls store.* methods.
 */

const rooms = new Map(); // roomCode -> RoomState

/**
 * @typedef {Object} TranscriptChunk
 * @property {string} id
 * @property {string} roomCode
 * @property {string} speakerIdentity
 * @property {string} text
 * @property {number} timestamp        // ms since epoch
 * @property {number} durationMs       // estimated speaking duration
 */

/**
 * @typedef {Object} ParticipantStats
 * @property {string} speakerIdentity
 * @property {number} totalSeconds
 * @property {number} turnCount
 * @property {number} lastSpokeAt
 */

/**
 * @typedef {Object} NudgeRecord
 * @property {string} id
 * @property {string} roomCode
 * @property {string} nudgeType
 * @property {string|null} recipientIdentity   // null for broadcasts
 * @property {string} message
 * @property {number} deliveredAt
 * @property {boolean} dismissed
 */

function getRoom(roomCode) {
  if (!rooms.has(roomCode)) {
    rooms.set(roomCode, {
      roomCode,
      createdAt: Date.now(),
      participants: new Map(),  // identity -> { name, joinedAt, ws, sid }
      transcriptChunks: [],
      participantStats: new Map(),
      nudgeLog: [],
      summary: null,
      monitorTimer: null,
      lastDecisionDetectedAt: null,
      // Throttling — don't nudge the same person more than once per minute
      lastNudgeAt: new Map(), // identity -> timestamp
    });
  }
  return rooms.get(roomCode);
}

export const store = {
  // ---------- Participants ----------
  addParticipant(roomCode, identity, ws) {
    const room = getRoom(roomCode);
    const sid = `sid_${identity}_${Date.now()}`;
    room.participants.set(identity, {
      identity,
      name: identity,
      joinedAt: Date.now(),
      ws,
      sid,
    });
    if (!room.participantStats.has(identity)) {
      room.participantStats.set(identity, {
        speakerIdentity: identity,
        totalSeconds: 0,
        turnCount: 0,
        lastSpokeAt: 0,
      });
    }
    return room;
  },

  removeParticipant(roomCode, identity) {
    const room = rooms.get(roomCode);
    if (!room) return;
    room.participants.delete(identity);
  },

  getParticipants(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return [];
    return Array.from(room.participants.values()).map(p => ({
      identity: p.identity,
      name: p.name,
      joinedAt: p.joinedAt,
    }));
  },

  // ---------- Transcript ----------
  addTranscriptChunk(roomCode, chunk) {
    const room = getRoom(roomCode);
    const stored = {
      id: `tc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      roomCode,
      ...chunk,
    };
    room.transcriptChunks.push(stored);

    // Update cumulative speaking stats
    const stats = room.participantStats.get(chunk.speakerIdentity) || {
      speakerIdentity: chunk.speakerIdentity,
      totalSeconds: 0,
      turnCount: 0,
      lastSpokeAt: 0,
    };
    stats.totalSeconds += (chunk.durationMs || estimateDurationMs(chunk.text)) / 1000;
    stats.turnCount += 1;
    stats.lastSpokeAt = chunk.timestamp;
    room.participantStats.set(chunk.speakerIdentity, stats);

    return stored;
  },

  getRecentTranscript(roomCode, windowMs) {
    const room = rooms.get(roomCode);
    if (!room) return [];
    const cutoff = Date.now() - windowMs;
    return room.transcriptChunks.filter(c => c.timestamp >= cutoff);
  },

  getFullTranscript(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return [];
    return [...room.transcriptChunks].sort((a, b) => a.timestamp - b.timestamp);
  },

  // ---------- Stats ----------
  getParticipantStats(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return [];
    return Array.from(room.participantStats.values());
  },

  getWindowSpeakingStats(roomCode, windowMs) {
    const room = rooms.get(roomCode);
    if (!room) return {};
    const cutoff = Date.now() - windowMs;
    const stats = {};
    for (const chunk of room.transcriptChunks) {
      if (chunk.timestamp < cutoff) continue;
      const sec = (chunk.durationMs || estimateDurationMs(chunk.text)) / 1000;
      stats[chunk.speakerIdentity] = (stats[chunk.speakerIdentity] || 0) + sec;
    }
    return stats;
  },

  // ---------- Nudges ----------
  logNudge(roomCode, nudge) {
    const room = getRoom(roomCode);
    const stored = {
      id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      roomCode,
      deliveredAt: Date.now(),
      dismissed: false,
      ...nudge,
    };
    room.nudgeLog.push(stored);
    if (nudge.recipientIdentity) {
      room.lastNudgeAt.set(nudge.recipientIdentity, Date.now());
    }
    return stored;
  },

  getLastNudgeAt(roomCode, identity) {
    const room = rooms.get(roomCode);
    if (!room) return 0;
    return room.lastNudgeAt.get(identity) || 0;
  },

  getNudgeLog(roomCode) {
    const room = rooms.get(roomCode);
    return room ? room.nudgeLog : [];
  },

  // ---------- Summary ----------
  saveSummary(roomCode, summary) {
    const room = getRoom(roomCode);
    room.summary = { ...summary, createdAt: Date.now() };
    return room.summary;
  },

  getSummary(roomCode) {
    const room = rooms.get(roomCode);
    return room ? room.summary : null;
  },

  // ---------- Misc ----------
  getRoom(roomCode) {
    return rooms.get(roomCode);
  },

  setRoomTimer(roomCode, timer) {
    const room = getRoom(roomCode);
    if (room.monitorTimer) clearInterval(room.monitorTimer);
    room.monitorTimer = timer;
  },

  clearRoomTimer(roomCode) {
    const room = rooms.get(roomCode);
    if (room && room.monitorTimer) {
      clearInterval(room.monitorTimer);
      room.monitorTimer = null;
    }
  },

  listRoomCodes() {
    return Array.from(rooms.keys());
  },

  // For demo / cleanup
  deleteRoom(roomCode) {
    this.clearRoomTimer(roomCode);
    rooms.delete(roomCode);
  },
};

/**
 * Rough estimate: average English speaker = ~150 words/min = 2.5 wps.
 * Used when the client hasn't supplied a duration with the chunk.
 */
function estimateDurationMs(text) {
  const words = (text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(800, (words / 2.5) * 1000);
}
