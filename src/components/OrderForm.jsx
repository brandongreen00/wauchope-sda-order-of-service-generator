import { useState } from 'react';
import PeopleSection from './PeopleSection.jsx';
import ClassesSection from './ClassesSection.jsx';
import PraiseWorshipSection from './PraiseWorshipSection.jsx';
import HymnsSection from './HymnsSection.jsx';
import ChildrensStorySection from './ChildrensStorySection.jsx';
import Icon from './Icon.jsx';
import { MONTHS } from '../data/keys.js';
import { yearForDayMonth } from '../prefill/sabbath.js';
import PrefillSummary, { PrefillBanners } from './PrefillSummary.jsx';

/** "Saturday 12 December 2026" for the chosen day and month, or '' when they don't make a date. */
export function fullDate(day, month, now = new Date()) {
  const m = MONTHS.indexOf(month);
  const d = Number(String(day ?? '').trim());
  if (m < 0 || !Number.isInteger(d) || d < 1 || d > 31) return '';
  const year = yearForDayMonth(day, month, now);
  const date = new Date(Date.UTC(year, m, d));
  if (date.getUTCMonth() !== m) return ''; // e.g. 31 February
  const weekday = new Intl.DateTimeFormat('en-AU', { weekday: 'long', timeZone: 'UTC' }).format(date);
  return `${weekday} ${d} ${month} ${year}`;
}

export default function OrderForm({
  state,
  setState,
  onGenerate,
  generating,
  flags,
  suggestions,
  prefill,
  highlight,
  restoredAt,
  appPath,
  onApplySuggestion,
  onDismissFlag,
  onRetry,
  refresh = null,
  send = null,
  onClearDraft,
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const fx = { flags, suggestions, highlight, onApplySuggestion, onDismissFlag };
  // Every update is applied to the latest form (not the props captured at render), so typing while a
  // prefill lands cannot put old values back. A section's onChange takes a value or an updater.
  const patch = (key) => (next) =>
    setState((prev) => ({ ...prev, [key]: typeof next === 'function' ? next(prev[key]) : next }));
  const updateDate = (change) => patch('date')((date) => ({ ...date, ...change }));
  const dateLabel = fullDate(state.date.day, state.date.month);
  return (
    <>
    <PrefillBanners prefill={prefill} appPath={appPath} />
    <form className="order-form" onSubmit={(e) => { e.preventDefault(); onGenerate(); }}>
      <PrefillSummary
        prefill={prefill}
        flags={flags}
        suggestions={suggestions}
        restoredAt={restoredAt}
        onRetry={onRetry}
        refresh={refresh}
        onApplySuggestion={onApplySuggestion}
      />

      <section className="section section--date">
        <div className="section__head">
          <h2>Date</h2>
        </div>
        <div className="date-row">
          <div className="date-row__field date-row__field--day">
            <label htmlFor="date-day">Day</label>
            <input
              id="date-day"
              type="number"
              inputMode="numeric"
              min="1"
              max="31"
              value={state.date.day}
              onChange={(e) => updateDate({ day: e.target.value })}
              aria-describedby={dateLabel ? 'date-full' : undefined}
            />
          </div>
          <div className="date-row__field date-row__field--month">
            <label htmlFor="date-month">Month</label>
            <select
              id="date-month"
              value={state.date.month}
              onChange={(e) => updateDate({ month: e.target.value })}
              aria-describedby={dateLabel ? 'date-full' : undefined}
            >
              {MONTHS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          {dateLabel ? <p className="date-row__full" id="date-full">{dateLabel}</p> : null}
        </div>
      </section>

      <PeopleSection
        value={state.people}
        onChange={patch('people')}
        fx={fx}
      />

      <ClassesSection
        value={state.classes}
        onChange={patch('classes')}
        fx={fx}
      />

      <PraiseWorshipSection
        songs={state.praiseWorship}
        kidsSong={state.kidsSong}
        onSongsChange={patch('praiseWorship')}
        onKidsSongChange={patch('kidsSong')}
      />

      <HymnsSection
        value={state.hymns}
        onChange={patch('hymns')}
        fx={fx}
      />

      <ChildrensStorySection
        value={state.childrensStory}
        onChange={patch('childrensStory')}
        fx={fx}
      />

      {onClearDraft && (
        <div className="clear-draft">
          {confirmClear ? (
            <div className="clear-draft__confirm" role="group" aria-label="Clear saved draft">
              <span className="clear-draft__question">Clear everything typed for {state.date.day} {state.date.month}?</span>
              <div className="clear-draft__actions">
                <button type="button" className="btn clear-draft__btn" onClick={() => setConfirmClear(false)}>Cancel</button>
                <button
                  type="button"
                  className="btn clear-draft__btn clear-draft__btn--danger"
                  onClick={() => { setConfirmClear(false); onClearDraft(); }}
                >
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="clear-draft__link" onClick={() => setConfirmClear(true)}>
              Clear saved draft
            </button>
          )}
        </div>
      )}

      <div className="generate">
        <div className="generate__inner">
          {dateLabel ? (
            <p className="generate__meta">
              <span className="generate__meta-label">Order of service for</span>
              <span className="generate__meta-date">{dateLabel}</span>
            </p>
          ) : null}
          <button type="submit" className="btn btn-primary btn-generate" disabled={generating}>
            {generating ? <Icon name="spinner" className="spin" /> : <Icon name="download" />}
            <span>{generating ? 'Generating…' : 'Generate PDF'}</span>
          </button>
          {send}
        </div>
      </div>

    </form>
    </>
  );
}
