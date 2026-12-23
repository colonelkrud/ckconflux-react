import { stateLabel } from '../status/status';

export const outcomes = {
  success: 'Passed',
  pending: 'In progress',
  unavailable: 'Unavailable',
  skipped: 'Skipped',
  attention: 'Needs attention',
  untested: 'Not tested',
};

export const devices = { speakers: 'Speakers', microphone: 'Microphone', camera: 'Camera' };
export const networks = { modern: 'Element Call', legacy: 'Older client relay' };
const reasons = new Set([
  'denied',
  'missing',
  'busy',
  'unsupported',
  'interrupted',
  'silent',
  'playback',
  'inaudible',
  'frozen',
  'recorder',
  'timeout',
  'blocked',
  'one-way',
  'capacity',
  'auth',
  'allocation',
  'stalled',
  'cancelled',
  'unconfirmed',
]);
const routes = ['direct-udp', 'direct-tcp', 'relay-udp', 'relay-tls', 'relay-tcp', 'relay'];
const metrics = [
  ['rttMs', 'Round trip', 'ms', 60000],
  ['jitterMs', 'Jitter', 'ms', 60000],
  ['lossPercent', 'Loss', '%', 100],
  ['bitrateKbps', 'Estimated available bitrate', 'kbps', 10000000],
];

export function serviceContext(status) {
  const note =
    status.phase === 'loading'
      ? 'Checking service status…'
      : status.noSnapshot
        ? 'No status snapshot available.'
        : status.stale
          ? 'Status is out of date.'
          : status.phase !== 'ready' || status.refreshError || !status.freshSnapshot
            ? 'Current status could not be verified.'
            : '';
  const state = (...keys) => {
    if (note) return 'unknown';
    const values = keys.map((key) => status.checks?.[key]).filter((value) => value !== undefined);
    return values.length && values.every((value) => value === values[0]) ? values[0] : 'unknown';
  };
  return { note, modern: state('calls', 'matrixrtc', 'livekit'), legacy: state('turn', 'turnify') };
}

// Producers set success only after verified transfer and confirmedRoute only for a selected path.
// Raw device, session and peer objects must never be serialized or rendered.
export function resultFor(key, check) {
  const outcome =
    typeof check?.outcome === 'string' && Object.hasOwn(outcomes, check.outcome)
      ? check.outcome
      : 'untested';
  const reason = reasons.has(check?.reason) ? check.reason : null;
  const details = [];
  if (Object.hasOwn(networks, key) && ['success', 'attention'].includes(outcome)) {
    const route = routes.includes(check.confirmedRoute) ? check.confirmedRoute : null;
    if (key === 'legacy' && outcome === 'success' && !route?.startsWith('relay')) {
      return { outcome: 'attention', reason: 'unconfirmed', details };
    }
    if (route && (key !== 'legacy' || route.startsWith('relay'))) details.push(route);
    for (const [field, label, unit, max] of metrics) {
      const value = check.measurements?.[field];
      if (Number.isFinite(value) && value >= 0 && value <= max)
        details.push(`${label} ${Math.round(value)} ${unit}`);
    }
    return { outcome, reason, details, route };
  }
  return { outcome, reason, details };
}

export function supportReport(checks, connections, status) {
  const lines = [];
  for (const [key, title] of Object.entries({ ...devices, ...networks })) {
    const result = resultFor(key, Object.hasOwn(devices, key) ? checks[key] : connections[key]);
    lines.push(
      [title, outcomes[result.outcome], result.reason, ...result.details]
        .filter(Boolean)
        .join(' · '),
    );
  }
  const service = serviceContext(status);
  for (const [key, title] of Object.entries(networks)) {
    lines.push(`${title} service · ${stateLabel(service[key])}`);
  }
  return lines.join('\n');
}
