import { useEffect, useState } from 'react';

export default function PostMeetingReport({ roomCode, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/rooms/${encodeURIComponent(roomCode)}/report`)
      .then(async r => {
        if (!r.ok) {
          // Maybe the meeting hasn't been ended yet — try ending it now.
          const end = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/end`, {
            method: 'POST',
          });
          if (!end.ok) throw new Error('No report available for this room.');
          return end.json();
        }
        return r.json();
      })
      .then(json => { if (!cancelled) setData(json); })
      .catch(err => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [roomCode]);

  if (error) {
    return (
      <div className="report">
        <div className="report-eyebrow">Error</div>
        <h1 className="report-title">Report unavailable.</h1>
        <p style={{ color: 'var(--paper-dim)', maxWidth: 600 }}>{error}</p>
        <button className="btn-secondary report-back" onClick={onBack}>← back to start</button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="loading">
        <div className="spinner" />
        <div className="loading-text">Generating the meeting report…</div>
        <div className="loading-mono">Quorum AI · building your report</div>
      </div>
    );
  }

  const { summary, stats = [], participants = [], durationMinutes = 0 } = data;
  const summaryParas = (summary?.summary || '').split('\n\n').filter(Boolean);

  return (
    <div className="report">
      <div className="report-eyebrow">Quorum · Meeting Report</div>
      <h1 className="report-title">
        Room <em>"{roomCode}"</em>
      </h1>

      <div className="report-meta">
        <span className="report-meta-item">
          duration <strong>{durationMinutes} min</strong>
        </span>
        <span className="report-meta-item">
          participants <strong>{participants.length || stats.length}</strong>
        </span>
        <span className="report-meta-item">
          decisions <strong>{summary?.decisions?.length || 0}</strong>
        </span>
        <span className="report-meta-item">
          action items <strong>{summary?.action_items?.length || 0}</strong>
        </span>
        <span className="report-meta-item">
          unresolved <strong>{summary?.unresolved_questions?.length || 0}</strong>
        </span>
      </div>

      {/* ----- Summary ----- */}
      <div className="report-section">
        <div className="report-section-label">Summary</div>
        <div className="report-summary">
          {summaryParas.length > 0
            ? summaryParas.map((p, i) => <p key={i}>{p}</p>)
            : <p className="report-empty">No summary returned.</p>
          }
        </div>
      </div>

      {/* ----- Meeting dynamics ----- */}
      {summary?.meeting_dynamics && (
        <div className="report-section">
          <div className="report-section-label">Meeting dynamics</div>
          <div className="report-dynamics">{summary.meeting_dynamics}</div>
        </div>
      )}

      {/* ----- Decisions ----- */}
      <div className="report-section">
        <div className="report-section-label">Decisions reached</div>
        {summary?.decisions?.length > 0 ? (
          <ol className="report-list">
            {summary.decisions.map((d, i) => <li key={i}>{d}</li>)}
          </ol>
        ) : (
          <div className="report-empty">No explicit decisions captured.</div>
        )}
      </div>

      {/* ----- Action items ----- */}
      <div className="report-section">
        <div className="report-section-label">Action items</div>
        {summary?.action_items?.length > 0 ? (
          summary.action_items.map((a, i) => (
            <div className="report-action" key={i}>
              <div className="report-action-assignee">{a.assignee}</div>
              <div className="report-action-desc">{a.description}</div>
            </div>
          ))
        ) : (
          <div className="report-empty">No action items recorded.</div>
        )}
      </div>

      {/* ----- Open questions ----- */}
      <div className="report-section">
        <div className="report-section-label">Unresolved questions</div>
        {summary?.unresolved_questions?.length > 0 ? (
          <ol className="report-list">
            {summary.unresolved_questions.map((q, i) => <li key={i}>{q}</li>)}
          </ol>
        ) : (
          <div className="report-empty">Nothing left hanging.</div>
        )}
      </div>

      {/* ----- Speaking-time stats ----- */}
      <div className="report-section">
        <div className="report-section-label">Speaking-time analysis</div>
        <div className="report-stats-grid">
          {stats.length === 0 && (
            <div className="report-empty">No speaking data captured.</div>
          )}
          {stats
            .sort((a, b) => b.totalSeconds - a.totalSeconds)
            .map(s => (
              <div className="stat-block" key={s.identity}>
                <div className="stat-name">{s.identity}</div>
                <div className="stat-figure">
                  {formatSeconds(s.totalSeconds)}
                </div>
                <div className="stat-figure-label">
                  {s.turnCount} turn{s.turnCount === 1 ? '' : 's'}
                </div>
              </div>
            ))}
        </div>
        {stats.length >= 2 && (
          <div style={{
            marginTop: 24, fontFamily: 'var(--mono)', fontSize: 12,
            color: 'var(--paper-faint)', letterSpacing: '0.06em'
          }}>
            Gini coefficient: <span style={{ color: 'var(--amber)' }}>
              {giniCoefficient(stats.map(s => s.totalSeconds)).toFixed(3)}
            </span> &nbsp;·&nbsp; lower is more balanced (0 = perfect equality)
          </div>
        )}
      </div>

      <button className="btn-secondary report-back" onClick={onBack}>
        ← New meeting
      </button>
    </div>
  );
}

function formatSeconds(sec) {
  if (!sec || sec < 1) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Compute the Gini coefficient — the metric used in Table 6.1 of the report
 * to quantify how evenly speaking time is distributed.
 *   0.0 → perfectly equal
 *   1.0 → one person did all the talking
 */
function giniCoefficient(values) {
  if (!values || values.length === 0) return 0;
  const xs = values.map(v => Math.max(0, v));
  const sum = xs.reduce((a, b) => a + b, 0);
  if (sum === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const n = sorted.length;
  let cum = 0;
  for (let i = 0; i < n; i++) {
    cum += (i + 1) * sorted[i];
  }
  return (2 * cum) / (n * sum) - (n + 1) / n;
}
