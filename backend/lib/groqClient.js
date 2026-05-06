/**
 * Groq client wrapper.
 *
 * In real mode (GROQ_API_KEY set), this calls llama-3.3-70b-versatile for both
 * the monitor loop analysis and the end-of-meeting summary.
 *
 * In mock mode (no API key), this runs a deterministic heuristic so the rest
 * of the system can be exercised and graded without external dependencies.
 */

import Groq from 'groq-sdk';
import { buildMonitorPrompt, buildSummaryPrompt } from './prompts.js';

const MODEL = 'llama-3.3-70b-versatile';
const apiKey = process.env.GROQ_API_KEY;
const groq = apiKey ? new Groq({ apiKey }) : null;

export const isMockMode = !apiKey;

if (isMockMode) {
  console.warn(
    '[groqClient] No GROQ_API_KEY found — running in MOCK MODE. ' +
    'Set GROQ_API_KEY in backend/.env for real Llama 3.3 inference.'
  );
}

/**
 * Run the monitor-loop analysis. Returns an object matching the schema
 * defined in buildMonitorPrompt().
 */
export async function analyzeMeetingWindow(context) {
  if (isMockMode) return mockAnalyze(context);

  const { system, user } = buildMonitorPrompt(context);
  try {
    const completion = await groq.chat.completions.create({
      model: MODEL,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });
    const raw = completion.choices[0]?.message?.content || '{}';
    return validateMonitorResponse(JSON.parse(raw));
  } catch (err) {
    console.error('[groqClient] monitor loop failed, falling back to mock:', err.message);
    return mockAnalyze(context);
  }
}

/**
 * Generate the end-of-meeting structured summary.
 */
export async function generateMeetingSummary(context) {
  if (isMockMode) return mockSummary(context);

  const { system, user } = buildSummaryPrompt(context);
  try {
    const completion = await groq.chat.completions.create({
      model: MODEL,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });
    const raw = completion.choices[0]?.message?.content || '{}';
    return validateSummaryResponse(JSON.parse(raw));
  } catch (err) {
    console.error('[groqClient] summary failed, falling back to mock:', err.message);
    return mockSummary(context);
  }
}

// ---------------------------------------------------------------------------
// Validation — defensive parsing so a malformed LLM response never crashes
// the nudge router.
// ---------------------------------------------------------------------------
function validateMonitorResponse(obj) {
  return {
    dominant_speaker_id: typeof obj?.dominant_speaker_id === 'string' ? obj.dominant_speaker_id : null,
    quiet_speaker_id: typeof obj?.quiet_speaker_id === 'string' ? obj.quiet_speaker_id : null,
    no_decision_yet: Boolean(obj?.no_decision_yet),
    meeting_running_long: Boolean(obj?.meeting_running_long),
    current_topic: typeof obj?.current_topic === 'string' ? obj.current_topic : null,
    topic_suggestion: Array.isArray(obj?.topic_suggestion)
      ? obj.topic_suggestion.filter(s => typeof s === 'string').slice(0, 4)
      : null,
    reasoning: typeof obj?.reasoning === 'string' ? obj.reasoning : '',
  };
}

function validateSummaryResponse(obj) {
  return {
    summary: typeof obj?.summary === 'string' ? obj.summary : 'Summary unavailable.',
    meeting_dynamics: typeof obj?.meeting_dynamics === 'string' ? obj.meeting_dynamics : null,
    decisions: Array.isArray(obj?.decisions) ? obj.decisions.filter(d => typeof d === 'string') : [],
    action_items: Array.isArray(obj?.action_items)
      ? obj.action_items
          .filter(a => a && typeof a.assignee === 'string' && typeof a.description === 'string')
          .map(a => ({ assignee: a.assignee, description: a.description }))
      : [],
    unresolved_questions: Array.isArray(obj?.unresolved_questions)
      ? obj.unresolved_questions.filter(q => typeof q === 'string')
      : [],
  };
}

// ---------------------------------------------------------------------------
// Mock mode — deterministic heuristics that exercise every branch of the
// nudge router. Lets reviewers run the project without a Groq account.
// ---------------------------------------------------------------------------
function mockAnalyze({
  elapsedMinutes,
  participantNames,
  windowSpeakingStats,
  cumulativeSpeakingStats,
  recentTranscript,
  longThresholdMin = 20,
}) {
  const totalWindow =
    Object.values(windowSpeakingStats).reduce((a, b) => a + b, 0) || 0;

  // Dominant: anyone over 60% in the current window
  let dominant = null;
  if (totalWindow > 0) {
    for (const [name, sec] of Object.entries(windowSpeakingStats)) {
      if (sec / totalWindow > 0.6 && participantNames.length > 1) {
        dominant = name;
        break;
      }
    }
  }

  // Quiet: a participant who has spoken the least cumulatively AND zero this window
  let quiet = null;
  if (participantNames.length > 1 && totalWindow > 0) {
    const ranked = [...participantNames].sort(
      (a, b) => (cumulativeSpeakingStats[a] || 0) - (cumulativeSpeakingStats[b] || 0)
    );
    const candidate = ranked[0];
    if (!windowSpeakingStats[candidate] && candidate !== dominant) {
      quiet = candidate;
    }
  }

  // No-decision detector — look for keywords in the last 90s of transcript
  const decisionRegex =
    /\b(let'?s\s+(do|go|move|try)|we(?:'ll| will)?\s+(go|do|use|adopt|pick)|agreed|sounds good|sgtm|i'?ll take|i can own|decided)\b/i;
  const noDecision =
    recentTranscript.length > 0 &&
    !recentTranscript.some(c => decisionRegex.test(c.text));

  const topicWords = topKeywords(recentTranscript.map(c => c.text).join(' '), 2);
  const currentTopic = topicWords.length > 0 ? topicWords.join(' and ') : null;
  const topicSuggestion = currentTopic
    ? [
        `your perspective on ${topicWords[0] || 'the topic'}`,
        'any concerns you have',
        'ideas you would suggest',
        'questions you want answered',
      ]
    : null;

  return {
    dominant_speaker_id: dominant,
    quiet_speaker_id: quiet,
    no_decision_yet: noDecision,
    meeting_running_long: elapsedMinutes >= longThresholdMin,
    current_topic: currentTopic,
    topic_suggestion: topicSuggestion,
    reasoning: '[mock] heuristic analysis',
  };
}

function mockSummary({ fullTranscript, participantNames, nudgeLog = [] }) {
  const lines = fullTranscript.length;
  const minutes = lines > 0
    ? Math.max(1, Math.round(
        (fullTranscript[fullTranscript.length - 1].timestamp -
          fullTranscript[0].timestamp) / 60000
      ))
    : 0;

  const topics = topKeywords(fullTranscript.map(c => c.text).join(' '));

  const dominantNudges = nudgeLog.filter(n => n.nudgeType === 'dominant');
  const quietNudges = nudgeLog.filter(n => n.nudgeType === 'quiet');
  const noDecisionNudges = nudgeLog.filter(n => n.nudgeType === 'noDecision');

  let dynamics = null;
  if (nudgeLog.length > 0) {
    const parts = [];
    if (dominantNudges.length > 0) {
      const names = [...new Set(dominantNudges.map(n => n.recipientIdentity))].join(', ');
      parts.push(`${names} received ${dominantNudges.length} dominant-speaker nudge(s)`);
    }
    if (quietNudges.length > 0) {
      const names = [...new Set(quietNudges.map(n => n.recipientIdentity))].join(', ');
      parts.push(`${names} received ${quietNudges.length} quiet-participant nudge(s)`);
    }
    if (noDecisionNudges.length > 0) {
      parts.push(`the group was nudged ${noDecisionNudges.length} time(s) for lack of a decision`);
    }
    dynamics = `[Mock dynamics] ${parts.join('; ')}.`;
  }

  return {
    summary:
      `[Mock summary — set GROQ_API_KEY for real Llama 3.3 output.] ` +
      `The meeting ran for approximately ${minutes} minutes with ` +
      `${participantNames.length} participants (${participantNames.join(', ')}) ` +
      `producing ${lines} transcript segments. ` +
      `Recurring topics included: ${topics.join(', ') || 'general discussion'}. ` +
      `This mock summary is generated by a keyword-frequency heuristic and is ` +
      `not a substitute for the real Llama 3.3 output.`,
    meeting_dynamics: dynamics,
    decisions: [],
    action_items: [],
    unresolved_questions: [],
  };
}

function topKeywords(text, k = 5) {
  const STOP = new Set(
    'the a an and or but if so to of in on at it is was are be been being i you we they he she them us our your their this that these those for with by from as not no yes do does did have has had will would could should may might can up down out over very just about really'
      .split(/\s+/)
  );
  const counts = new Map();
  for (const word of text.toLowerCase().match(/\b[a-z][a-z']{2,}\b/g) || []) {
    if (STOP.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([w]) => w);
}
