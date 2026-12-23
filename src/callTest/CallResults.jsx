import { useRef, useState } from 'react';
import { useLocalStatus } from '../status/useLocalStatus';
import { serviceImpact, stateLabel } from '../status/status';
import { devices, networks, outcomes, resultFor, serviceContext, supportReport } from './results';

const panel = 'min-w-0 space-y-3 rounded-2xl border border-white/10 bg-white/5 p-5';
const focus =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300';
const action =
  focus +
  ' inline-flex min-h-11 items-center rounded-xl border border-white/20 px-4 py-2 font-semibold text-white hover:bg-white/10';
const heading = 'text-xl font-semibold text-white';
const needsHelp = (result) => ['attention', 'unavailable'].includes(result.outcome);

function recovery(reason) {
  switch (reason) {
    case 'auth':
      return 'Sign in again before retrying.';
    case 'capacity':
      return 'The test service is busy. Try again later.';
    case 'unsupported':
      return 'Try a recent browser.';
    default:
      return 'Try a different network, then retry.';
  }
}

function nextStep(checks, modern, service) {
  const keys = Object.keys(devices);
  const pending = keys.find(
    (key) =>
      checks[key].outcome === 'pending' || ['live', 'recorder-active'].includes(checks[key].reason),
  );
  if (pending) return { title: devices[pending] + ' check active', key: pending };
  const issue = keys.find((key) => needsHelp(checks[key]));
  if (issue) return { title: devices[issue] + ' needs attention', key: issue, retry: true };
  if (needsHelp(modern)) return { title: 'Connection needs attention', key: 'modern' };
  if (['unavailable', 'degraded'].includes(service.modern))
    return { title: 'Element Call service may be affected', key: 'services' };
  if (modern.outcome === 'pending') return { title: 'Checking your connection', key: 'modern' };
  if (modern.outcome === 'success')
    return {
      title: modern.route?.startsWith('relay')
        ? 'Your connection works through a relay'
        : 'Connection check passed',
    };
  if (checks.microphone.outcome === 'success' && checks.speakers.outcome === 'success')
    return {
      title: checks.camera.outcome === 'success' ? 'Device checks passed' : 'Audio checks passed',
    };
  const next = keys.find((key) => checks[key].outcome === 'untested');
  return next ? { title: 'Check your devices', key: next } : { title: 'Some checks were skipped' };
}

function Report({ text }) {
  const [created] = useState(() => new Date().toISOString());
  const preview = 'Summary created ' + created + '\n' + text;
  const [message, setMessage] = useState('');
  const field = useRef(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(preview);
      setMessage('Results copied.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage('Copy unavailable. Copy the selected text manually.');
    }
  }
  return (
    <>
      <textarea
        readOnly
        ref={field}
        aria-label="Results preview"
        rows={8}
        value={preview}
        className={focus + ' block w-full rounded-xl bg-slate-950 p-3 text-sm text-white'}
      />
      <button className={action} onClick={copy}>
        Copy results
      </button>
      <p role="status">{message}</p>
    </>
  );
}

function Connection({ id, result, retry }) {
  return (
    <div className="space-y-2">
      <h3 tabIndex={-1} className={focus + ' scroll-mt-28 font-semibold text-white'} id={id}>
        {networks[id]}
      </h3>
      <p role="status">
        {id === 'legacy' && result.outcome === 'success'
          ? 'Relay connectivity confirmed'
          : outcomes[result.outcome]}
      </p>
      {needsHelp(result) && (
        <>
          <p>{recovery(result.reason)}</p>
          {retry && (
            <button
              className={action}
              aria-label={'Retry ' + networks[id]}
              onClick={() => {
                document.getElementById(id)?.focus();
                retry(id);
              }}
            >
              Retry
            </button>
          )}
        </>
      )}
      {result.details.length > 0 && (
        <details>
          <summary className={focus + ' cursor-pointer text-cyan-200'}>Technical details</summary>
          <ul>
            {result.details.map((detail) => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function CallResults({ checks, retry, connections, retryConnection, children }) {
  const status = useLocalStatus({ refreshIntervalMs: 60000 });
  const service = serviceContext(status);
  const modern = resultFor('modern', connections.modern);
  const legacy = resultFor('legacy', connections.legacy);
  const step = nextStep(checks, modern, service);
  const report = supportReport(checks, connections, status);
  const component = status.components.find((item) => item.id === 'calls');
  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-300/25 bg-cyan-400/10 p-5">
        <p role="status" className={heading}>
          {step.title}
        </p>
        {step.key ? (
          <button
            className={action}
            onClick={() => {
              document.getElementById(step.key)?.focus();
              if (step.retry) retry(step.key);
            }}
          >
            {step.retry ? 'Retry ' : 'Go to '}
            {devices[step.key]?.toLowerCase() ??
              (step.key === 'modern' ? 'connection' : 'service status')}
          </button>
        ) : (
          <a className={action} href="https://element.ckconflux.com">
            Open Element
          </a>
        )}
      </div>
      {children}
      <div className="grid gap-4 md:grid-cols-2">
        <section className={panel} aria-labelledby="connection-title">
          <h2 id="connection-title" className={heading}>
            Connection
          </h2>
          <Connection id="modern" result={modern} retry={retryConnection} />
          {modern.outcome === 'untested' && (
            <p>Device checks alone can’t confirm a call from this browser.</p>
          )}
          <details>
            <summary className={focus + ' cursor-pointer font-semibold text-cyan-200'}>
              Using an older client?
            </summary>
            <p>A relay passes traffic between callers when they can’t connect directly.</p>
            <Connection id="legacy" result={legacy} retry={retryConnection} />
          </details>
        </section>
        <section className={panel} aria-labelledby="services">
          <h2 id="services" tabIndex={-1} className={heading + ' scroll-mt-28 ' + focus}>
            Service status
          </h2>
          <div role="status">
            {service.note && <p>{service.note}</p>}
            {Object.entries(networks).map(([key, title]) => (
              <p key={key}>
                {title} · {stateLabel(service[key])}
              </p>
            ))}
          </div>
          <p>Service health doesn’t test your connection.</p>
          {component &&
            ['degraded', 'unavailable'].includes(component.state) &&
            ![service.modern, service.legacy].includes('unknown') && (
              <details>
                <summary className={focus + ' cursor-pointer text-cyan-200'}>
                  Service details
                </summary>
                <p>{serviceImpact(component, status)}</p>
              </details>
            )}
          <button
            className={action}
            onClick={status.refresh}
            disabled={status.isRefreshing || status.phase === 'loading'}
          >
            Refresh status
          </button>
        </section>
      </div>
      <details className={panel}>
        <summary className={focus + ' cursor-pointer font-semibold text-cyan-200'}>
          Preview and copy results
        </summary>
        <p>Review this summary before sharing it with support. Nothing is sent automatically.</p>
        <Report key={report} text={report} />
      </details>
    </div>
  );
}
