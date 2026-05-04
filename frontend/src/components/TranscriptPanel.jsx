import { useEffect, useRef, useState } from 'react';

/**
 * Centre panel — live transcript feed plus the controls that feed it:
 *   • Microphone toggle (Web Speech API)
 *   • Manual text input (works everywhere, useful for typed simulation)
 *   • End-meeting button
 */
export default function TranscriptPanel({
  transcript,
  identity,
  roomCode,
  speech,
  onManualSubmit,
  onEndMeeting,
  endingMeeting,
}) {
  const [draft, setDraft] = useState('');
  const bodyRef = useRef(null);

  // Auto-scroll to bottom when new chunks arrive
  useEffect(() => {
    if (!bodyRef.current) return;
    bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [transcript.length]);

  const handleManual = e => {
    e.preventDefault();
    if (!draft.trim()) return;
    onManualSubmit(draft);
    setDraft('');
  };

  const toggleMic = () => {
    if (speech.listening) speech.stop();
    else speech.start();
  };

  return (
    <section className="room-pane transcript-wrap">
      <div className="pane-header">
        <div className="pane-title">
          Transcript &nbsp;·&nbsp; <span style={{ color: 'var(--paper-faint)' }}>room "{roomCode}"</span>
        </div>
        <div className="pane-counter">{transcript.length.toString().padStart(3, '0')} chunks</div>
      </div>

      <div className="transcript-controls">
        {speech.supported ? (
          <button
            className={`mic-button ${speech.listening ? 'listening' : ''}`}
            onClick={toggleMic}
            title={speech.listening ? 'Stop microphone' : 'Start microphone'}
          >
            <span className="dot" />
            {speech.listening ? 'Listening' : 'Start mic'}
          </button>
        ) : (
          <span style={{
            fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--paper-faint)',
            letterSpacing: '0.06em',
          }}>
            // mic unavailable — use the text input below
          </span>
        )}

        <form onSubmit={handleManual} style={{ display: 'flex', flex: 1, gap: 12 }}>
          <input
            className="transcript-input"
            type="text"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder={speech.listening ? speech.interim || '(listening…)' : 'Type to simulate speech, then ⏎'}
          />
          <button className="btn-secondary" type="submit" disabled={!draft.trim()}>
            send →
          </button>
        </form>

        <button
          className="end-meeting-btn"
          onClick={onEndMeeting}
          disabled={endingMeeting}
        >
          {endingMeeting ? 'Ending…' : 'End meeting'}
        </button>
      </div>

      <div className="pane-body" ref={bodyRef}>
        {transcript.length === 0 && (
          <div className="transcript-empty">
            "Silence is also speech."
            <div className="transcript-empty-hint">
              start the mic or type to begin
            </div>
          </div>
        )}
        {transcript.map(c => (
          <div className="transcript-line" key={c.id}>
            <span
              className="transcript-speaker"
              style={c.speakerIdentity === identity ? { color: 'var(--sage)' } : null}
            >
              {c.speakerIdentity}
            </span>
            <span className="transcript-time">{formatTime(c.timestamp)}</span>
            <span className="transcript-text">{c.text}</span>
          </div>
        ))}
        {speech.listening && speech.interim && (
          <div className="transcript-line" style={{ opacity: 0.55 }}>
            <span className="transcript-speaker">{identity}</span>
            <span className="transcript-time">···</span>
            <span className="transcript-text" style={{ fontStyle: 'italic' }}>
              {speech.interim}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}
