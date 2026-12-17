import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

// The Refresh button beside the prefill summary (Cloudflare build only: App
// leaves it out of the Pages build, which has no Worker to ask). It reads the
// Worker's saved emails again, tells the player how far it has got, and hands
// the result to onResult, which runs the same never-overwrite merge as the
// first load. onResult returns how many emails are new (or null if unknown).

export const DONE_MS = 4000;

// Where the bar stands (0 to 1) at each stage; the reading stage fills the middle.
const BAR = { checking: 0.05, listing: 0.15, filling: 0.95 };
const READING_FROM = 0.15;
const READING_SPAN = 0.75;

export function progressText({ stage, done, total }) {
  if (stage === 'checking') return 'Checking the connection…';
  if (stage === 'listing') return 'Looking for emails…';
  if (stage === 'reading') return total > 0 ? `Reading emails ${done} of ${total}` : 'Reading emails…';
  if (stage === 'filling') return 'Filling the form…';
  return 'Refreshing…';
}

export function progressFraction({ stage, done, total }) {
  if (stage === 'reading') return READING_FROM + (total > 0 ? (done / total) * READING_SPAN : 0);
  return BAR[stage] ?? 0;
}

export function doneText(newCount) {
  if (newCount == null) return 'Up to date';
  return newCount > 0 ? `Up to date, ${newCount} new` : 'Up to date, nothing new';
}

export default function PrefillRefresh({ base = '/', onResult }) {
  const [progress, setProgress] = useState(null); // { stage, done, total } while running
  const [done, setDone] = useState(null); // text shown briefly after a finish
  const busy = useRef(false);
  const controller = useRef(null);
  const timer = useRef(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      controller.current?.abort();
    };
  }, []);

  const run = useCallback(async () => {
    if (busy.current) return; // a second press while running does nothing
    busy.current = true;
    clearTimeout(timer.current);
    setDone(null);
    setProgress({ stage: 'checking', done: 0, total: 0 });
    const ctl = new AbortController();
    controller.current = ctl;
    let text = null;
    try {
      const { loadPrefill } = await import('../prefill/client.js');
      const result = await loadPrefill({
        base,
        now: new Date(),
        signal: ctl.signal,
        onProgress: (p) => {
          if (alive.current) setProgress(p);
        },
      });
      if (!alive.current || result.status === 'aborted') return;
      const newCount = onResult?.(result);
      // Signed out or no connection: the summary above says so, so there is nothing to add here.
      if (result.status !== 'signedOut' && result.status !== 'network') text = doneText(newCount);
    } catch {
      // loadPrefill reports its own failures as a status; nothing more to say here.
    } finally {
      busy.current = false;
      if (alive.current) {
        setProgress(null);
        if (text) {
          setDone(text);
          timer.current = setTimeout(() => alive.current && setDone(null), DONE_MS);
        }
      }
    }
  }, [base, onResult]);

  const running = progress != null;
  const line = running ? progressText(progress) : done;
  const pct = running ? Math.round(progressFraction(progress) * 100) : 0;

  return (
    <div className="prefill-refresh">
      <div className="prefill-refresh__row">
        <button type="button" className="btn btn-sm prefill-refresh__btn" disabled={running} onClick={run}>
          <Icon name="refresh" className={running ? 'spin' : undefined} />
          Refresh
        </button>
        <p className="prefill-refresh__text" role="status">
          {line}
        </p>
      </div>
      {running ? (
        <div
          className="prefill-refresh__bar"
          role="progressbar"
          aria-label="Refreshing prefill"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <span className="prefill-refresh__fill" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </div>
  );
}
