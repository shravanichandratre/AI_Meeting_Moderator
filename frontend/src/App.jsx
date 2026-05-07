import { useState, useEffect } from 'react';
import JoinScreen from './components/JoinScreen.jsx';
import MeetingRoom from './components/MeetingRoom.jsx';
import PostMeetingReport from './components/PostMeetingReport.jsx';

/**
 * Lightweight client router. We use hash-based routing so the demo works
 * without a real router library.
 *   #/                    → JoinScreen
 *   #/room/<code>         → MeetingRoom
 *   #/report/<code>       → PostMeetingReport
 */
function parseHash() {
  const h = window.location.hash || '#/';
  const parts = h.replace(/^#\//, '').split('/').filter(Boolean);
  if (parts[0] === 'room' && parts[1]) return { view: 'room', roomCode: parts[1] };
  if (parts[0] === 'report' && parts[1]) return { view: 'report', roomCode: parts[1] };
  return { view: 'join' };
}

export default function App() {
  const [route, setRoute] = useState(parseHash());
  const [identity, setIdentity] = useState(() => sessionStorage.getItem('identity') || '');
  const [serverMode, setServerMode] = useState('?');
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark');

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Probe backend mode on mount
  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(d => {
      setServerMode(d.mode || '?');
    }).catch(() => setServerMode('offline'));
  }, []);

  const goToRoom = (roomCode, name) => {
    sessionStorage.setItem('identity', name);
    setIdentity(name);
    window.location.hash = `#/room/${encodeURIComponent(roomCode)}`;
  };

  const goToReport = roomCode => {
    window.location.hash = `#/report/${encodeURIComponent(roomCode)}`;
  };

  const goHome = () => {
    window.location.hash = '#/';
  };

  return (
    <div className="app-shell">
      <header className="brand">
        <div className="brand-mark">
          <em className="brand-q">Q</em>uorum
        </div>
        <div className="brand-meta">
          <span className={`brand-mode-pill ${serverMode === 'live' ? 'live' : ''}`}>
            {serverMode === 'live' ? 'AI · LIVE' : serverMode === 'mock' ? 'DEMO MODE' : '...'}
          </span>
          <button
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
          <button className="brand-signin">Sign in</button>
        </div>
      </header>

      {route.view === 'join' && (
        <JoinScreen onJoin={goToRoom} initialIdentity={identity} />
      )}

      {route.view === 'room' && (
        <MeetingRoom
          roomCode={route.roomCode}
          identity={identity}
          onMeetingEnded={() => goToReport(route.roomCode)}
          onLeave={goHome}
        />
      )}

      {route.view === 'report' && (
        <PostMeetingReport roomCode={route.roomCode} onBack={goHome} />
      )}
    </div>
  );
}
