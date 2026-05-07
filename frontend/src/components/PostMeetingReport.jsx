import { useEffect, useState } from 'react';
import jsPDF from 'jspdf';

export default function PostMeetingReport({ roomCode, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  function downloadPDF() {
    if (!data || downloading) return;
    setDownloading(true);
    try {
      buildPDF(data, roomCode);
    } finally {
      setDownloading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/rooms/${encodeURIComponent(roomCode)}/report`)
      .then(async r => {
        if (!r.ok) {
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

      <div className="report-actions">
        <button className="btn-secondary report-back" onClick={onBack}>
          ← New meeting
        </button>
        <button
          className="btn-primary report-download"
          onClick={downloadPDF}
          disabled={downloading}
        >
          {downloading ? 'Generating PDF…' : '↓ Download PDF'}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PDF builder — programmatic layout, no screenshots
// ---------------------------------------------------------------------------

function buildPDF(data, roomCode) {
  const { summary, stats = [], participants = [], durationMinutes = 0 } = data;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const PW = doc.internal.pageSize.getWidth();   // 210
  const PH = doc.internal.pageSize.getHeight();  // 297
  const ML = 22, MR = 22, MT = 24, MB = 18;
  const CW = PW - ML - MR;                       // usable width = 166

  // Palette
  const INK    = [15, 15, 18];
  const GRAY   = [105, 105, 110];
  const FAINT  = [165, 165, 170];
  const RULE   = [220, 220, 225];
  const AMBER  = [196, 148, 48];
  const AMBER_BG = [250, 243, 225];

  let y = MT;

  // ── utilities ──────────────────────────────────────────────────────────────

  function checkPage(need) {
    if (y + need > PH - MB) {
      addFooter();
      doc.addPage();
      y = MT;
    }
  }

  function hRule(color = RULE, weight = 0.25) {
    doc.setDrawColor(...color);
    doc.setLineWidth(weight);
    doc.line(ML, y, PW - MR, y);
  }

  function sectionHeader(label) {
    checkPage(14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...AMBER);
    doc.text(label.toUpperCase(), ML, y);
    y += 3.5;
    hRule(RULE, 0.2);
    y += 6;
  }

  function listItem(index, text, colOffset = 12) {
    const lines = doc.splitTextToSize(text, CW - colOffset);
    checkPage(lines.length * 5.5 + 5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...AMBER);
    doc.text(String(index + 1).padStart(2, '0'), ML, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text(lines, ML + colOffset, y);
    y += lines.length * 5.5;
    hRule(RULE, 0.15);
    y += 4;
  }

  function emptyNote(text) {
    doc.setFont('times', 'italic');
    doc.setFontSize(10.5);
    doc.setTextColor(...FAINT);
    doc.text(text, ML, y);
    y += 8;
  }

  function addFooter() {
    const fy = PH - 10;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...FAINT);
    const dateStr = new Date().toLocaleDateString('en-US', {
      year: 'numeric', month: 'long', day: 'numeric',
    });
    doc.text(`Generated by Quorum AI · ${dateStr}`, ML, fy);
    doc.text(roomCode, PW - MR, fy, { align: 'right' });
  }

  // ── HEADER ─────────────────────────────────────────────────────────────────

  // Amber accent bar
  doc.setFillColor(...AMBER);
  doc.rect(ML, y, 16, 0.8, 'F');
  y += 5;

  // Eyebrow
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...AMBER);
  doc.text('QUORUM · MEETING REPORT', ML, y);
  y += 10;

  // Room name (italic serif, large)
  doc.setFont('times', 'italic');
  doc.setFontSize(34);
  doc.setTextColor(...INK);
  doc.text(`"${roomCode}"`, ML, y);
  y += 5;

  // Subtitle
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...GRAY);
  doc.text('AI-assisted meeting report', ML, y);
  y += 10;

  // Metadata chips
  const meta = [
    ['DURATION',     `${durationMinutes} min`],
    ['PARTICIPANTS', String(participants.length || stats.length)],
    ['DECISIONS',    String(summary?.decisions?.length || 0)],
    ['ACTION ITEMS', String(summary?.action_items?.length || 0)],
    ['UNRESOLVED',   String(summary?.unresolved_questions?.length || 0)],
  ];
  const colW = CW / meta.length;
  meta.forEach(([label, value], i) => {
    const x = ML + i * colW;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...FAINT);
    doc.text(label, x, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...INK);
    doc.text(value, x, y + 7);
  });
  y += 14;

  hRule(INK, 0.5);
  y += 12;

  // ── SUMMARY ────────────────────────────────────────────────────────────────

  sectionHeader('Summary');
  const summaryParas = (summary?.summary || '').split('\n\n').filter(Boolean);
  if (summaryParas.length > 0) {
    doc.setFont('times', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(...INK);
    for (const para of summaryParas) {
      const lines = doc.splitTextToSize(para, CW);
      checkPage(lines.length * 6 + 6);
      doc.text(lines, ML, y);
      y += lines.length * 6 + 5;
    }
  } else {
    emptyNote('No summary available.');
  }
  y += 6;

  // ── MEETING DYNAMICS ───────────────────────────────────────────────────────

  if (summary?.meeting_dynamics) {
    sectionHeader('Meeting Dynamics');
    const dynLines = doc.splitTextToSize(summary.meeting_dynamics, CW - 8);
    const blockH = dynLines.length * 5.2 + 8;
    checkPage(blockH + 4);

    // Tinted callout box
    doc.setFillColor(...AMBER_BG);
    doc.rect(ML, y - 4, CW, blockH, 'F');
    doc.setFillColor(...AMBER);
    doc.rect(ML, y - 4, 1.5, blockH, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...GRAY);
    doc.text(dynLines, ML + 7, y);
    y += blockH + 6;
  }

  // ── DECISIONS ──────────────────────────────────────────────────────────────

  sectionHeader('Decisions Reached');
  if (summary?.decisions?.length > 0) {
    summary.decisions.forEach((d, i) => listItem(i, d));
  } else {
    emptyNote('No explicit decisions captured.');
  }
  y += 4;

  // ── ACTION ITEMS ───────────────────────────────────────────────────────────

  sectionHeader('Action Items');
  if (summary?.action_items?.length > 0) {
    summary.action_items.forEach((a, i) => {
      const assignee = (a.assignee || 'Unassigned').toUpperCase();
      const descLines = doc.splitTextToSize(a.description || '', CW - 48);
      const rowH = Math.max(descLines.length * 5.2, 8);
      checkPage(rowH + 6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...AMBER);
      doc.text(assignee, ML, y);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(...INK);
      doc.text(descLines, ML + 48, y);
      y += rowH;

      hRule(RULE, 0.15);
      y += 4;
    });
  } else {
    emptyNote('No action items recorded.');
  }
  y += 4;

  // ── UNRESOLVED QUESTIONS ───────────────────────────────────────────────────

  sectionHeader('Unresolved Questions');
  if (summary?.unresolved_questions?.length > 0) {
    summary.unresolved_questions.forEach((q, i) => listItem(i, q));
  } else {
    emptyNote('Nothing left hanging.');
  }
  y += 4;

  // ── SPEAKING-TIME ANALYSIS ─────────────────────────────────────────────────

  if (stats.length > 0) {
    sectionHeader('Speaking-time Analysis');
    const sorted = [...stats].sort((a, b) => b.totalSeconds - a.totalSeconds);
    const maxSec = sorted[0]?.totalSeconds || 1;
    const barX = ML + 90;
    const barMaxW = CW - 90;

    sorted.forEach(s => {
      checkPage(14);

      // Name
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      doc.text(s.identity, ML, y);

      // Time
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...AMBER);
      doc.text(formatSeconds(s.totalSeconds), ML + 52, y);

      // Turns
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...FAINT);
      doc.text(`${s.turnCount} turn${s.turnCount === 1 ? '' : 's'}`, ML + 72, y);

      // Proportional bar
      const barH = 2.5;
      const barY = y - barH + 0.5;
      doc.setFillColor(...RULE);
      doc.rect(barX, barY, barMaxW, barH, 'F');
      doc.setFillColor(...AMBER);
      doc.rect(barX, barY, (s.totalSeconds / maxSec) * barMaxW, barH, 'F');

      y += 9;
      hRule(RULE, 0.15);
      y += 3;
    });

    if (stats.length >= 2) {
      y += 2;
      checkPage(10);
      const gini = giniCoefficient(stats.map(s => s.totalSeconds));
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...FAINT);
      doc.text('Gini coefficient: ', ML, y);
      const labelW = doc.getTextWidth('Gini coefficient: ');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...AMBER);
      doc.text(gini.toFixed(3), ML + labelW, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...FAINT);
      doc.text('  ·  lower is more balanced (0 = perfect equality)', ML + labelW + doc.getTextWidth(gini.toFixed(3)), y);
    }
  }

  addFooter();

  const date = new Date().toISOString().split('T')[0];
  doc.save(`meeting-report-${roomCode}-${date}.pdf`);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatSeconds(sec) {
  if (!sec || sec < 1) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function giniCoefficient(values) {
  if (!values || values.length === 0) return 0;
  const xs = values.map(v => Math.max(0, v));
  const sum = xs.reduce((a, b) => a + b, 0);
  if (sum === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const n = sorted.length;
  let cum = 0;
  for (let i = 0; i < n; i++) cum += (i + 1) * sorted[i];
  return (2 * cum) / (n * sum) - (n + 1) / n;
}
