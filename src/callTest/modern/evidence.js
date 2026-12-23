const routes = new Map([
  ['directUdp', 'direct-udp'],
  ['directTcp', 'direct-tcp'],
  ['turnUdp', 'relay-udp'],
  ['turnTls', 'relay-tls'],
]);

function counter(n) {
  return Number.isSafeInteger(n) && n >= 0;
}

// Two snapshots of the same inbound stream and selected pair within this attempt.
// WebRTC stats use seconds, bits per second, cumulative packet counts and ms timestamps.
function quality({ before, after } = {}) {
  const metrics = {};
  if (
    !before ||
    !after ||
    !Number.isFinite(before.timestamp) ||
    before.timestamp < 0 ||
    !Number.isFinite(after.timestamp) ||
    after.timestamp <= before.timestamp ||
    after.timestamp - before.timestamp > 30000
  )
    return metrics;
  function convert(key, value, factor, max) {
    if (Number.isFinite(value) && value >= 0 && value * factor <= max)
      metrics[key] = value * factor;
  }
  convert('rttMs', after.currentRoundTripTime, 1000, 60000);
  convert('jitterMs', after.jitter, 1000, 60000);
  convert('bitrateKbps', after.availableOutgoingBitrate, 0.001, 10000000);
  if (
    [before.packetsReceived, after.packetsReceived, before.packetsLost, after.packetsLost].every(
      counter,
    )
  ) {
    const received = after.packetsReceived - before.packetsReceived;
    const lost = after.packetsLost - before.packetsLost;
    const total = received + lost;
    if (received >= 0 && lost >= 0 && total > 0 && counter(total))
      metrics.lossPercent = 100 * (lost / total);
  }
  return metrics;
}

// The trusted observer must count only fresh, matched synthetic samples in this
// window: the outbound pattern at the responder and a distinct reply here.
// Never use frames sent, RTP bytes, or an SDK connectivity verdict as decode proof.
function decoded(track) {
  if (track?.generatedPatternMatched !== true) return false;
  return ['sent', 'received', 'decodedAtPeer', 'decodedHere'].every(
    (key) => counter(track?.[key]) && track[key] > 0,
  );
}

export function evaluate(observation) {
  const {
    signaling,
    connected,
    selected,
    sent,
    received,
    decodedAtPeer,
    decodedHere,
    audio,
    video,
    stats,
  } = observation ?? {};
  const attention = (reason) => ({ outcome: 'attention', reason });
  if (typeof signaling !== 'boolean' || typeof connected !== 'boolean')
    return attention('unconfirmed');
  if (signaling !== true) return { ...attention('blocked'), stage: 'signaling' };
  if (connected !== true) return { ...attention('blocked'), stage: 'webrtc' };
  if (typeof sent !== 'boolean' || typeof received !== 'boolean') return attention('unconfirmed');
  if (sent !== true || received !== true)
    return attention((sent === true) !== (received === true) ? 'one-way' : 'stalled');
  if (decodedAtPeer !== true || decodedHere !== true || !decoded(audio) || !decoded(video))
    return attention('unconfirmed');
  const confirmedRoute = routes.get(selected);
  if (!confirmedRoute && selected !== undefined && selected !== 'unknown')
    return attention('unconfirmed');
  return {
    outcome: 'success',
    ...(confirmedRoute && { confirmedRoute }),
    measurements: quality(stats ?? undefined),
  };
}
