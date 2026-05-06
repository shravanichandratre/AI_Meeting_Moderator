/**
 * Nudge router.
 *
 * Maps the structured analysis JSON returned by Llama 3.3 to concrete
 * nudge messages, applies throttling rules, and decides whether each
 * nudge should be private or broadcast. Implements Table 4.1 from the
 * report.
 */

import { store } from './store.js';

const NUDGE_TEMPLATES = {
  quiet: (name, topic, suggestions) => {
    if (topic && Array.isArray(suggestions) && suggestions.length > 0) {
      const bullets = suggestions.map(s => `  • ${s}`).join('\n');
      return `Hey ${name}, we'd love to hear from you!\nWe're discussing: ${topic}\n\nYou could bring up:\n${bullets}`;
    }
    if (topic) {
      return `Hey ${name}, we'd love to hear your thoughts!\nWe're discussing: ${topic}`;
    }
    return `Hey ${name}, we'd love to hear your thoughts on what's being discussed right now.`;
  },
  dominant: name =>
    `Great points, ${name}. It might be a good moment to invite others to share their perspective.`,
  noDecision: () =>
    `The meeting has been going for a while without a clear decision. Consider summarizing options and calling for a vote.`,
  runningLong: () =>
    `This meeting has exceeded its scheduled time. Consider wrapping up or scheduling a follow-up for open items.`,
};

const PER_PARTICIPANT_COOLDOWN_MS = 60_000;
const BROADCAST_COOLDOWN_MS = 4 * 60_000;
// How many consecutive ticks someone must be dominant before they're nudged.
// Prevents firing on a single long explanation during normal back-and-forth.
const DOMINANT_TICKS_REQUIRED = 2;
// Quiet pairing: nudge the least-active speaker alongside dominant if they
// spoke less than this fraction of the window total.
const QUIET_PAIR_MAX_SHARE = 0.25;

const lastBroadcastAt = new Map();  // roomCode -> { noDecision: ts, runningLong: ts }
// speakerId: current dominant, count: consecutive ticks, lastNudgedId: who was nudged last
const dominantStreak = new Map();   // roomCode -> { speakerId, count, lastNudgedId }

/**
 * Given an analysis result and room context, return an array of nudges to
 * deliver. Each nudge is shaped:
 *   { nudgeType, recipientIdentity (null = broadcast), message }
 */
export function routeNudges({
  roomCode,
  analysis,
  elapsedMinutes,
  noDecisionThresholdMin,
  longThresholdMin,
  windowSpeakingStats = {},
  participantNames = [],
}) {
  const out = [];
  const now = Date.now();

  // -- Dominant speaker (private) --
  // Only fires after DOMINANT_TICKS_REQUIRED consecutive ticks of dominance,
  // so a single long explanation doesn't trigger a nudge prematurely.
  // After a handoff (different person becomes dominant), only 1 tick needed
  // since the meeting's imbalance is already established.
  let quietAlreadySent = false;
  const dominantId = analysis.dominant_speaker_id;

  // Update streak — reset if the dominant speaker changed or disappeared.
  const streak = dominantStreak.get(roomCode) || { speakerId: null, count: 0, lastNudgedId: null };
  if (dominantId && streak.speakerId === dominantId) {
    streak.count++;
  } else {
    streak.speakerId = dominantId || null;
    streak.count = dominantId ? 1 : 0;
  }
  dominantStreak.set(roomCode, streak);

  const ticksRequired = (streak.lastNudgedId && streak.lastNudgedId !== dominantId)
    ? 1
    : DOMINANT_TICKS_REQUIRED;

  if (dominantId && streak.count >= ticksRequired) {
    const last = store.getLastNudgeAt(roomCode, dominantId);
    if (now - last >= PER_PARTICIPANT_COOLDOWN_MS) {
      out.push({
        nudgeType: 'dominant',
        recipientIdentity: dominantId,
        message: NUDGE_TEMPLATES.dominant(dominantId),
      });
      streak.lastNudgedId = dominantId;
      streak.count = 0;

      // Pair with quiet nudge so both land at the same moment.
      // Prefer the LLM-identified quiet speaker; fall back to the least-active
      // participant from speaking stats if the LLM didn't flag anyone.
      let quietId = analysis.quiet_speaker_id && analysis.quiet_speaker_id !== dominantId
        ? analysis.quiet_speaker_id
        : findLeastActive(dominantId, participantNames, windowSpeakingStats);

      if (quietId) {
        const quietLast = store.getLastNudgeAt(roomCode, quietId);
        if (now - quietLast >= PER_PARTICIPANT_COOLDOWN_MS) {
          out.push({
            nudgeType: 'quiet',
            recipientIdentity: quietId,
            message: NUDGE_TEMPLATES.quiet(quietId, analysis.current_topic, analysis.topic_suggestion),
          });
          quietAlreadySent = true;
        }
      }
    }
  }

  // -- Quiet participant (private, independent of dominant) --
  if (analysis.quiet_speaker_id && !quietAlreadySent) {
    const id = analysis.quiet_speaker_id;
    const last = store.getLastNudgeAt(roomCode, id);
    if (now - last >= PER_PARTICIPANT_COOLDOWN_MS) {
      out.push({
        nudgeType: 'quiet',
        recipientIdentity: id,
        message: NUDGE_TEMPLATES.quiet(id, analysis.current_topic, analysis.topic_suggestion),
      });
    }
  }

  const broadcastTimes = lastBroadcastAt.get(roomCode) || {};

  // -- No-decision broadcast --
  if (
    analysis.no_decision_yet &&
    elapsedMinutes >= noDecisionThresholdMin &&
    (!broadcastTimes.noDecision ||
      now - broadcastTimes.noDecision >= BROADCAST_COOLDOWN_MS)
  ) {
    out.push({
      nudgeType: 'noDecision',
      recipientIdentity: null,
      message: NUDGE_TEMPLATES.noDecision(),
    });
    broadcastTimes.noDecision = now;
  }

  // -- Running long broadcast --
  if (
    analysis.meeting_running_long &&
    elapsedMinutes >= longThresholdMin &&
    (!broadcastTimes.runningLong ||
      now - broadcastTimes.runningLong >= BROADCAST_COOLDOWN_MS)
  ) {
    out.push({
      nudgeType: 'runningLong',
      recipientIdentity: null,
      message: NUDGE_TEMPLATES.runningLong(),
    });
    broadcastTimes.runningLong = now;
  }

  lastBroadcastAt.set(roomCode, broadcastTimes);
  return out;
}

/**
 * Find the participant (excluding the dominant speaker) with the lowest share
 * of speaking time in the current window. Returns null if no one qualifies.
 */
function findLeastActive(dominantId, participantNames, windowSpeakingStats) {
  const others = participantNames.filter(p => p !== dominantId);
  if (others.length === 0) return null;

  const totalWindow = Object.values(windowSpeakingStats).reduce((a, b) => a + b, 0);
  if (totalWindow === 0) return null;

  const leastActive = others.sort(
    (a, b) => (windowSpeakingStats[a] || 0) - (windowSpeakingStats[b] || 0)
  )[0];

  const share = (windowSpeakingStats[leastActive] || 0) / totalWindow;
  return share < QUIET_PAIR_MAX_SHARE ? leastActive : null;
}

export function clearBroadcastState(roomCode) {
  lastBroadcastAt.delete(roomCode);
  dominantStreak.delete(roomCode);
}
