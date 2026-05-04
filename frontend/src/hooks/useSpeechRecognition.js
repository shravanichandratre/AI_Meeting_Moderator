import { useEffect, useRef, useState, useCallback } from 'react';

/**
 * Browser-based speech recognition using the Web Speech API.
 *
 * - Free, no server-side STT needed for the prototype.
 * - Works in Chrome, Edge, and Safari (with vendor prefixes).
 * - When the API isn't available, the hook reports unsupported=true and
 *   the UI falls back to the manual text input.
 *
 * onFinalResult fires once per finalized utterance with the text and the
 * estimated duration in ms (computed from start/end timestamps).
 */
export function useSpeechRecognition({ onFinalResult, lang = 'en-US' } = {}) {
  const SpeechRecognition =
    typeof window !== 'undefined' &&
    (window.SpeechRecognition || window.webkitSpeechRecognition);
  const supported = Boolean(SpeechRecognition);

  const recognitionRef = useRef(null);
  const onFinalRef = useRef(onFinalResult);
  onFinalRef.current = onFinalResult;

  const startedAtRef = useRef(0);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState(null);

  // Track whether the user *intends* to be listening — used to auto-restart
  // because Chrome stops the recognizer after a few seconds of silence.
  const wantListeningRef = useRef(false);

  useEffect(() => {
    if (!supported) return;

    const rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang;

    rec.onresult = e => {
      let interimText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const transcript = result[0].transcript.trim();
        if (result.isFinal) {
          if (transcript) {
            const durationMs = Math.max(800, Date.now() - startedAtRef.current);
            startedAtRef.current = Date.now();
            onFinalRef.current?.(transcript, durationMs);
          }
        } else {
          interimText += transcript + ' ';
        }
      }
      setInterim(interimText.trim());
    };

    rec.onerror = e => {
      // 'no-speech' and 'aborted' are routine; suppress the noise
      if (e.error && e.error !== 'no-speech' && e.error !== 'aborted') {
        setError(e.error);
        console.warn('SpeechRecognition error:', e.error);
      }
    };

    rec.onend = () => {
      setListening(false);
      setInterim('');
      // Auto-restart if the user still wants to be listening (Chrome stops on silence)
      if (wantListeningRef.current) {
        try {
          rec.start();
          startedAtRef.current = Date.now();
          setListening(true);
        } catch {
          // Already started — ignore
        }
      }
    };

    recognitionRef.current = rec;

    return () => {
      wantListeningRef.current = false;
      try { rec.stop(); } catch {}
    };
  }, [supported, lang, SpeechRecognition]);

  const start = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec || listening) return;
    setError(null);
    wantListeningRef.current = true;
    try {
      rec.start();
      startedAtRef.current = Date.now();
      setListening(true);
    } catch (err) {
      console.warn('start() failed:', err.message);
    }
  }, [listening]);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    wantListeningRef.current = false;
    if (rec && listening) {
      try { rec.stop(); } catch {}
    }
    setListening(false);
    setInterim('');
  }, [listening]);

  return { supported, listening, interim, error, start, stop };
}
