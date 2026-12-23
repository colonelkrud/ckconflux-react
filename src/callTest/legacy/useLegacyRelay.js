import { useEffect, useRef, useState } from 'react';
import { runLegacyRelay } from './relay';

// Keep this hook mounted at page scope so collapsing details or refreshing
// service status cannot reset a capacity limit or launch another attempt.
export function useLegacyRelay(createAttempt) {
  const [result, setResult] = useState({ outcome: 'untested' });
  const [coolingDown, setCoolingDown] = useState(false);
  const active = useRef(null);
  const retryAt = useRef(0);

  useEffect(() => {
    function exit() {
      active.current?.abort();
    }
    window.addEventListener('pagehide', exit);
    return () => {
      window.removeEventListener('pagehide', exit);
      exit();
      active.current = null;
    };
  }, []);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(
      () => setCoolingDown(false),
      Math.max(0, retryAt.current - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [coolingDown]);

  async function start() {
    if (!createAttempt || active.current || Date.now() < retryAt.current) return;
    const controller = new AbortController();
    active.current = controller;
    setResult({ outcome: 'pending' });
    const next = await runLegacyRelay(createAttempt, controller.signal);
    if (active.current !== controller) return;
    active.current = null;
    if (next.retryAfterSeconds) {
      retryAt.current = Date.now() + next.retryAfterSeconds * 1000;
      setCoolingDown(true);
    }
    setResult(next);
  }

  return {
    result,
    start,
    stop: () => active.current?.abort(),
    coolingDown,
    enabled: Boolean(createAttempt),
  };
}
