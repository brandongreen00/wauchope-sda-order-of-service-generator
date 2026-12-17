import { useId, useState } from 'react';
import { FIELD_LABELS, isCheckFlag, suggestionText } from './FieldFlag.jsx';
import Icon from './Icon.jsx';

// The collapsed prefill summary, its live region and the banners above the form.
// Everything that came from an email (subjects, source lines, flag text) is
// rendered only as React text: never in href, src, style, id or key.

// Pin the verified guide while it is only on the feature branch.
const SETUP_URL =
  'https://github.com/brandongreen00/wauchope-sda-order-of-service-generator/blob/32d8f323574b13cc681f93fa838374a18c1674f9/docs/cloudflare-setup.md';

const TZ = 'Australia/Sydney';
const SIGNED_OUT_LINE = 'Signed out. Sign in again to load prefill.';

function parts(date, options) {
  const out = {};
  for (const p of new Intl.DateTimeFormat('en-AU', { timeZone: TZ, hour12: true, ...options }).formatToParts(date)) {
    out[p.type] = p.value;
  }
  return out;
}

/** "12 Dec" in Sydney time, from a received-at timestamp. */
export function shortDate(receivedAt) {
  const d = new Date(receivedAt);
  if (Number.isNaN(d.getTime())) return '';
  const p = parts(d, { day: 'numeric', month: 'short' });
  return `${p.day} ${p.month}`;
}

/** "12 Dec" from an ISO calendar date such as 2026-12-12 (no time zone involved). */
function isoShort(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${Number(m[3])} ${new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', month: 'short' }).format(d)}`;
}

/** "Thu 7:42 pm" in Sydney time. */
export function arrivedTime(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const p = parts(d, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return `${p.weekday} ${p.hour}:${p.minute} ${String(p.dayPeriod ?? '').toLowerCase()}`;
}

/** Unresolved check flags, counted per field (info flags never count). */
export function countToCheck(flags) {
  return Object.values(flags ?? {}).filter((list) => (list ?? []).some(isCheckFlag)).length;
}

const noticeOf = (prefill, kind) => (prefill?.notices ?? []).find((n) => n.kind === kind);

function allGoodLine(sources) {
  const b = sources?.bulletin;
  const w = sources?.worship;
  const bits = [];
  if (b) bits.push(`the ${isoShort(b.date) || shortDate(b.receivedAt)} bulletin`);
  if (w) bits.push(`the pastor's email of ${shortDate(w.receivedAt)}`);
  return bits.length ? `Prefilled from ${bits.join(' and ')}` : 'Prefilled';
}

/**
 * Every state that applies, highest priority first:
 * Signed out, Network error, Stale, Last week's bulletin only, One email
 * unreadable, Nothing saved, No worship email yet, Forwarded email ignored,
 * Loading, All good. Each is { key, text, result } where result marks a
 * state about the filled values (the "to check" count goes after those).
 */
export function summaryStates(prefill, count = 0) {
  const status = prefill?.status;
  const list = [];
  if (status === 'signedOut') list.push({ key: 'signedOut', text: SIGNED_OUT_LINE });
  if (status === 'network') list.push({ key: 'network', text: "Couldn't reach the server" });
  const stale = noticeOf(prefill, 'stale');
  if (stale) list.push({ key: 'stale', text: stale.text, result: true });
  if (noticeOf(prefill, 'lastWeeksBulletin')) {
    list.push({ key: 'lastWeeks', text: "Last week's bulletin only — the roster may have changed", result: true });
  }
  for (const n of (prefill?.notices ?? []).filter((x) => x.kind === 'unreadable')) {
    list.push({ key: 'unreadable', text: n.text, result: true });
  }
  const nothing = noticeOf(prefill, 'nothingSaved');
  if (nothing) list.push({ key: 'nothingSaved', text: nothing.text });
  const noWorship = noticeOf(prefill, 'noWorship');
  if (noWorship) list.push({ key: 'noWorship', text: noWorship.text, result: true });
  const noBulletin = noticeOf(prefill, 'noBulletin');
  if (noBulletin) list.push({ key: 'noBulletin', text: noBulletin.text, result: true });
  const ignored = noticeOf(prefill, 'ignoredForward');
  if (ignored) list.push({ key: 'ignored', text: ignored.text, result: true });
  if (status === 'loading') list.push({ key: 'loading', text: 'Checking emails…' });
  if (status === 'ok' || status === 'partial') {
    list.push({ key: 'ok', text: allGoodLine(prefill.sources), result: true, base: true });
  }
  return list.map((s) => ({
    ...s,
    line: s.result && count > 0 ? `${s.text} · ${count} to check` : s.text,
  }));
}

// Look of the summary line: warn (amber), ok, info (neutral) or loading.
const TONE = {
  signedOut: 'warn',
  network: 'warn',
  stale: 'warn',
  lastWeeks: 'warn',
  unreadable: 'warn',
  loading: 'loading',
  ok: 'ok',
};
const TONE_ICON = { warn: 'alert', ok: 'checkCircle', info: 'info', loading: 'spinner' };

function SourceLine({ label, receivedAt, subject }) {
  return (
    <li>
      {label}
      {subject ? <> “{subject}”</> : null} — arrived {arrivedTime(receivedAt)}
    </li>
  );
}

export function PrefillBanners({ prefill, appPath }) {
  const states = summaryStates(prefill);
  const signedOut = states.find((s) => s.key === 'signedOut');
  const stale = states.find((s) => s.key === 'stale');
  if (!signedOut && !stale) return null;
  return (
    <div className="prefill-banners">
      {signedOut && (
        <div className="banner banner--warn" role="status">
          <Icon name="alert" className="banner__icon" />
          <p className="banner__text">
            Signed out. <a href={appPath} target="_top">Sign in again</a> to load prefill. Your typing is saved on this device.
          </p>
        </div>
      )}
      {stale && (
        <div className="banner banner--warn" role="status">
          <Icon name="alert" className="banner__icon" />
          <p className="banner__text">{stale.text}</p>
        </div>
      )}
    </div>
  );
}

export default function PrefillSummary({
  prefill,
  flags,
  suggestions = [],
  restoredAt = null,
  onRetry,
  refresh = null,
  onApplySuggestion,
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (!prefill || prefill.status === 'off') return null;

  const count = countToCheck(flags);
  const states = summaryStates(prefill, count);
  const primary = states[0] ?? { key: 'none', line: 'Prefill finished', text: 'Prefill finished' };
  const others = states.slice(1).filter((s) => !s.base);
  const sources = prefill.sources;
  const worship = sources?.worship;
  const otherWorship = sources?.otherWorship ?? [];
  const lines = worship?.sourceLines ?? [];
  const finished = prefill.status !== 'loading';
  const tone = TONE[primary.key] ?? 'info';
  const showCount = primary.result && count > 0; // same rule as the line's " · N to check"

  return (
    <section className="prefill-summary" aria-label="Prefill">
      <div role="status" className="prefill-summary__live">
        {restoredAt ? (
          <p className="prefill-summary__restored">
            <Icon name="history" />
            <span>Restored your saved form from {arrivedTime(restoredAt)}</span>
          </p>
        ) : null}
        {finished ? <span className="sr-only">Prefill result: {primary.line}</span> : null}
      </div>
      <div className={`prefill-summary__row prefill-summary__row--${tone}`}>
        <button
          type="button"
          className={`prefill-summary__toggle prefill-summary__toggle--${primary.key}`}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          <Icon name={TONE_ICON[tone]} className={`prefill-summary__icon${tone === 'loading' ? ' spin' : ''}`} />
          <span className="prefill-summary__text">
            <span className="prefill-summary__line">{primary.text}</span>
            {showCount ? (
              <>
                <span className="sr-only"> · </span>
                <span className="prefill-summary__count">{count} to check</span>
              </>
            ) : null}
          </span>
          <span className="prefill-summary__more">
            <span className="prefill-summary__more-text" aria-hidden="true">{open ? 'Hide' : 'Details'}</span>
            <Icon name="chevronDown" className="prefill-summary__chevron" />
          </span>
        </button>
        {(prefill.status === 'network' && onRetry) || primary.key === 'nothingSaved' ? (
          <div className="prefill-summary__actions">
            {prefill.status === 'network' && onRetry ? (
              <button type="button" className="btn btn-sm prefill-summary__retry" onClick={onRetry}>
                <Icon name="refresh" />
                Retry
              </button>
            ) : null}
            {primary.key === 'nothingSaved' ? (
              <a className="btn btn-sm btn-accent prefill-summary__link" href={SETUP_URL} target="_blank" rel="noreferrer">Setup steps</a>
            ) : null}
          </div>
        ) : null}
      </div>
      {refresh && finished ? refresh : null}
      <div id={panelId} className="prefill-summary__panel" hidden={!open}>
        {open && (
          <>
            {others.length > 0 && (
              <>
                <h3>Other notes</h3>
                <ul className="prefill-summary__list">
                  {others.map((s, i) => (
                    <li key={`${s.key}-${i}`}>{s.text}</li>
                  ))}
                </ul>
              </>
            )}
            {(sources?.bulletin || worship || otherWorship.length > 0) && (
              <>
                <h3>Sources</h3>
                <ul className="prefill-summary__list">
                  {sources?.bulletin && (
                    <SourceLine
                      label={`Bulletin for ${isoShort(sources.bulletin.date)}`}
                      receivedAt={sources.bulletin.receivedAt}
                    />
                  )}
                  {worship && (
                    <SourceLine label="Worship email" subject={worship.subject} receivedAt={worship.receivedAt} />
                  )}
                  {otherWorship.map((o, i) => (
                    <SourceLine
                      key={i}
                      label="Other worship email"
                      subject={o.subject}
                      receivedAt={o.receivedAt}
                    />
                  ))}
                </ul>
              </>
            )}
            {suggestions.length > 0 && (
              <>
                <h3>Newer email suggestions</h3>
                <ul className="prefill-summary__list prefill-summary__list--suggestions">
                  {suggestions.map((s) => (
                    <li key={s.path} className="prefill-summary__suggestion">
                      <span>{suggestionText(s)}</span>
                      <button
                        type="button"
                        className="btn btn-sm btn-accent"
                        aria-label={`Apply suggestion: ${FIELD_LABELS[s.path] ?? 'field'}`}
                        onClick={() => onApplySuggestion?.(s.path)}
                      >
                        Apply
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {lines.length > 0 && (
              <>
                <h3>Quoted from the worship email</h3>
                <div
                  className="source-lines"
                  role="region"
                  aria-label="Lines quoted from the worship email"
                  tabIndex={0}
                >
                  {lines.map((line, i) => (
                    <div key={i} className="source-lines__line">{String(line)}</div>
                  ))}
                </div>
              </>
            )}
            {others.length === 0 && !sources?.bulletin && !worship && lines.length === 0 && suggestions.length === 0 && (
              <p className="prefill-summary__empty">Nothing more to show.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
