import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { loadSettings, sendProblem, subscribeSettings, withDefaults } from '../send/settings.js';
import { copyAddress } from '../send/address.js';
import { errorText, fetchSendConfig, newIdempotencyKey, sendFromApp, shareOrDownload } from '../send/client.js';

// The Send button beside Generate PDF (Cloudflare build only: App leaves it out of the Pages build).
// Its wrapper is display: contents, so the button sits in the Generate bar's row and the status line
// above it takes the bar's full width.
//
// The settings are the ⋮ menu's Sending item (sendMenuItem, src/send/menuItem.js), saved on the device;
// this panel follows each save (subscribeSettings). onOpenSettings, when given, opens that item: a
// Send with nobody to send to (or no valid reply address) asks for it.
//
// buildPdf() resolves to { blob, fileName, date, songs } (date YYYY-MM-DD or null; songs the form's
// songs as { slot, number, title }, taken when the PDF was built) for the form as it is now.
//
// saveHistory({ date, songs }) -> Promise<boolean>, when given, records the week in the hymn history
// after a send, a share, or the Send/Share button's download fallback (never after a cancelled share,
// a share waiting for a tap, or a failed send). It runs after the success message is shown and is not
// waited for; if it returns false the message gains a second sentence, whatever message is showing by
// then (it stays until the next Send or Share press, or Dismiss). A failed save is not remembered as
// done, so sharing the same PDF afterwards tries it again. Without saveHistory nothing is saved.

const people = (n) => (n === 1 ? '1 person' : `${n} people`);
const HISTORY_FAILED = ' The hymn history wasn’t updated.';

export default function SendPanel({ base = '/', buildPdf, storage, nav, fetchImpl, onOpenSettings, saveHistory }) {
  const [saved, setSaved] = useState(() => loadSettings(storage));
  const [config, setConfig] = useState(null);
  const configPromise = useRef(null);
  // idle | confirm | building | sending | sent | failed | ready (a built PDF waits for a tap on Share)
  const [phase, setPhase] = useState('idle');
  const [status, setStatus] = useState(null); // { kind: 'ok' | 'info' | 'error', text }
  const built = useRef(null);
  const sendKey = useRef(null);
  const alive = useRef(true);
  const savedDoc = useRef(null); // the built PDF whose songs are saved (or being saved)
  const run = useRef(0); // counts presses of Send/Share, so a save from an earlier press is ignored
  const shown = useRef(false); // whether a message is showing (a dismissed one is not brought back)
  const [historyFailed, setHistoryFailed] = useState(false); // the save failed: say so under any message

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

  // The settings are edited in the ⋮ menu: follow every save.
  useEffect(
    () =>
      subscribeSettings((next) => {
        setSaved(next);
        sendKey.current = null; // a different email from now on
      }),
    [],
  );

  const busy = phase === 'building' || phase === 'sending';
  const say = (kind, text) => {
    shown.current = Boolean(kind);
    if (alive.current) setStatus(kind ? { kind, text } : null);
  };

  // Shows a success message, then saves doc's songs without waiting for it. A failed save adds a
  // sentence under whatever message is showing then (not one that was dismissed). The same PDF is
  // saved once, unless that save failed.
  const sayAndSave = (kind, text, doc) => {
    say(kind, text);
    if (!saveHistory || !doc?.date || !doc.songs?.length || savedDoc.current === doc) return;
    savedDoc.current = doc;
    setHistoryFailed(false);
    const thisRun = run.current;
    let attempt;
    try {
      attempt = Promise.resolve(saveHistory({ date: doc.date, songs: doc.songs }));
    } catch {
      attempt = Promise.resolve(false);
    }
    attempt
      .then((ok) => ok === true, () => false)
      .then((ok) => {
        if (ok) return;
        if (savedDoc.current === doc) savedDoc.current = null; // a later share may try again
        if (alive.current && run.current === thisRun && shown.current) setHistoryFailed(true);
      });
  };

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
    if (result === 'shared') sayAndSave(prefix ? 'info' : 'ok', `${prefix}Shared.`, doc);
    else if (result === 'downloaded') sayAndSave('info', `${prefix}Sharing isn’t available here, so the PDF was downloaded instead.`, doc);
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
    run.current += 1;
    setHistoryFailed(false);
    built.current = null;
    savedDoc.current = null;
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
      onOpenSettings?.();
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
    const doc = built.current;
    sendKey.current ??= newIdempotencyKey();
    setPhase('sending');
    say('info', `Sending to ${people(settings.recipients.length)}…`);
    const result = await sendFromApp({
      base,
      blob: doc.blob,
      to: settings.recipients,
      replyTo: settings.replyTo.trim(),
      name: settings.name.trim(),
      date: doc.date,
      idempotencyKey: sendKey.current,
      fetchImpl,
    });
    if (!alive.current) return;
    if (result.ok) {
      setPhase('sent');
      sayAndSave('ok', `Sent to ${people(result.sent)}.`, doc);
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

  const n = settings.recipients.length;
  // The Worker adds the sender as a cc (their sign-in address, else the reply address); say so here.
  const copyTo = copyAddress({ accessEmail: config?.email, replyTo: settings.replyTo, to: settings.recipients });
  const label = phase === 'building' ? 'Preparing…' : phase === 'sending' ? 'Sending…' : mode === 'share' ? 'Share' : 'Send';
  return (
    <div className="send-panel">
      {phase === 'confirm' ? (
        <div className="send-panel__status send-panel__confirm" role="group" aria-label="Confirm sending">
          <p className="send-panel__question">
            Send to {people(n)}?
            <span className="send-panel__who">{settings.recipients.join(', ')}</span>
            {copyTo ? <span className="send-panel__copy">A copy will be sent to you ({copyTo}).</span> : null}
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
            <span>{status ? status.text + (historyFailed ? HISTORY_FAILED : '') : null}</span>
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
              <button type="button" className="btn-icon send-panel__dismiss" aria-label="Dismiss" onClick={() => { setPhase('idle'); setHistoryFailed(false); say(null); }}>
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
    </div>
  );
}
