import { useEffect, useRef, useState } from 'react';
import { useRoomSocket } from '../hooks/useWebSocket.js';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition.js';
import ParticipantPanel from './ParticipantPanel.jsx';
import TranscriptPanel from './TranscriptPanel.jsx';
import NudgePanel from './NudgePanel.jsx';

const SPEAKING_DECAY_MS = 1500; // how long after a chunk to keep the "speaking" highlight on

export default function MeetingRoom({ roomCode, identity, onMeetingEnded, onLeave }) {
  const [participants, setParticipants] = useState([]);
  const [transcript, setTranscript] = useState([]);
  const [nudges, setNudges] = useState([]); // received nudges
  const [participantStats, setParticipantStats] = useState({}); // identity -> { totalSeconds, lastSpokeAt }
  const [activeSpeakers, setActiveSpeakers] = useState(new Set());
  const [endingMeeting, setEndingMeeting] = useState(false);
  const [serverMode, setServerMode] = useState('?');

  const speakingTimersRef = useRef(new Map()); // identity -> timeout id

  const handleEvent = msg => {
    switch (msg.type) {
      case 'joined': {
        setParticipants(msg.participants || []);
        setTranscript(msg.recentTranscript || []);
        setServerMode(msg.mode || '?');
        // Recompute participant stats from the existing transcript
        const stats = {};
        for (const c of msg.recentTranscript || []) {
          stats[c.speakerIdentity] = stats[c.speakerIdentity] || { totalSeconds: 0, lastSpokeAt: 0 };
          stats[c.speakerIdentity].totalSeconds += estimateDurationMs(c.text) / 1000;
          stats[c.speakerIdentity].lastSpokeAt = c.timestamp;
        }
        setParticipantStats(stats);
        break;
      }
      case 'participants':
        setParticipants(msg.participants || []);
        break;

      case 'transcript': {
        const c = msg.chunk;
        setTranscript(prev => [...prev, c]);
        // Mark speaker as actively speaking, with a decay
        markSpeakerActive(c.speakerIdentity);
        // Update local participant stats
        setParticipantStats(prev => {
          const existing = prev[c.speakerIdentity] || { totalSeconds: 0, lastSpokeAt: 0 };
          return {
            ...prev,
            [c.speakerIdentity]: {
              totalSeconds: existing.totalSeconds + estimateDurationMs(c.text) / 1000,
              lastSpokeAt: c.timestamp,
            },
          };
        });
        break;
      }

      case 'nudge': {
        setNudges(prev => [...prev, { ...msg.nudge, dismissed: false, receivedAt: Date.now() }]);
        break;
      }

      case 'meeting_ended':
        // Fired when another participant ends the meeting
        onMeetingEnded?.();
        break;

      case 'error':
        console.warn('Server error:', msg.error);
        alert(msg.error);
        break;
    }
  };

  const { status, sendTranscript, send } = useRoomSocket({
    roomCode,
    identity,
    onEvent: handleEvent,
  });

  const speech = useSpeechRecognition({
    onFinalResult: (text, durationMs) => {
      sendTranscript(text, durationMs);
      // Optimistic local insertion is unnecessary — the server echoes our chunk back
    },
  });

  function markSpeakerActive(speakerIdentity) {
    setActiveSpeakers(prev => new Set([...prev, speakerIdentity]));
    const existingTimer = speakingTimersRef.current.get(speakerIdentity);
    if (existingTimer) clearTimeout(existingTimer);
    const t = setTimeout(() => {
      setActiveSpeakers(prev => {
        const next = new Set(prev);
        next.delete(speakerIdentity);
        return next;
      });
      speakingTimersRef.current.delete(speakerIdentity);
    }, SPEAKING_DECAY_MS);
    speakingTimersRef.current.set(speakerIdentity, t);
  }

  // Manual text-input fallback (also useful for typing fake speech to test nudges)
  const submitManual = text => {
    const trimmed = text.trim();
    if (!trimmed) return;
    sendTranscript(trimmed);
    // Manually mark self as active so the highlight kicks in
    markSpeakerActive(identity);
  };

  const handleEnd = async () => {
    if (endingMeeting) return;
    if (!confirm('End the meeting and generate the report?')) return;
    setEndingMeeting(true);
    try {
      const r = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/end`, {
        method: 'POST',
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        alert('Failed to end meeting: ' + (err.error || r.statusText));
        setEndingMeeting(false);
        return;
      }
      onMeetingEnded?.();
    } catch (err) {
      alert('Failed to end meeting: ' + err.message);
      setEndingMeeting(false);
    }
  };

  const dismissNudge = id => {
    setNudges(prev => prev.map(n => (n.id === id ? { ...n, dismissed: true } : n)));
    send({ type: 'nudge_dismissed', nudgeId: id });
  };

  // If the server tells us the user typed an identity that conflicts, bounce back
  useEffect(() => {
    if (!identity) {
      onLeave?.();
    }
  }, [identity, onLeave]);

  if (status === 'connecting') {
    return (
      <div className="loading">
        <div className="spinner" />
        <div className="loading-text">Connecting to room <em>"{roomCode}"</em></div>
        <div className="loading-mono">opening transport · authorizing observer</div>
      </div>
    );
  }

  if (status === 'closed' || status === 'error') {
    return (
      <div className="loading">
        <div className="loading-text">Disconnected.</div>
        <div className="loading-mono">connection {status}</div>
        <button className="btn-secondary" onClick={onLeave}>← back to start</button>
      </div>
    );
  }

  return (
    <div className="room">
      <ParticipantPanel
        participants={participants}
        identity={identity}
        stats={participantStats}
        activeSpeakers={activeSpeakers}
      />

      <TranscriptPanel
        transcript={transcript}
        identity={identity}
        roomCode={roomCode}
        speech={speech}
        onManualSubmit={submitManual}
        onEndMeeting={handleEnd}
        endingMeeting={endingMeeting}
      />

      <NudgePanel
        nudges={nudges.filter(n => !n.dismissed)}
        identity={identity}
        onDismiss={dismissNudge}
        serverMode={serverMode}
      />
    </div>
  );
}

function estimateDurationMs(text) {
  const words = (text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(800, (words / 2.5) * 1000);
}
