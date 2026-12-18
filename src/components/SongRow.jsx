import { useId } from 'react';
import HymnSearchInput from './HymnSearchInput.jsx';
import SuggestionList, { useDropdown, useHistorySuggestions } from './SuggestionList.jsx';
import Icon from './Icon.jsx';
import { KEYS } from '../data/keys.js';
import { useHymnHistory } from '../history/context.js';
import { lastSungNote, songKey } from '../history/songs.js';

// The hymn-history note for a filled box: { tone, text } or null. With no history (the Pages
// copy, a failed load) there is never a note. A song picked twice on this form is amber and
// says so on the same line as its last-sung text. Screen only: never part of the form state.
function useSongNote(value) {
  const history = useHymnHistory();
  if (!history) return null;
  const key = songKey(value, history.matcher);
  if (!key) return null;
  const note = lastSungNote(history.index, key, history.serviceIso);
  const repeated = !!history.duplicates?.has(key);
  if (!note && !repeated) return null;
  const text = [repeated ? 'Already in this service' : null, note?.text].filter(Boolean).join(' · ');
  return { tone: repeated ? 'amber' : note.tone, text };
}

// The Kids Song box: a plain title with no hymnal search. With history, focusing or tapping it
// while empty lists past Kids Songs; picking one fills the title only.
function KidsTitleInput({ value, onTitle, describedBy, placeholder, kind }) {
  const { open, setOpen, containerRef, inputRef, listRef, onBlur, onInputKeyDown } = useDropdown();
  const isEmpty = !(value.title || '').trim();
  const history = useHistorySuggestions(kind, open && isEmpty);
  const showList = open && isEmpty && history.entries.length > 0;

  function openHistory() {
    if (history.enabled && isEmpty) setOpen(true);
  }
  function handleChange(e) {
    onTitle(e.target.value);
    if (history.enabled) setOpen(false); // typing closes the list, as in the hymn boxes
  }
  function pick(song) {
    onTitle(song.title);
    setOpen(false);
  }

  return (
    <div className="hymn-search hymn-search--title-only" ref={containerRef} onBlur={onBlur}>
      <input
        ref={inputRef}
        type="text"
        placeholder={placeholder || 'Song title'}
        aria-label="Title"
        autoComplete="off"
        aria-describedby={describedBy}
        value={value.title || ''}
        onChange={handleChange}
        onKeyDown={(e) => onInputKeyDown(e, showList)}
        onFocus={openHistory}
        onClick={openHistory}
      />
      {showList && (
        <SuggestionList
          entries={history.entries}
          listRef={listRef}
          inputRef={inputRef}
          onPick={pick}
          onClose={() => setOpen(false)}
          showNumbers={false}
        />
      )}
    </div>
  );
}

// One song: number and title, then key and modulation. `label` is shown above
// the row; `srLabel` names an unlabelled row for screen readers only. `kind`
// ('pw' | 'kids' | 'hymn') picks which history suggestions an empty box offers.
export default function SongRow({
  label,
  srLabel,
  value,
  onChange,
  onRemove,
  hideSearch = false,
  titlePlaceholder,
  describedBy,
  className = '',
  note = null,
  kind,
}) {
  const labelId = useId();
  const historyNoteId = useId();
  const historyNote = useSongNote(value);
  // The inputs are described by any prefill flag and by the history note.
  const inputDescribedBy = [describedBy, historyNote ? historyNoteId : null].filter(Boolean).join(' ') || undefined;

  function update(patch) {
    onChange((prev) => ({ ...prev, ...patch })); // an updater: the parent applies it to the latest song
  }

  const classes = [
    'song-row',
    label ? 'song-row--labelled' : '',
    onRemove ? 'song-row--removable' : '',
    className || '',
  ].filter(Boolean).join(' ');

  return (
    <div className={classes} role="group" aria-labelledby={label || srLabel ? labelId : undefined}>
      {label ? (
        <div className="song-row__label" id={labelId}>{label}</div>
      ) : srLabel ? (
        <span className="sr-only" id={labelId}>{srLabel}</span>
      ) : null}

      <div className="song-row__main">
        {hideSearch ? (
          <KidsTitleInput
            value={value}
            onTitle={(title) => update({ title })}
            describedBy={inputDescribedBy}
            placeholder={titlePlaceholder}
            kind={kind}
          />
        ) : (
          <HymnSearchInput
            value={value}
            onChange={onChange}
            describedBy={inputDescribedBy}
            titlePlaceholder={titlePlaceholder}
            kind={kind}
          />
        )}
      </div>

      <div className="song-row__opts">
        <select
          className={`song-row__key${value.key ? '' : ' is-empty'}`}
          value={value.key || ''}
          onChange={(e) => update({ key: e.target.value })}
          aria-label="Key"
        >
          <option value="">No key</option>
          {KEYS.map((k) => (
            <option key={k} value={k}>{k}</option>
          ))}
        </select>

        {/* One choice for modulation: none, or the key it moves to (printed "E → F", as in the PDF). */}
        <select
          className={`song-row__modkey${value.modulation ? '' : ' is-empty'}`}
          value={value.modulation || ''}
          onChange={(e) => update({ modulation: e.target.value || null })}
          aria-label="Modulates to"
        >
          <option value="">No modulation</option>
          {KEYS.map((k) => (
            <option key={k} value={k}>{`→ ${k}`}</option>
          ))}
        </select>
      </div>

      {onRemove ? (
        <button type="button" className="btn-icon song-row__remove" onClick={onRemove} aria-label="Remove song" title="Remove song">
          <Icon name="close" />
        </button>
      ) : (
        <span className="song-row__spacer" aria-hidden="true" />
      )}
      {note || historyNote ? (
        <div className="song-row__note">
          {note}
          {historyNote ? (
            <p className={`song-note song-note--${historyNote.tone}`} id={historyNoteId}>{historyNote.text}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
