/**
 * Prompt templates used by the monitor loop and the end-of-meeting summary.
 *
 * These follow Appendix A and Appendix B of the project report. Both prompts
 * instruct Llama 3.3 to return ONLY a valid JSON object — we then parse and
 * validate the response in groqClient.js before acting on it.
 */

export function buildMonitorPrompt({
  elapsedMinutes,
  participantNames,
  windowSpeakingStats,
  cumulativeSpeakingStats,
  recentTranscript,
  longThresholdMin = 20,
}) {
  const transcriptText = recentTranscript
    .map(c => `[${formatTime(c.timestamp)}] ${c.speakerIdentity}: ${c.text}`)
    .join('\n') || '(no speech in the last window)';

  return {
    system:
      'You are a meeting analysis assistant. Analyze the transcript and ' +
      'speaking data provided and return ONLY a valid JSON object with no ' +
      'additional text or explanation.',
    user: `Meeting elapsed time: ${elapsedMinutes.toFixed(1)} minutes
Participants: ${participantNames.join(', ')}

Speaking time this window (seconds):
${JSON.stringify(windowSpeakingStats, null, 2)}

Total speaking time so far (seconds):
${JSON.stringify(cumulativeSpeakingStats, null, 2)}

Recent transcript:
${transcriptText}

Return ONLY this JSON shape (no prose, no code fences):
{
  "dominant_speaker_id": string or null,
  "quiet_speaker_id": string or null,
  "no_decision_yet": boolean,
  "meeting_running_long": boolean,
  "current_topic": string or null,
  "topic_suggestion": [string, string, string] or null,
  "reasoning": string (one short sentence explaining your call)
}

Rules for filling the fields:
- dominant_speaker_id: a participant whose share of speaking time in the
  current window exceeds 60% AND who has spoken substantially more than
  the next-most-active speaker. Otherwise null.
- quiet_speaker_id: a participant who has not spoken at all in this
  window AND whose total cumulative speaking time is the lowest.
  Otherwise null.
- no_decision_yet: true ONLY if the recent transcript shows the group
  circling a topic without anyone saying anything that resembles a
  decision, agreement, or commitment ("let's do X", "we'll go with Y",
  "agreed", "I'll take that on", etc.). Otherwise false.
- meeting_running_long: true if elapsed minutes is at least ${longThresholdMin} AND the
  conversation does not appear to be wrapping up.
- current_topic: a concise phrase (5–10 words max) naming the topic and
  its key angle (e.g. "Q3 budget and cost-cutting areas",
  "dessert preferences and favourites", "project timeline and risks").
  Return null if the topic is unclear.
- topic_suggestion: an array of exactly 3–4 short, specific ideas
  (2–6 words each) the quiet participant could bring up, grounded in
  what was actually discussed. Each item should be a concrete action or
  viewpoint, NOT a repeat of current_topic.
  Example for "Q3 budget and cost-cutting areas":
    ["freeze non-essential hiring", "pause low-ROI projects", "reduce travel budgets", "adopt AI tools to save costs"]
  Return null if current_topic is null.`,
  };
}

export function buildSummaryPrompt({ fullTranscript, participantNames, nudgeLog = [] }) {
  const transcriptText = fullTranscript
    .map(c => `[${formatTime(c.timestamp)}] ${c.speakerIdentity}: ${c.text}`)
    .join('\n');

  const nudgeText = nudgeLog.length > 0
    ? nudgeLog.map(n => {
        const who = n.recipientIdentity || 'all participants';
        return `[${formatTime(n.deliveredAt)}] ${n.nudgeType} nudge → ${who}`;
      }).join('\n')
    : '(no nudges sent)';

  return {
    system:
      'You are a professional meeting summarizer. Read the full meeting ' +
      'transcript and return ONLY a valid JSON object with no additional text.',
    user: `Participants: ${participantNames.join(', ')}

Full meeting transcript:
${transcriptText}

AI moderator interventions (nudges sent during the meeting):
${nudgeText}

Return ONLY this JSON shape (no prose, no code fences):
{
  "summary": string (2-3 paragraphs in plain prose, no markdown),
  "meeting_dynamics": string or null,
  "decisions": [string, ...],
  "action_items": [
    { "assignee": string, "description": string }
  ],
  "unresolved_questions": [string, ...]
}

Guidance:
- summary: cover the actual topics discussed, the tone, and the outcome.
- meeting_dynamics: 1-2 sentences describing participation balance using the
  nudge history as evidence. For example: who dominated, who was quiet, whether
  the group struggled to decide. Return null if no nudges were sent.
- decisions: only include things the group actually agreed on. If none, return [].
- action_items: only include tasks where someone took on responsibility.
  The "assignee" must be one of the participant names listed above, OR
  "Unassigned" if a task was raised but nobody owned it.
- unresolved_questions: questions raised that nobody answered or resolved.`,
  };
}

function formatTime(ts) {
  const d = new Date(ts);
  return d.toISOString().slice(11, 19); // HH:MM:SS UTC
}
