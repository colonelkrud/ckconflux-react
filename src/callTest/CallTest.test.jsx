import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CallTest from '../pages/CallTest';
import { useLocalChecks } from './useDeviceCheck';

const track = () => ({ stop: vi.fn() });
function stream() {
  const tracks = [track()];
  return { getTracks: () => tracks };
}
const card = (name) => within(screen.getByRole('region', { name }));
const click = async (name, label) =>
  act(async () => {
    fireEvent.click(card(name).getByRole('button', { name: label }));
  });
let getUserMedia, oscillator, recorder, signal, audio, close;
beforeEach(() => {
  vi.useFakeTimers();
  audio = undefined;
  getUserMedia = vi.fn(async () => stream());
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  signal = 150;
  close = vi.fn(async () => {});
  vi.stubGlobal(
    'AudioContext',
    class {
      resume = async () => {};
      close = close;
      createOscillator() {
        oscillator = { start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), connect: (g) => g };
        return oscillator;
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      }
      createMediaStreamSource() {
        return { connect: vi.fn(), disconnect: vi.fn() };
      }
      createAnalyser() {
        return { fftSize: 64, getByteTimeDomainData: (data) => data.fill(signal), disconnect: vi.fn() };
      }
    },
  );
  vi.stubGlobal(
    'MediaRecorder',
    class {
      start() {
        recorder = this;
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['sound']) });
        this.onstop?.();
      }
    },
  );
  vi.stubGlobal(
    'Audio',
    class {
      play = vi.fn(async () => {
        audio = this;
      });
      pause = vi.fn();
      removeAttribute = vi.fn();
    },
  );
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:local');
      static revokeObjectURL = vi.fn();
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(['cancel', 'unmount', 'pagehide'])(
  'ignores double starts and releases late streams after %s',
  async (mode) => {
    let grant;
    getUserMedia.mockImplementation(() => new Promise((resolve) => (grant = resolve)));
    const { result, unmount } = renderHook(() => useLocalChecks());
    expect(getUserMedia).not.toHaveBeenCalled();
    act(() => {
      result.current.retry('camera');
      result.current.retry('camera');
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: false, video: true });
    if (mode === 'unmount') unmount();
    else if (mode === 'cancel') act(() => result.current.devices[2].stop());
    else act(() => window.dispatchEvent(new Event('pagehide')));
    const late = stream();
    await act(async () => grant(late));
    expect(late.getTracks()[0].stop).toHaveBeenCalledOnce();
  },
);

it('supports audio only with confirmed tone and bounded local playback', async () => {
  render(<CallTest />);
  expect(card('Speakers').queryByRole('combobox')).toBeNull();
  await click('Camera', 'Skip');
  await click('Speakers', 'Play test sound');
  act(() => oscillator.onended());
  expect(screen.queryByText('Passed')).toBeNull();
  await click('Speakers', 'Yes');
  await click('Microphone', 'Start microphone');
  expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
  await click('Microphone', /Record 5/);
  act(() => vi.advanceTimersByTime(4999));
  expect(recorder.state).toBe('recording');
  expect(audio).toBeUndefined();
  act(() => vi.advanceTimersByTime(1));
  expect(recorder.state).toBe('inactive');
  expect((await getUserMedia.mock.results[0].value).getTracks()[0].stop).toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(2);
  act(() => audio.onended());
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local');
  expect(screen.getAllByText('Passed')).toHaveLength(1);
  await click('Microphone', 'Yes');
  expect(screen.getAllByText('Passed')).toHaveLength(2);
  expect(screen.getByText('Skipped')).toBeVisible();
  audio = undefined;
});

it('detects silence without playing a clip', async () => {
  signal = 128;
  render(<CallTest />);
  await click('Microphone', 'Start microphone');
  await click('Microphone', /Record 5/);
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByText(/No sound detected/)).toBeVisible();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it('keeps a stoppable meter when recording is unavailable', async () => {
  vi.stubGlobal('MediaRecorder', undefined);
  render(<CallTest />);
  await click('Microphone', 'Start microphone');
  expect(screen.getByText(/Recording unavailable/)).toBeVisible();
  await click('Microphone', 'Stop');
  expect(close).toHaveBeenCalledOnce();
});

it.each([
  ['NotAllowedError', /Access blocked/],
  ['NotFoundError', /Device not found/],
  ['NotReadableError', /Device busy/],
  ['NotSupportedError', /feature is unavailable/],
])('explains %s independently', async (name, copy) => {
  getUserMedia.mockRejectedValueOnce({ name });
  render(<CallTest />);
  await click('Camera', 'Start camera');
  expect(screen.getByText(copy)).toBeVisible();
  await click('Microphone', 'Start microphone');
  expect(screen.getByText(/Microphone on/)).toBeVisible();
});

it('requires advancing frames and stops frozen video', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  render(<CallTest />);
  const video = screen.getByLabelText('Local camera preview');
  let frame;
  video.requestVideoFrameCallback = vi.fn((cb) => {
    frame = cb;
    return 1;
  });
  video.cancelVideoFrameCallback = vi.fn();
  await click('Camera', 'Start camera');
  expect(video.muted && video.playsInline).toBe(true);
  act(() => frame());
  expect(screen.queryByText('Passed')).toBeNull();
  act(() => frame());
  expect(screen.getByText('Passed')).toBeVisible();
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByText(/Video stopped/)).toBeVisible();
  expect(video.srcObject).toBeNull();
  expect(video.cancelVideoFrameCallback).toHaveBeenCalled();
});

it('stops recording on input change and requests only the selected microphone on restart', async () => {
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'second' }];
  render(<CallTest />);
  await click('Microphone', 'Start microphone');
  await click('Microphone', /Record 5/);
  await act(async () => {
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'second' } });
  });
  expect(recorder.state).toBe('inactive');
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  await click('Microphone', 'Start microphone');
  expect(getUserMedia).toHaveBeenLastCalledWith({
    audio: { deviceId: { exact: 'second' } },
    video: false,
  });
});

it('discards playback immediately on pagehide and ignores late playback events', async () => {
  render(<CallTest />);
  await click('Microphone', 'Start microphone');
  await click('Microphone', /Record 5/);
  act(() => vi.advanceTimersByTime(5000));
  expect(audio.play).toHaveBeenCalledOnce();
  act(() => window.dispatchEvent(new Event('pagehide')));
  expect(audio.pause).toHaveBeenCalledOnce();
  expect(audio.onended).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local');
  expect(screen.getByText('Start microphone')).toBeVisible();
});

it('can retry after denial without clearing another confirmed check', async () => {
  getUserMedia.mockRejectedValueOnce({ name: 'NotAllowedError' });
  render(<CallTest />);
  await click('Speakers', 'Play test sound');
  act(() => oscillator.onended());
  await click('Speakers', 'Yes');
  await click('Microphone', 'Start microphone');
  await click('Microphone', 'Retry');
  expect(screen.getByText(/Microphone on/)).toBeVisible();
  expect(card('Speakers').getByText('Passed')).toBeVisible();
});
