/**
 * Left panel — list of participants with speaking-time bars and a live
 * "speaking" indicator. The speaking-time fill represents each participant's
 * share of total speaking time, computed from the local stats map.
 */
export default function ParticipantPanel({ participants, identity, stats, activeSpeakers }) {
  const totalSeconds = Object.values(stats).reduce((sum, s) => sum + s.totalSeconds, 0) || 1;

  return (
    <aside className="room-pane">
      <div className="pane-header">
        <div className="pane-title">Participants</div>
        <div className="pane-counter">{participants.length.toString().padStart(2, '0')}</div>
      </div>
      <div className="pane-body">
        {participants.length === 0 && (
          <div style={{ padding: 24, color: 'var(--paper-faint)', fontStyle: 'italic' }}>
            Waiting for participants…
          </div>
        )}
        {participants.map(p => {
          const s = stats[p.identity] || { totalSeconds: 0, lastSpokeAt: 0 };
          const sharePct = Math.round((s.totalSeconds / totalSeconds) * 100);
          const isSelf = p.identity === identity;
          const isSpeaking = activeSpeakers.has(p.identity);
          return (
            <div
              key={p.identity}
              className={[
                'participant',
                isSelf && 'is-self',
                isSpeaking && 'is-speaking',
              ].filter(Boolean).join(' ')}
            >
              <div className="participant-row">
                <span className="participant-dot" />
                <span className="participant-name">
                  {p.identity}
                  {isSelf && <span className="you-tag">// you</span>}
                </span>
              </div>
              <div className="speaking-bar">
                <div className="speaking-bar-fill" style={{ width: `${sharePct}%` }} />
              </div>
              <div className="participant-meta">
                <span>{formatSeconds(s.totalSeconds)}</span>
                <span>{sharePct}%</span>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

function formatSeconds(sec) {
  if (!sec || sec < 1) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
