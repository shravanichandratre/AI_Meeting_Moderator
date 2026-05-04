/**
 * Right panel — incoming nudges.
 *
 * The backend's nudge router sends each card directly to the intended
 * recipient (private nudges) or to all participants (broadcasts). We
 * just render whatever arrives.
 */
const NUDGE_LABELS = {
  quiet: 'Quiet voice',
  dominant: 'Stage time',
  noDecision: 'No decision',
  runningLong: 'Time check',
};

export default function NudgePanel({ nudges, identity, onDismiss, serverMode }) {
  return (
    <aside className="room-pane">
      <div className="pane-header">
        <div className="pane-title">Nudges</div>
        <div className="pane-counter">
          {nudges.length === 0 ? 'idle' : nudges.length.toString().padStart(2, '0') + ' active'}
        </div>
      </div>
      <div className="pane-body">
        {nudges.length === 0 && (
          <div className="nudge-empty">
            The observer is watching.
            <div className="nudge-empty-mono">
              {serverMode === 'live'
                ? '// llama 3.3 · monitor loop · 20s'
                : '// mock heuristic · monitor loop · 20s'}
            </div>
          </div>
        )}

        {nudges.map(n => (
          <div key={n.id} className={`nudge-card kind-${n.nudgeType}`}>
            <div className="nudge-header">
              <span className="nudge-tag">
                {NUDGE_LABELS[n.nudgeType] || n.nudgeType}
                {n.broadcast && <span> · broadcast</span>}
              </span>
              <span className="nudge-time">{formatTime(n.deliveredAt)}</span>
            </div>
            <div className="nudge-text">
              {/* Highlight the recipient's name in italics for emphasis */}
              {highlightName(n.message, identity)}
            </div>
            <div className="nudge-actions">
              <button className="nudge-dismiss" onClick={() => onDismiss(n.id)}>
                dismiss ×
              </button>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function highlightName(message, name) {
  if (!message) return null;
  return message.split('\n').map((line, lineIdx, arr) => (
    <span key={lineIdx}>
      {name ? highlightInLine(line, name) : line}
      {lineIdx < arr.length - 1 && <br />}
    </span>
  ));
}

function highlightInLine(line, name) {
  const parts = line.split(name);
  if (parts.length < 2) return line;
  return parts.flatMap((part, i) =>
    i < parts.length - 1 ? [part, <em key={i}>{name}</em>] : [part]
  );
}
