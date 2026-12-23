import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { resultFor, supportReport } from '../results';
import { runLegacyRelay } from './relay';
import { useLegacyRelay } from './useLegacyRelay';
import LegacyAction from './LegacyAction';

// Apps #1277 at 5884e3b04c622f4ab8f9c7becdf483c7c9be7dbf
// docs/reference/call-test/v1/evidence.json (all legacy rows)
const evidence = [
  [true, true, 'relayUdp', true, true, 'relayConnectivity'],
  [true, true, 'relayTcp', true, true, 'relayConnectivity'],
  [true, true, 'relayTls', true, true, 'relayConnectivity'],
  [true, true, 'relayUnknown', true, true, 'relayConnectivity'],
  [true, true, 'direct', true, true, 'inconclusive'],
  [true, true, 'unknown', true, true, 'inconclusive'],
  [false, false, 'unknown', false, false, 'inconclusive'],
  [true, false, 'unknown', false, false, 'inconclusive'],
  [true, true, 'unknown', false, false, 'inconclusive'],
  [true, true, 'relayUdp', false, true, 'inconclusive'],
  [true, true, 'relayUdp', true, false, 'inconclusive'],
  [true, true, 'relayUdp', false, false, 'inconclusive'],
];
const discovered = { version: 1, state: 'discovered', modern: 'disabled', legacy: 'available' };
const started = { version: 1, state: 'started', expiresInSeconds: 30 };
const released = { version: 1, state: 'released' };
const verified = {
  issued: true,
  allocated: true,
  selected: 'relayUdp',
  sent: true,
  received: true,
};

function fixture(overrides = {}) {
  const replies = {
    discover: discovered,
    begin: started,
    cancel: { version: 1, state: 'cancelled' },
    release: released,
    ...overrides,
  };
  return {
    exchange: vi.fn(async ({ op }) => replies[op]),
    probe: vi.fn(async () => verified),
    close: vi.fn(),
  };
}
const operations = (attempt) => attempt.exchange.mock.calls.map(([request]) => request.op);
const run = (attempt, controller = new AbortController()) =>
  runLegacyRelay(() => attempt, controller.signal);
afterEach(() => vi.useRealTimers());

it.each(evidence)(
  'issued %s allocated %s path %s sent %s received %s gives %s',
  async (issued, allocated, selected, sent, received, expected) => {
    const attempt = fixture();
    attempt.probe.mockResolvedValue({ issued, allocated, selected, sent, received });
    const result = await run(attempt);
    const pass = expected === 'relayConnectivity';
    expect(resultFor('legacy', result).outcome === 'success').toBe(pass);
    if (pass) {
      expect(result.stage).toBe(expected);
      expect(result.confirmedRoute).toBe(
        {
          relayUdp: 'relay-udp',
          relayTcp: 'relay-tcp',
          relayTls: 'relay-tls',
          relayUnknown: 'relay',
        }[selected],
      );
    } else {
      expect(result.stage).toBe(
        !issued
          ? 'issuance'
          : !allocated
            ? 'allocation'
            : !selected.startsWith('relay')
              ? 'selection'
              : sent !== received
                ? 'one-way'
                : 'stalled',
      );
    }
    expect(attempt.probe).toHaveBeenCalledWith(
      expect.objectContaining({ iceTransportPolicy: 'relay', traffic: 'generated-data' }),
    );
    expect(attempt.close).toHaveBeenCalledTimes(1);
    expect(operations(attempt)).toEqual(
      pass ? ['discover', 'begin', 'release'] : ['discover', 'begin', 'cancel', 'release'],
    );
    for (const [request] of attempt.exchange.mock.calls) {
      expect(request).toEqual(
        request.op === 'discover'
          ? { version: 1, op: 'discover' }
          : { version: 1, op: request.op, capability: 'legacy' },
      );
    }
  },
);

it.each(['disabled', 'unsupported', 'unavailable'])(
  'respects independent %s discovery',
  async (legacy) => {
    const attempt = fixture({ discover: { ...discovered, modern: 'available', legacy } });
    expect((await run(attempt)).stage).toBe(legacy);
    expect(operations(attempt)).toEqual(['discover']);
  },
);

it.each(['denied', 'signInRequired', 'expired', 'unsupported', 'disabled', 'unavailable'])(
  'stops on %s',
  async (state) => {
    const attempt = fixture({ begin: { version: 1, state } });
    expect((await run(attempt)).stage).toBe(state);
    expect(attempt.probe).not.toHaveBeenCalled();
  },
);

it.each([
  { discover: { ...discovered, modern: null } },
  { discover: { ...discovered, extra: true } },
  { begin: { ...started, version: 2 } },
  { begin: { ...started, expiresInSeconds: 3600 } },
  { begin: { ...started, extra: true } },
  { begin: { version: 1, state: 'overloaded', retryAfterSeconds: 3601 } },
  { begin: null },
])('rejects malformed exchange %#', async (replies) => {
  const attempt = fixture(replies);
  expect((await run(attempt)).stage).toBe('unavailable');
  expect(attempt.probe).not.toHaveBeenCalled();
});

it.each([{ ...verified, sent: 1 }, { ...verified, extra: 'private' }, null])(
  'rejects malformed proof %#',
  async (observation) => {
    const attempt = fixture();
    attempt.probe.mockResolvedValue(observation);
    expect((await run(attempt)).outcome).toBe('unavailable');
  },
);

it.each([{ ...released, extra: true }, { version: 1, state: 'expired' }, null])(
  'requires verified release %#',
  async (release) => {
    expect((await run(fixture({ release }))).outcome).toBe('unavailable');
  },
);

it('keeps a private error out of the shared report and modern success independent', async () => {
  const attempt = fixture();
  attempt.probe.mockRejectedValue(new Error('private'));
  const legacy = await run(attempt);
  expect(operations(attempt)).toContain('release');
  expect(attempt.close).toHaveBeenCalledOnce();
  const report = supportReport(
    {},
    { legacy, modern: { outcome: 'success' } },
    { phase: 'loading' },
  );
  expect(report).toContain('Element Call · Passed');
  expect(report).toContain('Older client relay · Unavailable');
  expect(report).not.toContain('private');
});

it.each(['discover', 'begin', 'probe', 'release'])(
  'bounds a hung %s and clears timers',
  async (op) => {
    vi.useFakeTimers();
    const hung = new Promise(() => {});
    const attempt = fixture({ [op]: hung });
    if (op === 'probe') attempt.probe.mockReturnValue(hung);
    const result = run(attempt);
    await vi.advanceTimersByTimeAsync(30000);
    expect((await result).reason).toBe('timeout');
    expect(attempt.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);

function Disclosure({ factory }) {
  const relay = useLegacyRelay(factory);
  return (
    <details>
      <summary>Using an older client?</summary>
      <h3 id="legacy" tabIndex={-1}>
        Older client relay
      </h3>
      <LegacyAction relay={relay} />
    </details>
  );
}
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const open = () => fireEvent.click(screen.getByText('Using an older client?'));

it('has no live default', async () => {
  render(<Disclosure />);
  open();
  expect(screen.queryByRole('button')).toBeNull();
  expect((await runLegacyRelay()).stage).toBe('disabled');
});

it('requires a click, stops, retries and releases a late admission on its original binding', async () => {
  const late = Promise.withResolvers();
  const first = fixture({ begin: late.promise });
  const second = fixture();
  const factory = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
  const view = render(<Disclosure factory={factory} />);
  open();
  view.rerender(<Disclosure factory={factory} />);
  expect(factory).not.toHaveBeenCalled();
  await act(async () => click('Check older client relay'));
  expect(document.activeElement.id).toBe('legacy');
  await act(async () => click('Stop relay check'));
  expect(first.exchange.mock.calls[1][1].aborted).toBe(true);
  await act(async () => click('Retry relay check'));
  expect(screen.getByRole('status')).toHaveTextContent('Only generated data');
  await act(async () => late.resolve(started));
  expect(first.probe).not.toHaveBeenCalled();
  expect(operations(first)).toEqual(['discover', 'begin', 'cancel', 'release', 'release']);
  expect(operations(second)).toEqual(['discover', 'begin', 'release']);
});

it('aborts on route exit and ignores late probe evidence', async () => {
  const late = Promise.withResolvers();
  const attempt = fixture();
  attempt.probe.mockReturnValue(late.promise);
  const view = render(<Disclosure factory={() => attempt} />);
  open();
  await act(async () => click('Check older client relay'));
  view.unmount();
  await act(async () => late.resolve(verified));
  expect(attempt.probe.mock.calls[0][0].signal.aborted).toBe(true);
  expect(attempt.close).toHaveBeenCalledOnce();
  expect(operations(attempt)).toEqual(['discover', 'begin', 'cancel', 'release']);
});

it('enforces capacity without auto-retry', async () => {
  vi.useFakeTimers();
  const factory = vi.fn(() =>
    fixture({ begin: { version: 1, state: 'overloaded', retryAfterSeconds: 60 } }),
  );
  render(<Disclosure factory={factory} />);
  open();
  await act(async () => click('Check older client relay'));
  const retry = screen.getByRole('button', { name: 'Retry relay check' });
  expect(retry).toBeDisabled();
  await act(async () => vi.advanceTimersByTimeAsync(60000));
  expect(retry).toBeEnabled();
  expect(factory).toHaveBeenCalledOnce();
});
