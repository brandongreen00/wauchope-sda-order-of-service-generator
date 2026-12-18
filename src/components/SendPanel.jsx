import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';
import SendSettingsPanel from './SendSettingsPanel.jsx';
import { loadSettings, sendProblem, subscribeSettings, withDefaults } from '../send/settings.js';
import { errorText, fetchSendConfig, newIdempotencyKey, sendFromApp, shareOrDownload } from '../send/client.js';

// The Send button beside Generate PDF (Cloudflare build only: App leaves it out of the Pages build).
// Its wrapper is display: contents, so the button sits in the Generate bar's row and the status line
// above it takes the bar's full width.
//
// The settings open from the small button beside Send, in a dialog of their own. That button and
// the dialog are temporary: when the ⋮ menu's branch is joined they go, and the menu shows the same
// SendSettingsPanel through sendMenuItem (src/send/menuItem.js). Either way this panel follows each save.
//
// buildPdf() resolves to { blob, fileName, date } (date YYYY-MM-DD or null) for the form as it is now.

const people = (n) => (n === 1 ? '1 person' : `${n} people`);

export default function SendPanel({ base = '/', buildPdf, storage, nav, fetchImpl }) {
  const [saved, setSaved] = useState(() => loadSettings(storage));
  const [config, setConfig] = useState(null);
  const configPromise = useRef(null);
  // idle | confirm | building | sending | sent | failed | ready (a built PDF waits for a tap on Share)
  const [phase, setPhase] = useState('idle');
  const [status, setStatus] = useState(null); // { kind: 'ok' | 'info' | 'error', text }
  const [settingsOpen, setSettingsOpen] = useState(false);
  const built = useRef(null);
  const sendKey = useRef(null);
  const alive = useRef(true);
  const settingsButton = useRef(null);

  useEffect(() => {
    alive.current = true;
    const p = fetchSendConfig({ base, fetchImpl });
    configPromise.current = p;
    p.then((c) => alive.current && setConfig(c));
    return () => {
      alive.current = false;
    };
  }, [base, fetchImpl]);

  const settings = withDefaults(saved, config);
  const mode = config && !config.enabled ? 'share' : settings.mode;

  // The settings are edited elsewhere (the dialog below, later the ⋮ menu): follow every save.
  useEffect(
    () =>
      subscribeSettings((next) => {
        setSaved(next);
        sendKey.current = null; // a different email from now on
      }),
    [],
  );

  const busy = phase === 'building' || phase === 'sending';
  const say = (kind, text) => alive.current && setStatus(kind ? { kind, text } : null);

  const share = async (prefix = '') => {
    const doc = built.current;
    const result = await shareOrDownload({ blob: doc.blob, fileName: doc.fileName, title: 'Order of Service', nav });
    if (!alive.current) return;
    if (result === 'needs-tap') {
      setPhase('ready');
      say(prefix ? 'error' : 'info', `${prefix}The PDF is ready: tap Share PDF.`);
      return;
    }
    setPhase(phase === 'sent' ? 'sent' : 'idle');
    if (result === 'shared') say(prefix ? 'info' : 'ok', `${prefix}Shared.`);
    else if (result === 'downloaded') say('info', `${prefix}Sharing isn’t available here, so the PDF was downloaded instead.`);
    else if (prefix) say('error', prefix.trim()); // cancelled or failed after a failed send: keep why
    else if (phase !== 'sent') say(null); // cancelled: nothing to say
  };

  const build = async () => {
    setPhase('building');
    say('info', 'Preparing the PDF…');
    built.current = await buildPdf();
  };

  const buildAndShare = async () => {
    try {
      await build();
    } catch {
      if (!alive.current) return;
      setPhase('idle');
      say('error', 'The PDF couldn’t be made.');
      return;
    }
    await share();
  };

  const start = async () => {
    if (busy) return;
    built.current = null;
    sendKey.current = null;
    say(null);
    // A press before the config has come waits for it, so the server's defaults count.
    const cfg = config ?? (await configPromise.current);
    const now = withDefaults(saved, cfg);
    if (!cfg?.enabled || now.mode === 'share') {
      await buildAndShare();
      return;
    }
    const why = sendProblem(now);
    if (why) {
      say('error', why);
      setSettingsOpen(true);
      return;
    }
    setPhase('confirm');
  };

  const send = async () => {
    try {
      if (!built.current) await build();
    } catch {
      if (!alive.current) return;
      setPhase('idle');
      say('error', 'The PDF couldn’t be made.');
      return;
    }
    sendKey.current ??= newIdempotencyKey();
    setPhase('sending');
    say('info', `Sending to ${people(settings.recipients.length)}…`);
    const result = await sendFromApp({
      base,
      blob: built.current.blob,
      to: settings.recipients,
      replyTo: settings.replyTo.trim(),
      name: settings.name.trim(),
      date: built.current.date,
      idempotencyKey: sendKey.current,
      fetchImpl,
    });
    if (!alive.current) return;
    if (result.ok) {
      setPhase('sent');
      say('ok', `Sent to ${people(result.sent)}.`);
      return;
    }
    if (mode === 'both') {
      say('error', `${errorText(result.error)} Sharing the PDF instead…`);
      await share(`${errorText(result.error)} `);
      return;
    }
    setPhase('failed');
    say('error', errorText(result.error));
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    settingsButton.current?.focus();
  };

  const n = settings.recipients.length;
  const label = phase === 'building' ? 'Preparing…' : phase === 'sending' ? 'Sending…' : mode === 'share' ? 'Share' : 'Send';
  return (
    <div className="send-panel">
      {phase === 'confirm' ? (
        <div className="send-panel__status send-panel__confirm" role="group" aria-label="Confirm sending">
          <p className="send-panel__question">
            Send to {people(n)}?
            <span className="send-panel__who">{settings.recipients.join(', ')}</span>
          </p>
          <div className="send-panel__actions">
            <button type="button" className="btn btn-sm" onClick={() => setPhase('idle')}>Cancel</button>
            {mode === 'both' ? (
              <button type="button" className="btn btn-sm" onClick={buildAndShare}>
                Share instead
              </button>
            ) : null}
            <button type="button" className="btn btn-sm btn-primary" onClick={send}>Send</button>
          </div>
        </div>
      ) : status || phase === 'ready' || phase === 'sent' || phase === 'failed' ? (
        <div className={`send-panel__status send-panel__status--${status?.kind ?? 'info'}`}>
          <p role={status?.kind === 'error' ? 'alert' : 'status'} className="send-panel__text">
            {status?.kind === 'ok' ? <Icon name="checkCircle" /> : status?.kind === 'error' ? <Icon name="alert" /> : null}
            <span>{status?.text}</span>
          </p>
          <div className="send-panel__actions">
            {phase === 'ready' ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => share()}>
                <Icon name="share" />
                Share PDF
              </button>
            ) : null}
            {phase === 'sent' && mode === 'both' ? (
              <button type="button" className="btn btn-sm" onClick={() => share()}>
                <Icon name="share" />
                Share instead
              </button>
            ) : null}
            {phase === 'failed' ? (
              <button type="button" className="btn btn-sm" onClick={send}>Try again</button>
            ) : null}
            {!busy ? (
              <button type="button" className="btn-icon send-panel__dismiss" aria-label="Dismiss" onClick={() => { setPhase('idle'); say(null); }}>
                <Icon name="close" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <button type="button" className="btn btn-send" onClick={start} disabled={busy || phase === 'confirm'}>
        {busy ? <Icon name="spinner" className="spin" /> : <Icon name={mode === 'share' ? 'share' : 'send'} />}
        <span>{label}</span>
      </button>
      <button
        type="button"
        ref={settingsButton}
        className="btn btn-send-settings"
        aria-label="Sending settings"
        title="Sending settings"
        aria-haspopup="dialog"
        onClick={() => setSettingsOpen(true)}
      >
        <Icon name="sliders" />
      </button>
      {settingsOpen && typeof document !== 'undefined'
        ? createPortal(
            <SettingsDialog onClose={closeSettings}>
              <SendSettingsPanel base={base} fetchImpl={fetchImpl} storage={storage} initialConfig={config} />
            </SettingsDialog>,
            document.body,
          )
        : null}
    </div>
  );
}

/** A plain modal sheet (temporary home for SendSettings until the ⋮ menu takes it). */
function SettingsDialog({ onClose, children }) {
  const box = useRef(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="send-dialog" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="send-dialog__box" role="dialog" aria-modal="true" aria-labelledby="send-dialog-title" tabIndex={-1} ref={box}>
        <div className="send-dialog__head">
          <h2 id="send-dialog-title">Sending settings</h2>
          <button type="button" className="btn-icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {children}
        <div className="send-dialog__foot">
          <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
