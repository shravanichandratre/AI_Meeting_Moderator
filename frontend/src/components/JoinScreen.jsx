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
        {/* <div className="join-eyebrow">AI-powered meeting intelligence</div> */}
        <h1 className="join-title">
          Meetings that<br />actually <em>finish.</em>
        </h1>
        <p className="join-lede">
          Quorum joins every call as a silent AI moderator tracking who speaks,
          nudging the right people at the right moment, and handing you a structured
          report the instant the call ends.
        </p>

        <div className="join-features">
          <div className="join-feature">
            <div className="join-feature-label">Real-time Analysis</div>
            <div className="join-feature-text">
              Continuously monitors speaking patterns and meeting dynamics as they unfold.
            </div>
          </div>
          <div className="join-feature">
            <div className="join-feature-label">Private Nudges</div>
            <div className="join-feature-text">
              Discreet, personalized guidance delivered only to you, no public call-outs.
            </div>
          </div>
          <div className="join-feature">
            <div className="join-feature-label">Live Transcript</div>
            <div className="join-feature-text">
              Browser-native capture. No plugins, no downloads, no data leaving your device.
            </div>
          </div>
          <div className="join-feature">
            <div className="join-feature-label">Instant Report</div>
            <div className="join-feature-text">
              Decisions, owners, and open questions structured and ready the moment you end.
            </div>
          </div>
        </div>
      </div>

      <div className="join-right">
        <form className="join-card" onSubmit={handleSubmit}>
          <div className="join-card-label">
            <span>Start your session</span>
            {/* <span className="join-card-free">Free · No signup required</span> */}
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
              placeholder="my-team-standup"
              maxLength={48}
            />
          </div>

          <button className="btn-primary" type="submit">
            Start meeting <span className="arrow">→</span>
          </button>

          {error && <div className="join-error">{error}</div>}

          <div className="join-disclaimer">
            Share the same room code with your team to meet together.
            Quorum's AI moderator activates once at least two participants have joined.
          </div>
        </form>
      </div>
    </div>
  );
}
