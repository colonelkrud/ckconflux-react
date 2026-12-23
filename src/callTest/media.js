export const AudioEngine = () => window.AudioContext || window.webkitAudioContext;

export function failure(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'missing';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    case 'NotSupportedError':
      return 'unsupported';
    default:
      return 'interrupted';
  }
}

function contextFor(session) {
  const Context = AudioEngine();
  if (!Context) throw new DOMException('', 'NotSupportedError');
  const context = new Context();
  session.cleanup(() => context.close().catch(() => {}));
  return context;
}

export async function tone(session, id) {
  const context = contextFor(session);
  await context.resume();
  if (!session.active()) return;
  if (id) await context.setSinkId(id);
  if (!session.active()) return;
  const source = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.12, now + 0.03);
  gain.gain.linearRampToValueAtTime(0, now + 0.8);
  source.connect(gain).connect(context.destination);
  source.onended = () => session.finish('pending', 'confirm');
  session.cleanup(() => {
    source.onended = null;
    source.disconnect();
    gain.disconnect();
  });
  source.start();
  source.stop(now + 0.8);
}

export function release(stream) {
  stream.getTracks().forEach((track) => {
    if (track.readyState !== 'ended') track.stop();
  });
}

export function preview(session, stream, video) {
  let lastTime = 0;
  let frames = 0;
  let frameId;
  let lastFrame = performance.now();
  function advance() {
    lastFrame = performance.now();
    if (++frames === 2) session.update('success', 'live');
  }
  function frame() {
    if (!session.active()) return;
    advance();
    frameId = video.requestVideoFrameCallback(frame);
  }
  const watchdog = setInterval(() => {
    if (!video.requestVideoFrameCallback && video.readyState >= 2 && video.currentTime > lastTime) {
      lastTime = video.currentTime;
      advance();
    }
    if (performance.now() - lastFrame > 4000) session.fail('frozen');
  }, 500);
  session.cleanup(() => {
    clearInterval(watchdog);
    if (frameId != null) video.cancelVideoFrameCallback?.(frameId);
    video.srcObject = null;
  });
  video.srcObject = stream;
  if (video.requestVideoFrameCallback) frameId = video.requestVideoFrameCallback(frame);
  video.play().catch(() => session.fail('interrupted'));
}

function playback(session, clip) {
  const audio = new Audio();
  const url = URL.createObjectURL(clip);
  const timeout = setTimeout(() => session.fail('playback'), 8000);
  session.cleanup(() => {
    clearTimeout(timeout);
    audio.onended = audio.onerror = null;
    audio.pause();
    audio.removeAttribute('src');
    URL.revokeObjectURL(url);
  });
  session.update('pending', 'playing');
  audio.onended = () => session.finish('pending', 'confirm');
  audio.onerror = () => session.fail('playback');
  audio.src = url;
  audio.play().catch(() => session.fail('playback'));
}

export function microphone(session, stream, meter, reduced) {
  const context = contextFor(session);
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  source.connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  let heard = false;
  let ticks = 0;
  let level = 0;
  const interval = setInterval(() => {
    analyser.getByteTimeDomainData(samples);
    let peak = 0;
    for (const value of samples) peak = Math.max(peak, Math.abs(value - 128));
    level = Math.max(level, peak);
    if (++ticks % (reduced ? 12 : 3) === 0) {
      meter.value = Math.min(100, level * 3);
      level = 0;
    }
    if (peak > 3) heard = true;
  }, 40);
  session.cleanup(() => {
    clearInterval(interval);
    meter.value = 0;
    source.disconnect();
    analyser.disconnect();
  });
  context.resume().catch(() => session.fail('unsupported'));
  if (!window.MediaRecorder || !URL.createObjectURL) {
    session.update('unavailable', 'recorder-active');
    return;
  }
  session.update('pending', 'listening');
  session.record = () => {
    session.record = null;
    heard = false;
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    let timeout;
    session.cleanup(() => {
      clearTimeout(timeout);
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
      if (recorder.state !== 'inactive') recorder.stop();
      chunks.length = 0;
    });
    recorder.ondataavailable = ({ data }) => {
      if (data.size) chunks.push(data);
    };
    recorder.onerror = () => session.fail('recorder');
    recorder.onstop = () => {
      if (!session.active()) return;
      if (!heard) return session.fail('silent');
      if (!chunks.length) return session.fail('recorder');
      const clip = new Blob(chunks, { type: recorder.mimeType });
      session.dispose();
      try {
        playback(session, clip);
      } catch {
        session.fail('playback');
      }
    };
    recorder.start();
    session.update('pending', 'recording');
    timeout = setTimeout(() => {
      timeout = setTimeout(() => session.fail('recorder'), 2000);
      if (recorder.state === 'recording') recorder.stop();
      if (session.active()) release(stream);
    }, 5000);
  };
}
