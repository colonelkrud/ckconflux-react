import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseStatus } from '../status/status';
import { Router } from '../router/Router';
import Help from '../pages/Help';
import CallTest from '../pages/CallTest';
import { restricted, relayed } from './connectionFixtures';
import { resultFor, serviceContext, supportReport } from './results';
import CallResults from './CallResults';

const healthy = { status: 'ok', stale: false, checks: { calls: 'ok', turn: 'ok' } };
const snapshot = (payload) => ({ phase: 'ready', ...parseStatus(payload) });
const success = { outcome: 'success' };
const audio = { speakers: success, microphone: success, camera: { outcome: 'skipped' } };
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => healthy })));
afterEach(() => vi.unstubAllGlobals());

it('links the Help calling guide to the test', () => {
  render(<Help />, { wrapper: Router });
  expect(screen.getByRole('link', { name: 'Test my call' })).toHaveAttribute('href', '/call-test');
});

it.each([
  [{ calls: 'ok', turn: 'down' }, 'operational', 'unavailable'],
  [{ calls: 'down', turn: 'ok' }, 'unavailable', 'operational'],
  [{ calls: 'bad' }, 'unknown', 'unknown'],
  [{ livekit: 'degraded', turnify: 'ok' }, 'degraded', 'operational'],
  [{ calls: 'ok', livekit: 'down' }, 'unknown', 'unknown'],
])('keeps health independent for %j', (checks, modern, legacy) => {
  expect(serviceContext(snapshot({ ...healthy, checks }))).toMatchObject({ modern, legacy });
});

it.each([
  { stale: true },
  { stale: 'false' },
  { stale: undefined },
  { generatedAt: 'invalid' },
  { snapshot_age_seconds: -5 },
  { checks: [] },
  { status: 'garbage' },
])('does not certify malformed or stale snapshots %j', (patch) => {
  expect(serviceContext(snapshot({ ...healthy, ...patch }))).toMatchObject({
    modern: 'unknown',
    legacy: 'unknown',
  });
});

it('does not infer personal success and drops confidence after a failed refresh', async () => {
  render(<CallTest />);
  await screen.findByText('Element Call · Operational');
  expect(
    within(screen.getByRole('region', { name: 'Connection' })).getAllByText('Not tested'),
  ).toHaveLength(2);
  fetch.mockRejectedValueOnce(new Error('private'));
  click('Refresh status');
  await screen.findByText('Element Call · Unknown');
  expect(screen.getByText('Start microphone')).toBeEnabled();
});

it('shows audio success during a legacy outage and targets only the failed device', async () => {
  fetch.mockResolvedValue({
    status: 503,
    json: async () => ({ ...healthy, status: 'degraded', checks: { calls: 'ok', turn: 'down' } }),
  });
  const retry = vi.fn();
  const { rerender } = render(<CallResults checks={audio} connections={{}} retry={retry} />);
  await screen.findByText('Older client relay · Unavailable');
  expect(screen.getByText('Audio checks passed')).toBeVisible();
  rerender(
    <CallResults
      checks={{ ...audio, microphone: { outcome: 'attention', reason: 'denied' } }}
      connections={{}}
      retry={retry}
    >
      <h3 tabIndex={-1} id="microphone">
        Microphone
      </h3>
    </CallResults>,
  );
  click('Retry microphone');
  expect(screen.getByText('Microphone')).toHaveFocus();
  expect(retry.mock.calls).toEqual([['microphone']]);
});

it('isolates network retries, hides measurements, and recognizes a working fallback', async () => {
  const retry = vi.fn();
  const { rerender } = render(<CallTest connections={restricted} retryConnection={retry} />);
  await screen.findByText('Element Call · Operational');
  expect(screen.getByText(/different network/)).toBeVisible();
  fireEvent.click(screen.getByText('Using an older client?'));
  expect(retry).not.toHaveBeenCalled();
  click('Retry Element Call');
  expect(retry.mock.calls).toEqual([['modern']]);
  expect(document.activeElement.id).toBe('modern');
  rerender(<CallTest connections={relayed} retryConnection={retry} />);
  expect(screen.getByText('Your connection works through a relay')).toBeVisible();
  expect(screen.getByText('Round trip 36 ms')).not.toBeVisible();
  click('Retry Older client relay');
  expect(retry.mock.calls.at(-1)).toEqual(['legacy']);
});

it('rejects unverified legacy routes and drops non-allowlisted data', () => {
  expect(resultFor('legacy', { ...success, confirmedRoute: 'direct-tcp' }).outcome).toBe(
    'attention',
  );
  const secret = 'candidate:192.0.2.1 !room token=secret Device XYZ';
  const raw = {
    outcome: secret,
    reason: secret,
    confirmedRoute: secret,
    error: secret,
    media: secret,
    measurements: { lossPercent: 110, jitterMs: -1, rttMs: Infinity, bitrateKbps: secret },
  };
  const text = supportReport(
    { ...audio, camera: raw },
    { modern: { ...raw, ...success }, legacy: raw },
    snapshot({ ...healthy, messages: [secret] }),
  );
  expect(text).not.toMatch(/candidate|secret|XYZ|Infinity|110|jitter/i);
  expect(text).toContain('Camera · Not tested');
});

it('copies only the preview on request and selects it on denial', async () => {
  const writeText = vi
    .fn()
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  try {
    render(<CallTest connections={relayed} />);
    await screen.findByText('Element Call · Operational');
    fireEvent.click(screen.getByText('Preview and copy results'));
    const field = screen.getByLabelText('Results preview');
    expect(field.value).toContain(
      'relay-tls · Round trip 36 ms · Jitter 4 ms · Loss 2 % · Estimated available bitrate 920 kbps',
    );
    expect(writeText).not.toHaveBeenCalled();
    click('Copy results');
    await screen.findByText(/Copy unavailable/);
    expect(field).toHaveFocus();
    expect(field.selectionEnd).toBe(field.value.length);
    click('Copy results');
    await screen.findByText('Results copied.');
    expect(writeText).toHaveBeenCalledWith(field.value);
  } finally {
    delete navigator.clipboard;
  }
});
