// Apps #1277 v1. Only tests supply an attempt factory. No live provider is configured.
const availability = ['available', 'disabled', 'unsupported', 'unavailable'];
const routes = new Map([
  ['relayUdp', 'relay-udp'],
  ['relayTcp', 'relay-tcp'],
  ['relayTls', 'relay-tls'],
  ['relayUnknown', 'relay'],
]);

function exact(value, ...keys) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function response(value, state, ...fields) {
  return (
    exact(value, 'version', 'state', ...fields) && value.version === 1 && value.state === state
  );
}

function unavailable(stage = 'unavailable', reason = 'unconfirmed') {
  return { outcome: 'unavailable', reason, stage };
}

function admissionFailure(reply) {
  const seconds = reply?.retryAfterSeconds;
  if (
    response(reply, 'overloaded', 'retryAfterSeconds') &&
    Number.isInteger(seconds) &&
    seconds >= 1 &&
    seconds <= 3600
  ) {
    return { ...unavailable('overloaded', 'capacity'), retryAfterSeconds: seconds };
  }
  if (!response(reply, reply?.state)) return unavailable();
  switch (reply.state) {
    case 'expired':
    case 'denied':
    case 'signInRequired':
      return unavailable(reply.state, 'auth');
    case 'unsupported':
    case 'disabled':
      return unavailable(reply.state, 'unsupported');
    default:
      return unavailable();
  }
}

// One observation window only. The scoped responder must verify fresh generated
// challenges in each direction on the selected pair. Never infer this from bytes,
// an ICE candidate, a successful send() or the requested transport.
function evaluate(observed) {
  if (
    !exact(observed, 'issued', 'allocated', 'selected', 'sent', 'received') ||
    ![observed.issued, observed.allocated, observed.sent, observed.received].every(
      (flag) => typeof flag === 'boolean',
    )
  )
    return unavailable();
  if (!observed.issued) return unavailable('issuance');
  if (!observed.allocated)
    return { outcome: 'attention', reason: 'allocation', stage: 'allocation' };
  const confirmedRoute = routes.get(observed.selected);
  if (!confirmedRoute) return { outcome: 'attention', reason: 'unconfirmed', stage: 'selection' };
  if (observed.sent && observed.received) {
    return { outcome: 'success', stage: 'relayConnectivity', confirmedRoute };
  }
  const reason = observed.sent || observed.received ? 'one-way' : 'stalled';
  return { outcome: 'attention', reason, stage: reason, confirmedRoute };
}

const request = (op) => ({ version: 1, op, capability: 'legacy' });

// A private binding per click owns even a partially constructed peer. Its
// synchronous close() must discard all material and close local resources.
// cancel/release use that same binding independently of the aborted probe.
export async function runLegacyRelay(createAttempt, signal) {
  if (!createAttempt) return unavailable('disabled', 'unsupported');
  const stopped = { outcome: 'skipped', reason: 'cancelled', stage: 'cancelled' };
  if (signal.aborted) return stopped;
  const work = new AbortController();
  let interrupt;
  const interrupted = new Promise((resolve) => {
    interrupt = resolve;
  });
  const stop = () => interrupt(stopped);
  signal.addEventListener('abort', stop);
  const timeout = unavailable('timeout', 'timeout');
  const deadline = Date.now() + 30000;
  const timer = setTimeout(() => interrupt(timeout), 30000);
  let attempt;
  let dispatched = false;
  let closed = false;
  let releasing = false;

  function close() {
    if (closed || !attempt) return;
    closed = true;
    work.abort();
    attempt.close();
  }

  async function cleanup(op) {
    try {
      return await attempt.exchange(request(op));
    } catch {
      return null;
    }
  }

  function inactive() {
    return closed || signal.aborted || Date.now() >= deadline;
  }

  async function check() {
    attempt = createAttempt();
    const discovery = await attempt.exchange({ version: 1, op: 'discover' }, work.signal);
    if (inactive()) return timeout;
    if (
      !response(discovery, 'discovered', 'modern', 'legacy') ||
      !availability.includes(discovery.modern) ||
      !availability.includes(discovery.legacy)
    ) {
      return unavailable();
    }
    if (discovery.legacy !== 'available') {
      return admissionFailure({ version: 1, state: discovery.legacy });
    }
    dispatched = true;
    const reply = await attempt.exchange(request('begin'), work.signal);
    if (closed) {
      // The original cancellation may have reached the service before begin.
      void cleanup('release');
      return stopped;
    }
    if (inactive()) return timeout;
    if (!response(reply, 'started', 'expiresInSeconds') || reply.expiresInSeconds !== 30) {
      return admissionFailure(reply);
    }
    const observed = await attempt.probe({
      iceTransportPolicy: 'relay',
      traffic: 'generated-data',
      deadline,
      signal: work.signal,
    });
    if (inactive()) return timeout;
    const result = evaluate(observed);
    if (result.outcome !== 'success') return result;
    close();
    releasing = true;
    const ack = await cleanup('release');
    if (response(ack, 'expired')) return unavailable('expired', 'auth');
    return response(ack, 'released') ? result : unavailable('cleanup');
  }

  let result;
  try {
    result = await Promise.race([check(), interrupted]);
  } catch {
    result = unavailable();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    try {
      close();
    } catch {
      result = unavailable('cleanup');
    }
    if (signal.aborted) result = stopped;
    else if (Date.now() >= deadline) result = timeout;
    if (dispatched && result?.outcome !== 'success') {
      void cleanup('cancel');
      if (!releasing) void cleanup('release');
    }
  }
  return result;
}
