// Test-only examples. Producers verify bidirectional traffic before reporting success.
export const relayed = {
  modern: {
    outcome: 'success',
    confirmedRoute: 'relay-tls',
    measurements: { rttMs: 35.6, jitterMs: 4.2, lossPercent: 1.8, bitrateKbps: 920.1 },
  },
  legacy: { outcome: 'unavailable', reason: 'capacity' },
};
export const restricted = {
  modern: { outcome: 'attention', reason: 'blocked' },
  legacy: { outcome: 'success', confirmedRoute: 'relay-udp' },
};
