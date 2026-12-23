import { evaluate } from './evidence';

const availability = ['available', 'disabled', 'unsupported', 'unavailable'];
const unavailable = (reason = 'unconfirmed') => ({ outcome: 'unavailable', reason });
const request = (op) => ({ version: 1, op, capability: 'modern' });

function exact(value, state, ...fields) {
  const keys = ['version', 'state', ...fields];
  return (
    value?.version === 1 &&
    value.state === state &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function available(reply) {
  return (
    exact(reply, 'discovered', 'modern', 'legacy') &&
    availability.includes(reply.legacy) &&
    availability.includes(reply.modern) &&
    reply.modern === 'available'
  );
}

function admission(reply) {
  if (exact(reply, 'started', 'expiresInSeconds') && reply.expiresInSeconds === 30) return null;
  if (
    exact(reply, 'overloaded', 'retryAfterSeconds') &&
    Number.isInteger(reply.retryAfterSeconds) &&
    reply.retryAfterSeconds >= 1 &&
    reply.retryAfterSeconds <= 3600
  ) {
    return { ...unavailable('capacity'), retryAfterSeconds: reply.retryAfterSeconds };
  }
  if (exact(reply, 'expired') || exact(reply, 'signInRequired')) return unavailable('auth');
  if (exact(reply, 'denied')) return unavailable('denied');
  if (exact(reply, 'unsupported') || exact(reply, 'disabled')) return unavailable('unsupported');
  return unavailable();
}

// One controller per page. The page owner supplies an AbortSignal for navigation,
// cancellation or auth loss. The factory MUST return a fresh private binding.
// exchange implements Apps v1. observeGenerated owns automatic negotiation and
// generated sources only. close synchronously stops tracks and peers, including
// work racing abort. Cleanup exchanges are independent of the aborted signal.
export function createModernCheck(createAttempt) {
  let active = false;
  let retryAt = 0;
  return async function run(signal) {
    if (signal?.aborted) return unavailable('cancelled');
    if (!createAttempt) return unavailable('unsupported');
    if (active) return unavailable('busy');
    const remaining = Math.ceil((retryAt - Date.now()) / 1000);
    if (remaining > 0) return { ...unavailable('capacity'), retryAfterSeconds: remaining };
    active = true;
    try {
      const result = await attempt(createAttempt(), signal);
      if (result.retryAfterSeconds) retryAt = Date.now() + result.retryAfterSeconds * 1000;
      return result;
    } catch {
      return unavailable();
    } finally {
      active = false;
    }
  };
}

async function attempt(binding, external) {
  const controller = new AbortController();
  const { signal } = controller;
  let interrupt;
  const interrupted = new Promise((resolve) => {
    interrupt = resolve;
  });
  let stopped;
  const stop = (reason) => {
    stopped ??= unavailable(reason);
    interrupt(stopped);
  };
  const cancel = () => stop('cancelled');
  external?.addEventListener('abort', cancel, { once: true });
  const deadline = Date.now() + 30000;
  const timer = setTimeout(() => stop('timeout'), 30000);
  let pending = false;
  let closed = false;

  async function cleanup(op) {
    try {
      const reply = await binding.exchange(request(op));
      return exact(reply, op === 'cancel' ? 'cancelled' : 'released');
    } catch {
      return false;
    }
  }

  function check() {
    if (external?.aborted) cancel();
    if (Date.now() >= deadline) stop('timeout');
    if (stopped) throw stopped;
  }

  async function work() {
    check();
    const discovery = await binding.exchange({ version: 1, op: 'discover' }, signal);
    check();
    if (!available(discovery)) return unavailable('unsupported');
    pending = true;
    const reply = await binding.exchange(request('begin'), signal);
    if (closed) {
      // Cancellation may beat a late grant. Repeat teardown only on the old binding.
      void cleanup('cancel');
      void cleanup('release');
      return unavailable();
    }
    check();
    const failure = admission(reply);
    if (failure) return failure;
    const observation = await binding.observeGenerated(signal);
    check();
    if (exact(observation, 'expired')) return unavailable('auth');
    return evaluate(observation);
  }

  try {
    let result;
    try {
      result = await Promise.race([work(), interrupted]);
      check();
    } catch {
      result = stopped ?? unavailable();
    } finally {
      closed = true;
      controller.abort();
      try {
        const closing = binding.close();
        if (closing !== undefined) {
          void Promise.resolve(closing).catch(() => {});
          result = unavailable();
        }
      } catch {
        result = unavailable();
      }
    }
    if (pending) {
      if (result.outcome !== 'success') void cleanup('cancel');
      const released = cleanup('release');
      if (result.outcome === 'success') {
        const verified = await Promise.race([released, interrupted]);
        if (verified !== true || stopped || Date.now() >= deadline) {
          void cleanup('cancel');
          return stopped ?? unavailable();
        }
      }
    }
    return stopped ?? result;
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', cancel);
  }
}
