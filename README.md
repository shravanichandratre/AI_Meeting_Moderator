# AI Meeting Moderator — Prototype

A working browser-based prototype of the **AI Meeting Moderator** system described
in the CMPE 295B final report. The prototype implements the full AI intelligence
layer of the original design — the 20-second monitor loop, private/broadcast nudge
routing, and the structured post-meeting report — and runs end-to-end on a single
laptop with **zero external accounts required**.

---

## 1. What this prototype demonstrates

Every AI capability described in the report is live and observable in this build:

| Feature (report reference) | Where it lives in the code |
| --- | --- |
| 20-second monitor loop (Ch. 4, Fig. 4.1) | `backend/lib/monitorLoop.js` |
| Groq Llama 3.3 analysis prompt (Appendix A) | `backend/lib/prompts.js` → `buildMonitorPrompt` |
| End-of-meeting summary prompt (Appendix B) | `backend/lib/prompts.js` → `buildSummaryPrompt` |
| Nudge templates (Table 4.1) | `backend/lib/nudgeRouter.js` |
| Private vs. broadcast routing | `backend/lib/nudgeRouter.js` + `backend/server.js` |
| Per-participant speaking stats (Table 4.2) | `backend/lib/store.js` |
| Live participant pane + speaking-time bars | `frontend/src/components/ParticipantPanel.jsx` |
| Live transcript feed | `frontend/src/components/TranscriptPanel.jsx` |
| Dismissible nudge cards | `frontend/src/components/NudgePanel.jsx` |
| Post-meeting structured report | `frontend/src/components/PostMeetingReport.jsx` |
| Gini coefficient (Table 6.1 metric) | `frontend/src/components/PostMeetingReport.jsx` |

---

## 2. Architectural substitutions (and why)

The original report describes a five-service free-tier deployment (LiveKit Cloud,
Groq, Vercel, Supabase, Render). To make this prototype **runnable in five minutes
with no signups**, three transport/infrastructure layers are swapped for in-process
equivalents. The **AI logic itself is unchanged.**

| Report layer | Prototype substitution | Rationale |
| --- | --- | --- |
| LiveKit Cloud audio + data channel | Plain WebSocket on `/ws` | Same fan-out semantics, no JWT/account |
| Groq Whisper STT | Browser **Web Speech API** | Free, no server STT, falls back to manual text input |
| Supabase Postgres | In-memory store with identical schema | One-file swap to wire up real Supabase later |
| Render-hosted bot | Same Node process as the WS server | Simplifies local development |
| Vercel-hosted SPA | Vite dev server with proxy to backend | Same React app, just dev-mode |

Crucially, the **monitor loop, prompt templates, nudge router, and summary
generator are byte-for-byte the same code paths** that would run against the
real services. Swapping in LiveKit + Supabase later means replacing transport
and persistence adapters, not the AI core.

---

## 3. Mock mode — running without a Groq API key

If you don't set `GROQ_API_KEY`, the backend runs in **MOCK MODE**:

- The monitor loop uses deterministic heuristics that mirror what the LLM would
  return: dominant speaker = anyone holding >60% of the recent window; quiet
  speaker = lowest cumulative time AND zero in the current window; `no_decision_yet`
  = absence of decision-language regex (`let's do`, `agreed`, `sgtm`, etc.) over the
  threshold; `meeting_running_long` = elapsed > threshold.
- The end-of-meeting summary uses keyword frequency to pull out highlights and
  populates the same JSON shape as the LLM (`summary`, `decisions`,
  `action_items`, `unresolved_questions`).

The frontend shows a **MOCK / LIVE** pill in the header so you always know which
mode the backend is in. Mock mode is intentionally good enough that a reviewer
can experience the full UX without provisioning anything.

To switch to real LLM mode, drop your free Groq key into `backend/.env` and
restart. No code changes.

---

## 4. Setup

**Prerequisites:** Node.js 18+ and npm.

```bash
# from the project root
cd backend && npm install
cd ../frontend && npm install
```

Optional — copy `backend/.env.example` to `backend/.env` and add your Groq key
if you want real LLM inference:

```bash
cp backend/.env.example backend/.env
# edit backend/.env and set GROQ_API_KEY=gsk_...
```

---

## 5. Running

You need two terminals.

**Terminal 1 — backend:**

```bash
cd backend
npm start
```

You should see:
```
[server] AI Meeting Moderator backend listening on http://localhost:3001
[server] Mode: MOCK (set GROQ_API_KEY to enable Llama 3.3)
[monitor] loop started — interval 20000ms
```

**Terminal 2 — frontend:**

```bash
cd frontend
npm run dev
```

Open the printed URL (typically `http://localhost:5173`).

---

## 6. Trying the prototype

1. Open the URL in **two browser tabs** (or one regular + one incognito so they
   don't share the session).
2. In each tab, enter a different name (e.g. `alice` and `bob`) and the **same
   room code** (e.g. `demo`).
3. Use the **mic button** to dictate (Chrome and Edge support Web Speech API
   natively) or type into the text box and press send. Each chunk is broadcast
   to all participants.
4. To trigger the **dominant-speaker nudge**, have one tab send 4–5 long
   messages in a row while the other stays silent. Within ~20 seconds the busy
   tab should receive a private "stage time" nudge.
5. To trigger the **quiet nudge**, do the inverse — have only one tab speak.
6. To trigger the **no-decision broadcast**, lower `NO_DECISION_THRESHOLD_MIN`
   in `backend/.env` to `0` and let the meeting run a window without any
   decision phrasing.
7. Click **End meeting** to generate the structured summary — you'll be taken
   to the post-meeting report page with summary, decisions, action items,
   unresolved questions, and the speaking-time analysis with Gini coefficient.

---

## 7. Project layout

```
ai-meeting-moderator/
├── README.md                       (this file)
├── backend/
│   ├── server.js                   Express + WebSocketServer; REST + WS endpoints
│   ├── .env.example                Optional Groq key + tunable thresholds
│   └── lib/
│       ├── store.js                In-memory mirror of Supabase schema (Table 4.2)
│       ├── prompts.js              Appendix A + B prompt templates, verbatim
│       ├── groqClient.js           Groq SDK wrapper + mock-mode heuristics
│       ├── nudgeRouter.js          Table 4.1 templates + cooldown throttling
│       └── monitorLoop.js          The 20-second tick (Fig. 4.1)
└── frontend/
    ├── index.html
    ├── vite.config.js              Proxies /api and /ws to localhost:3001
    └── src/
        ├── App.jsx                 Hash router: join → room → report
        ├── styles.css              Dark editorial / observatory theme
        ├── hooks/
        │   ├── useWebSocket.js     WS connection + transcript send
        │   └── useSpeechRecognition.js   Web Speech API wrapper
        └── components/
            ├── JoinScreen.jsx
            ├── MeetingRoom.jsx     Three-pane orchestrator
            ├── ParticipantPanel.jsx
            ├── TranscriptPanel.jsx
            ├── NudgePanel.jsx
            └── PostMeetingReport.jsx
```

---

## 8. Mapping prototype behavior back to report chapters

- **Chapter 2 (Architecture):** The five-layer stack is preserved — frontend,
  transport, backend bot, intelligence, persistence. Three layers are
  in-process for this prototype; the seams are clean enough to swap real
  services in.
- **Chapter 4 (Design):** All four nudge types from Table 4.1 are implemented
  with the exact recipient routing (private vs. broadcast). Schema in
  `store.js` follows Table 4.2 column-for-column.
- **Chapter 5 (Implementation):** The silent observer pattern is implemented
  as the WebSocket server itself — it accumulates per-speaker transcript
  chunks, runs the monitor loop on a `setInterval`, and routes nudges via
  per-connection WS message targeting (the analog of LiveKit's
  `destination_sids`).
- **Chapter 6 (Testing):** Smoke-tested end-to-end with two simulated WS
  participants; full transcript flow, nudge routing, and summary generation
  verified.
- **Chapter 7 (Performance):** Mock-mode monitor tick completes in <5 ms; LLM
  mode adds the Groq round-trip (~1 s in the report's measurements).

---

## 9. Known prototype scope

This is a faithful **functional prototype**, not a production deployment:

- Web Speech API requires Chrome/Edge for live dictation; Safari/Firefox users
  fall back to the manual text input, which exercises the same downstream
  pipeline.
- In-memory storage means transcripts are lost on backend restart — replace
  `backend/lib/store.js` with a Supabase adapter for persistence.
- No authentication on the WebSocket; room codes are the only access control.
  LiveKit JWT integration would replace this in production.
- The prototype runs on a single Node process. The original Render deployment
  is straightforward but adds the keep-alive plumbing described in Chapter 8.

None of these affect the **AI behavior** under evaluation — the monitor loop,
nudge routing, and summary generation are exactly what the report describes.
