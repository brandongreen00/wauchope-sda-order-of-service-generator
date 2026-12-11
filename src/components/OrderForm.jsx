import { useState } from 'react';
import PeopleSection from './PeopleSection.jsx';
import ClassesSection from './ClassesSection.jsx';
import PraiseWorshipSection from './PraiseWorshipSection.jsx';
import HymnsSection from './HymnsSection.jsx';
import ChildrensStorySection from './ChildrensStorySection.jsx';
import { MONTHS } from '../data/keys.js';
import PrefillSummary, { PrefillBanners } from './PrefillSummary.jsx';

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
  onClearDraft,
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const fx = { flags, suggestions, highlight, onApplySuggestion, onDismissFlag };
  // Every update is applied to the latest form (not the props captured at render), so typing while a
  // prefill lands cannot put old values back. A section's onChange takes a value or an updater.
  const patch = (key) => (next) =>
    setState((prev) => ({ ...prev, [key]: typeof next === 'function' ? next(prev[key]) : next }));
  const updateDate = (change) => patch('date')((date) => ({ ...date, ...change }));
  return (
    <>
    <PrefillBanners prefill={prefill} appPath={appPath} />
    <form onSubmit={(e) => { e.preventDefault(); onGenerate(); }}>
      <PrefillSummary
        prefill={prefill}
        flags={flags}
        suggestions={suggestions}
        restoredAt={restoredAt}
        onRetry={onRetry}
        onApplySuggestion={onApplySuggestion}
      />

      <div className="section">
        <h2>Date</h2>
        <div className="date-row">
          <input
            type="number"
            min="1"
            max="31"
            value={state.date.day}
            onChange={(e) => updateDate({ day: e.target.value })}
            aria-label="Day"
          />
          <select
            value={state.date.month}
            onChange={(e) => updateDate({ month: e.target.value })}
            aria-label="Month"
          >
            {MONTHS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
      </div>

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
              <span>Clear everything typed for {state.date.day} {state.date.month}?</span>
              <button type="button" className="btn clear-draft__btn" onClick={() => setConfirmClear(false)}>Cancel</button>
              <button
                type="button"
                className="btn clear-draft__btn clear-draft__btn--danger"
                onClick={() => { setConfirmClear(false); onClearDraft(); }}
              >
                Clear
              </button>
            </div>
          ) : (
            <button type="button" className="clear-draft__link" onClick={() => setConfirmClear(true)}>
              Clear saved draft
            </button>
          )}
        </div>
      )}

      <div className="generate">
        <button type="submit" className="btn btn-primary" disabled={generating}>
          {generating ? 'Generating…' : 'Generate PDF'}
        </button>
      </div>

    </form>
    </>
  );
}
