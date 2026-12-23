import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import CallTest from '../../pages/CallTest';
import { resultFor } from '../results';
import { createModernCheck } from './index';

// Apps #1277, docs/reference/call-test/v1 @ 5884e3b. Aggregate evidence is
// deliberately insufficient without per-track deltas from a trusted observer.
const discovered = { version: 1, state: 'discovered', modern: 'available', legacy: 'disabled' };
const started = { version: 1, state: 'started', expiresInSeconds: 30 };
const released = { version: 1, state: 'released' };
const track = {
  generatedPatternMatched: true,
  sent: 12,
  received: 10,
  decodedAtPeer: 9,
  decodedHere: 8,
};
const media = {
  signaling: true,
  connected: true,
  sent: true,
  received: true,
  decodedAtPeer: true,
  decodedHere: true,
  audio: track,
  video: track,
};
const before = { timestamp: 100, packetsLost: 2, packetsReceived: 100 };
const after = {
  timestamp: 1100,
  packetsLost: 3,
  packetsReceived: 199,
  currentRoundTripTime: 0.035,
  jitter: 0.004,
  availableOutgoingBitrate: 920000,
};

function fixture(observation = media, replies = {}) {
  const responses = {
    discover: discovered,
    begin: started,
    cancel: { version: 1, state: 'cancelled' },
    release: released,
    ...replies,
  };
  const exchange = vi.fn(({ op }) => responses[op]);
  const observeGenerated = vi.fn(() => observation);
  const close = vi.fn();
  const binding = { exchange, observeGenerated, close };
  return {
    ...binding,
    run: createModernCheck(() => binding),
    ops: () => exchange.mock.calls.map(([message]) => message.op),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('defaults off and never starts with invalid discovery', async () => {
  expect(await createModernCheck()()).toEqual({ outcome: 'unavailable', reason: 'unsupported' });
  for (const patch of [
    { modern: 'disabled' },
    { modern: 'unsupported' },
    { modern: 'unavailable' },
    { legacy: null },
    { version: 2 },
    { url: 'private' },
  ]) {
    const test = fixture(media, { discover: { ...discovered, ...patch } });
    expect((await test.run()).outcome).toBe('unavailable');
    expect(test.ops()).toEqual(['discover']);
    expect(test.close).toHaveBeenCalledOnce();
  }
});

it.each([
  ['directUdp', 'direct-udp'],
  ['directTcp', 'direct-tcp'],
  ['turnUdp', 'relay-udp'],
  ['turnTls', 'relay-tls'],
  ['unknown', null],
  [undefined, null],
])('reports only verified selection %s', async (selected, route) => {
  const test = fixture({ ...media, selected, offered: 'turnTls', candidate: 'private' });
  const check = await test.run();
  expect(resultFor('modern', check)).toMatchObject({ outcome: 'success', route });
  expect(JSON.stringify(check)).not.toContain('private');
  expect(test.ops()).toEqual(['discover', 'begin', 'release']);
  expect(test.exchange.mock.calls.map(([message]) => message)).toEqual([
    { version: 1, op: 'discover' },
    { version: 1, op: 'begin', capability: 'modern' },
    { version: 1, op: 'release', capability: 'modern' },
  ]);
  expect(test.close).toHaveBeenCalledOnce();
  expect(test.observeGenerated.mock.calls[0][0].aborted).toBe(true);
});

it.each([
  { signaling: false },
  { connected: false },
  { sent: false },
  { received: false },
  { sent: false, received: false },
  { decodedAtPeer: false },
  { decodedHere: false },
  { audio: undefined, video: undefined },
  { video: { ...track, generatedPatternMatched: false } },
  { audio: { ...track, decodedHere: 0 } },
  { video: { ...track, decodedAtPeer: 0 } },
  { audio: { ...track, sent: true } },
  { video: { ...track, received: Infinity } },
  { selected: 'relayTcp' },
  { connected: false, selected: 'turnTls' },
])('rejects missing proof %j', async (patch) => {
  const test = fixture({ ...media, ...patch });
  expect((await test.run()).outcome).toBe('attention');
  expect(test.ops()).toEqual(['discover', 'begin', 'cancel', 'release']);
  expect(test.close).toHaveBeenCalledOnce();
});

it('keeps unmeasured quantities unknown', async () => {
  for (const stats of [
    undefined,
    { before, after: before },
    { before, after: { ...after, timestamp: 50000 } },
    { before, after: { timestamp: 200, packetsLost: 2, packetsReceived: 100 } },
    {
      before,
      after: {
        timestamp: 200,
        packetsLost: 1,
        packetsReceived: 102,
        jitter: -1,
        currentRoundTripTime: '35',
        availableOutgoingBitrate: Infinity,
      },
    },
  ]) {
    expect((await fixture({ ...media, stats }).run()).measurements).toEqual({});
  }
});

it.each([
  ['signInRequired', 'auth'],
  ['denied', 'denied'],
  ['expired', 'auth'],
  ['unavailable', 'unconfirmed'],
  ['started', 'unconfirmed'],
])('does not open media on %s', async (state, reason) => {
  const test = fixture(media, { begin: { version: 1, state } });
  expect(await test.run()).toMatchObject({ outcome: 'unavailable', reason });
  expect(test.observeGenerated).not.toHaveBeenCalled();
});

it('enforces capacity cooldown without automatically retrying', async () => {
  vi.useFakeTimers();
  const test = fixture(media, {
    begin: { version: 1, state: 'overloaded', retryAfterSeconds: 60 },
  });
  expect(await test.run()).toMatchObject({ reason: 'capacity', retryAfterSeconds: 60 });
  vi.advanceTimersByTime(59000);
  expect(await test.run()).toMatchObject({ retryAfterSeconds: 1 });
  expect(test.ops().filter((op) => op === 'begin')).toHaveLength(1);
  vi.advanceTimersByTime(1000);
  await test.run();
  expect(test.ops().filter((op) => op === 'begin')).toHaveLength(2);
});

it('releases a late grant on its original binding only', async () => {
  vi.useFakeTimers();
  const grant = Promise.withResolvers();
  const old = fixture(media, { begin: grant.promise });
  const fresh = fixture();
  const run = createModernCheck(vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(fresh));
  const controller = new AbortController();
  const pending = run(controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(old.ops()).toEqual(['discover', 'begin']);
  expect((await run()).reason).toBe('busy');
  controller.abort();
  expect((await pending).reason).toBe('cancelled');
  expect((await run()).outcome).toBe('success');
  grant.resolve(started);
  await vi.advanceTimersByTimeAsync(0);
  expect(old.ops()).toEqual(['discover', 'begin', 'cancel', 'release', 'cancel', 'release']);
  expect(old.observeGenerated).not.toHaveBeenCalled();
  expect(fresh.ops()).toEqual(['discover', 'begin', 'release']);
});

it('bounds setup, observation and cleanup even if the adapter ignores abort', async () => {
  vi.useFakeTimers();
  const hung = new Promise(() => {});
  for (const test of [
    fixture(media, { begin: hung }),
    fixture(hung),
    fixture(media, { release: hung }),
  ]) {
    const pending = test.run();
    await vi.advanceTimersByTimeAsync(30000);
    expect((await pending).reason).toBe('timeout');
    expect(test.ops()).toEqual(expect.arrayContaining(['cancel', 'release']));
    expect(test.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  }
});

it('suppresses expiry, raw errors and uncertain teardown', async () => {
  const expired = fixture({ version: 1, state: 'expired' });
  expect((await expired.run()).reason).toBe('auth');
  const broken = fixture();
  broken.close.mockImplementation(() => {
    throw Error('private');
  });
  const failed = fixture();
  failed.observeGenerated.mockRejectedValue(Error('private'));
  for (const test of [
    broken,
    failed,
    fixture(media, { release: { ...released, extra: 'private' } }),
  ]) {
    expect(await test.run()).toEqual({ outcome: 'unavailable', reason: 'unconfirmed' });
    expect(test.ops()).toContain('release');
  }
});

it('renders the exercised fallback and measured units through /call-test without capture', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      json: async () => ({ status: 'ok', stale: false, checks: { calls: 'ok' } }),
    }),
  );
  const modern = await fixture({
    ...media,
    blocked: 'directUdp',
    selected: 'turnTls',
    stats: { before, after },
  }).run();
  render(<CallTest connections={{ modern }} />);
  await screen.findByText('Element Call · Operational');
  fireEvent.click(screen.getByText('Preview and copy results'));
  expect(screen.getByLabelText('Results preview').value).toContain(
    'Element Call · Passed · relay-tls · Round trip 35 ms · Jitter 4 ms · Loss 1 % · Estimated available bitrate 920 kbps',
  );
  expect(screen.getByRole('button', { name: 'Start microphone' })).toBeEnabled();
});

it('cannot publish late media or a late release after navigation', async () => {
  vi.useFakeTimers();
  for (const phase of ['media', 'release']) {
    const late = Promise.withResolvers();
    const test =
      phase === 'media' ? fixture(late.promise) : fixture(media, { release: late.promise });
    const navigation = new AbortController();
    const pending = test.run(navigation.signal);
    await vi.advanceTimersByTimeAsync(0);
    navigation.abort();
    expect(await pending).toEqual({ outcome: 'unavailable', reason: 'cancelled' });
    late.resolve(phase === 'media' ? media : released);
    await vi.advanceTimersByTimeAsync(0);
    expect(test.close).toHaveBeenCalledOnce();
    expect(test.ops()).toEqual(expect.arrayContaining(['cancel', 'release']));
    expect(vi.getTimerCount()).toBe(0);
  }
});
