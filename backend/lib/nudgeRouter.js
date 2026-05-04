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

const PER_PARTICIPANT_COOLDOWN_MS = 60_000;   // don't nudge same person more than once per minute
const BROADCAST_COOLDOWN_MS = 4 * 60_000;     // don't broadcast more than once every 4 minutes

const lastBroadcastAt = new Map(); // roomCode -> { noDecision: ts, runningLong: ts }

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
}) {
  const out = [];
  const now = Date.now();

  // -- Quiet participant (private) --
  if (analysis.quiet_speaker_id) {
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

  // -- Dominant speaker (private) --
  if (analysis.dominant_speaker_id) {
    const id = analysis.dominant_speaker_id;
    const last = store.getLastNudgeAt(roomCode, id);
    if (now - last >= PER_PARTICIPANT_COOLDOWN_MS) {
      out.push({
        nudgeType: 'dominant',
        recipientIdentity: id,
        message: NUDGE_TEMPLATES.dominant(id),
      });
    }
  }

  const broadcastTimes = lastBroadcastAt.get(roomCode) || {};

  // -- No-decision broadcast --
  // Only fires after the no-decision threshold has been crossed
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

export function clearBroadcastState(roomCode) {
  lastBroadcastAt.delete(roomCode);
}
