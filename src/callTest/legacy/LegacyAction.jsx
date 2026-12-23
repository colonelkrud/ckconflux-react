const guidance = {
  disabled: 'This relay check is turned off. You can still check Element Call.',
  unsupported: 'Try a recent browser that supports relay connections.',
  denied: 'Access was denied. Check your account permissions.',
  signInRequired: 'Sign in before starting a new check.',
  expired: 'Your session expired. Sign in again and start a new check.',
  issuance: 'The relay could not grant access. Try again later.',
  allocation: 'The relay could not reserve a connection. Try another network.',
  selection: 'We couldn’t confirm a relay path. Try another browser or network.',
  'one-way': 'Test data travelled only one way. Try another network.',
  stalled: 'No test data came through. Check your network and retry.',
  timeout: 'The check timed out. Check your connection and retry.',
  unavailable: 'The relay check is unavailable. Try again later.',
  cleanup: 'We couldn’t confirm the session ended. Try again later.',
  cancelled: 'Relay check stopped.',
  relayConnectivity:
    'Only generated data travelled both ways. This does not test media, signaling, encryption or your app.',
};

// Render inside #90's older-client disclosure. Pass relay.result to
// connections.legacy and route any shared legacy retry through relay.start.
export default function LegacyAction({ relay }) {
  const { result, enabled, coolingDown, start, stop } = relay;
  const pending = result.outcome === 'pending';
  const first = result.outcome === 'untested';
  const message = coolingDown
    ? 'The relay is busy. Wait ' + result.retryAfterSeconds + ' seconds before retrying.'
    : guidance[result.stage] || 'Send generated test data through a relay for up to 30 seconds.';
  if (!enabled) return <p>{guidance.disabled}</p>;
  return (
    <div className="space-y-2">
      <p role="status">{pending ? 'Checking the relay…' : message}</p>
      <button
        type="button"
        className="min-h-11 rounded-xl border border-white/20 px-4 py-2 font-semibold text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 disabled:opacity-50"
        disabled={coolingDown || ['disabled', 'unsupported'].includes(result.stage)}
        onClick={() => {
          document.getElementById('legacy')?.focus();
          if (pending) stop();
          else start();
        }}
      >
        {pending ? 'Stop relay check' : first ? 'Check older client relay' : 'Retry relay check'}
      </button>
    </div>
  );
}
