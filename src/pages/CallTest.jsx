import CallResults from '../callTest/CallResults';
import { outcomes } from '../callTest/results';
import { Mic, Video, Volume2 } from 'lucide-react';
import { useLocalChecks } from '../callTest/useDeviceCheck';

const labels = {
  speakers: [
    Volume2,
    'Speakers',
    'Play test sound',
    'Adjust your volume first. Listen for a short tone.',
  ],
  microphone: [
    Mic,
    'Microphone',
    'Start microphone',
    'Watch the level as you speak. Record five seconds to hear your voice played back once.',
  ],
  camera: [
    Video,
    'Camera',
    'Start camera',
    'Optional for audio calls. Check your framing, then stop the preview.',
  ],
};
const guidance = {
  request: 'Allow access in your browser to continue.',
  tone: 'Playing a short tone…',
  listening: 'Microphone on. Speak while you record.',
  recording: 'Recording for five seconds…',
  playing: 'Microphone off. Playing your recording…',
  recorder: 'Recording unavailable. Check the level here or try a different browser for playback.',
  starting: 'Waiting for live video…',
  live: 'Live video detected. Preview is on.',
  frozen: 'Video stopped updating. Check your camera and close other video apps.',
  denied: 'Access blocked. Allow this device in browser and system permissions, then retry.',
  missing: 'Device not found. Connect it or choose another device.',
  busy: 'Device busy. Close other apps using it and retry.',
  unsupported: 'This feature is unavailable. Try a recent browser over HTTPS.',
  interrupted: 'Device interrupted. Check the connection and retry.',
  silent: 'No sound detected. Unmute the microphone or increase input volume and retry.',
  playback: 'Playback failed. Allow audio in your browser and retry.',
  inaudible: 'Check your volume and selected devices, then retry.',
};
const action =
  'min-h-11 rounded-xl px-4 py-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300';
const primary = action + ' bg-cyan-400 text-slate-950 hover:bg-cyan-300';
const secondary = action + ' border border-white/20 text-white hover:bg-white/10';

function DeviceCard({ device }) {
  const {
    key,
    element,
    result: { outcome, reason },
  } = device;
  const [Icon, title, start, description] = labels[key];
  const speaker = key === 'speakers';
  const confirm = reason === 'confirm';
  const active =
    (outcome === 'pending' && !confirm) || reason === 'live' || reason === 'recorder-active';
  return (
    <section
      aria-labelledby={key}
      className="flex min-w-0 flex-col gap-4 rounded-2xl border border-white/10 bg-white/5 p-5"
    >
      <h3
        tabIndex={-1}
        id={key}
        className="flex items-center gap-3 scroll-mt-28 focus-visible:outline-cyan-300 text-xl font-semibold text-white"
      >
        <Icon aria-hidden="true" className="text-cyan-200" />
        {title}
      </h3>
      <p>{description}</p>
      {device.devices.length > 0 && (
        <label className="text-sm">
          {title} device
          <select
            className="mt-2 min-h-11 w-full rounded-xl border border-white/20 bg-slate-900 px-2 text-white focus-visible:ring-2 focus-visible:ring-cyan-300"
            value={device.selected}
            onChange={(event) => device.select(event.target.value)}
          >
            <option value="">System default</option>
            {device.devices.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || title + ' ' + (i + 1)}
              </option>
            ))}
          </select>
        </label>
      )}
      {speaker && (
        <p className="text-sm">To change the default output, open your system sound settings.</p>
      )}
      {key === 'microphone' && (
        <label hidden={!active || reason === 'request'}>
          Input level
          <meter className="block h-6 w-full accent-cyan-300" ref={element} max="100" />
        </label>
      )}
      {key === 'camera' && (
        <video
          hidden={!active || reason === 'request'}
          ref={element}
          aria-label="Local camera preview"
          muted
          playsInline
          className="aspect-video w-full rounded-xl bg-slate-950"
        />
      )}
      <p role="status" className="mt-auto">
        <span className="block font-semibold text-cyan-200">{outcomes[outcome]}</span>
        {confirm
          ? speaker
            ? 'Did you hear the tone?'
            : 'Did you hear your voice clearly?'
          : guidance[reason === 'recorder-active' ? 'recorder' : reason]}
      </p>
      <div className="flex flex-wrap gap-2">
        {confirm && (
          <>
            <button className={primary} onClick={() => device.confirm(true)}>
              Yes
            </button>
            <button className={secondary} onClick={() => device.confirm(false)}>
              No
            </button>
          </>
        )}
        {reason === 'listening' && (
          <button className={primary} onClick={device.record}>
            Record 5 seconds &amp; play back
          </button>
        )}
        {active ? (
          <button className={secondary} onClick={device.stop}>
            Stop
          </button>
        ) : (
          <button className={confirm ? secondary : primary} onClick={device.start}>
            {outcome === 'untested' ? start : 'Retry'}
          </button>
        )}
        {outcome !== 'skipped' && (
          <button className={secondary} onClick={device.skip}>
            Skip
          </button>
        )}
      </div>
    </section>
  );
}

function DeviceChecks({ devices }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {devices.map((device) => (
        <DeviceCard key={device.key} device={device} />
      ))}
    </div>
  );
}

export default function CallTest({ connections = {}, retryConnection }) {
  const { devices, checks, retry } = useLocalChecks();
  return (
    <section className="bg-[radial-gradient(circle_at_top,rgba(168,85,247,0.2),transparent_45%),radial-gradient(circle_at_25%_25%,rgba(34,211,238,0.16),transparent_30%)]">
      <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-14 leading-7 text-slate-300 sm:px-6 lg:px-8">
        <div className="max-w-3xl space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200">
            Element Call
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl">
            Test my call
          </h1>
          <p>
            Check your devices here without signing in or joining a call. Your microphone and camera
            start only when you choose. Audio and video stay on this device and are never saved or
            uploaded.
          </p>
          <p>Element Web, Desktop and mobile may each need separate permissions.</p>
        </div>
        <CallResults
          checks={checks}
          retry={retry}
          connections={connections}
          retryConnection={retryConnection}
        >
          <section aria-labelledby="devices" className="space-y-4">
            <h2 id="devices" className="text-2xl font-semibold text-white">
              Devices
            </h2>
            <DeviceChecks devices={devices} />
          </section>
        </CallResults>
      </div>
    </section>
  );
}
