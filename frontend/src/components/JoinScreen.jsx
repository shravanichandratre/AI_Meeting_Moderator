import { useState } from 'react';

export default function JoinScreen({ onJoin, initialIdentity = '' }) {
  const [name, setName] = useState(initialIdentity);
  const [room, setRoom] = useState('demo-meeting');
  const [error, setError] = useState('');

  const handleSubmit = e => {
    e?.preventDefault?.();
    const cleanName = name.trim().replace(/\s+/g, '_');
    const cleanRoom = room.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleanName) return setError('Enter your name to continue.');
    if (!cleanRoom) return setError('Enter a room code to continue.');
    if (cleanName.length > 32) return setError('Name must be 32 characters or fewer.');
    setError('');
    onJoin(cleanRoom, cleanName);
  };

  return (
    <div className="join">
      <div className="join-left">
        <div className="join-eyebrow">A real-time multi-agent system</div>
        <h1 className="join-title">
          Meetings that<br />actually <em>finish.</em>
        </h1>
        <p className="join-lede">
          A silent observer joins your room, watches who's talking, and quietly nudges
          the right person at the right moment — quiet voices in, dominant voices out,
          and a structured report waiting when you wrap.
        </p>

        <div className="join-features">
          <div className="join-feature">
            <div className="join-feature-label">Monitor Loop</div>
            <div className="join-feature-text">
              Llama&nbsp;3.3 reviews speaking patterns every 20 seconds.
            </div>
          </div>
          <div className="join-feature">
            <div className="join-feature-label">Private Nudges</div>
            <div className="join-feature-text">
              Personalized prompts delivered only to you — no public callouts.
            </div>
          </div>
          <div className="join-feature">
            <div className="join-feature-label">Live Transcript</div>
            <div className="join-feature-text">
              Web&nbsp;Speech&nbsp;API captures audio entirely in-browser.
            </div>
          </div>
          <div className="join-feature">
            <div className="join-feature-label">Structured Report</div>
            <div className="join-feature-text">
              Decisions, action items, and unresolved questions when the meeting ends.
            </div>
          </div>
        </div>
      </div>

      <div className="join-right">
        <form className="join-card" onSubmit={handleSubmit}>
          <div className="join-card-label">
            <span>Join the room</span>
            <span>01 / 01</span>
          </div>

          <div className="field">
            <label className="field-label">Your name</label>
            <input
              className="field-input"
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Priya"
              autoFocus
              maxLength={32}
            />
          </div>

          <div className="field">
            <label className="field-label">Room code</label>
            <input
              className="field-input"
              type="text"
              value={room}
              onChange={e => setRoom(e.target.value)}
              placeholder="demo-meeting"
              maxLength={48}
            />
          </div>

          <button className="btn-primary" type="submit">
            Enter the room <span className="arrow">→</span>
          </button>

          {error && <div className="join-error">// {error}</div>}

          <div className="join-disclaimer">
            // Open the same room code in a second browser tab with a different name
            <br />
            // to simulate a multi-participant meeting.
            <br />
            // The moderator only nudges when there are at least two participants.
          </div>
        </form>
      </div>
    </div>
  );
}
