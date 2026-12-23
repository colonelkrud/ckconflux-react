import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { useEffect, useRef, useState } from 'react';
import { AudioEngine, failure, microphone, preview, release, tone } from './media';

const kinds = { speakers: 'audiooutput', microphone: 'audioinput', camera: 'videoinput' };
const initial = { outcome: 'untested', reason: null };

export function useDeviceCheck(key, reduced) {
  const [result, setResult] = useState(initial);
  const [devices, setDevices] = useState([]);
  const [selected, setSelected] = useState('');
  const current = useRef(null);
  const element = useRef(null);
  const output = key === 'speakers';
  const mic = key === 'microphone';

  useEffect(() => {
    const media = navigator.mediaDevices;
    let revision = 0;
    async function refresh() {
      const request = ++revision;
      if (!media?.enumerateDevices || (output && !AudioEngine()?.prototype.setSinkId)) return;
      try {
        const list = await media.enumerateDevices();
        if (request !== revision) return;
        const options = list.filter((d) => d.kind === kinds[key] && d.deviceId);
        setDevices(options);
        if (selected && !options.some((d) => d.deviceId === selected)) {
          current.current?.dispose();
          current.current = null;
          setSelected('');
          setResult({ outcome: 'attention', reason: 'missing' });
        }
      } catch {
        /* Default input remains usable without device labels. */
      }
    }
    function hide() {
      current.current?.finish('untested', null);
    }
    refresh();
    media?.addEventListener?.('devicechange', refresh);
    window.addEventListener('pagehide', hide);
    return () => {
      revision++;
      media?.removeEventListener?.('devicechange', refresh);
      window.removeEventListener('pagehide', hide);
    };
  }, [key, output, selected, result.reason]);

  useEffect(
    () => () => {
      current.current?.dispose();
      current.current = null;
    },
    [],
  );

  function finish(outcome, reason = null) {
    const session = current.current;
    current.current = null;
    session?.dispose();
    setResult({ outcome, reason });
  }

  async function start() {
    if (current.current) return;
    const cleanups = [];
    const session = {
      active: () => current.current === session,
      cleanup: (fn) => cleanups.push(fn),
      dispose: () => {
        while (cleanups.length) cleanups.pop()();
      },
      update(outcome, reason) {
        if (session.active()) setResult({ outcome, reason });
      },
      finish(outcome, reason) {
        if (session.active()) finish(outcome, reason);
      },
      fail(reason) {
        session.finish(
          ['unsupported', 'recorder', 'missing'].includes(reason) ? 'unavailable' : 'attention',
          reason,
        );
      },
    };
    current.current = session;
    session.update('pending', output ? 'tone' : 'request');
    try {
      if (output) {
        await tone(session, selected);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) return session.fail('unsupported');
      const constraint = selected ? { deviceId: { exact: selected } } : true;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: mic && constraint,
        video: !mic && constraint,
      });
      if (!session.active()) return release(stream);
      const tracks = stream.getTracks();
      session.cleanup(() => {
        tracks.forEach((track) => (track.onended = null));
        release(stream);
      });
      if (!tracks.length || tracks.some((t) => t.readyState === 'ended')) return session.fail('missing');
      tracks.forEach((track) => (track.onended = () => session.fail('interrupted')));
      if (mic) microphone(session, stream, element.current, reduced);
      else {
        session.update('pending', 'starting');
        preview(session, stream, element.current);
      }
    } catch (error) {
      session.fail(failure(error));
    }
  }

  return {
    key,
    result,
    devices,
    selected,
    element,
    start,
    select(id) {
      finish('untested');
      setSelected(id);
    },
    stop() {
      finish(result.reason === 'live' ? 'success' : 'untested');
    },
    skip() {
      finish('skipped');
    },
    confirm(heard) {
      finish(heard ? 'success' : 'attention', heard ? null : 'inaudible');
    },
    record() {
      try {
        current.current?.record?.();
      } catch {
        current.current?.fail('recorder');
      }
    },
  };
}

export function useLocalChecks() {
  const reduced = usePrefersReducedMotion();
  const speakers = useDeviceCheck('speakers', reduced);
  const microphone = useDeviceCheck('microphone', reduced);
  const camera = useDeviceCheck('camera', reduced);
  const devices = [speakers, microphone, camera];
  return {
    devices,
    checks: Object.fromEntries(devices.map((device) => [device.key, device.result])),
    retry(key) {
      devices.find((device) => device.key === key)?.start();
    },
  };
}
