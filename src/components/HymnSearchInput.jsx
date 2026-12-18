import { useEffect, useMemo, useRef, useState } from 'react';
import { loadHymnal, createMatcher } from '../prefill/hymnal.js';
import SuggestionList, { useDropdown, useHistorySuggestions } from './SuggestionList.jsx';

// Number box plus title box. Typing a title searches the hymnal. With the hymn history loaded
// and a `kind` ('hymn' | 'pw'), focusing or tapping an empty title box lists overdue songs and
// a "Never sung here" group instead.
export default function HymnSearchInput({ value, onChange, describedBy, titlePlaceholder = 'Hymn title', kind }) {
  const [hymns, setHymns] = useState([]);
  const [results, setResults] = useState([]);
  const [query, setQuery] = useState(value.title || '');
  const debounceRef = useRef(null);
  const { open, setOpen, containerRef, inputRef: titleRef, listRef, onBlur, onInputKeyDown } = useDropdown();

  // Number and title both empty: with history, the box shows suggestions rather than search results.
  const isEmpty = (value.number == null || value.number === '') && !query.trim();
  const history = useHistorySuggestions(kind, open && isEmpty);
  const historyMode = history.enabled && isEmpty;

  useEffect(() => {
    loadHymnal().then(setHymns);
  }, []);

  // Keep input in sync if the value.title changes externally (e.g. picking a suggestion).
  useEffect(() => {
    setQuery(value.title || '');
  }, [value.title]);

  const matcher = useMemo(() => createMatcher(hymns), [hymns]);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  function handleTitleChange(e) {
    const next = e.target.value;
    setQuery(next);
    onChange({ ...value, title: next });
    // With history, clearing the title closes the list at once (no flash of suggestions).
    if (!next.trim() && history.enabled) setOpen(false);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      if (!next.trim() || hymns.length === 0) {
        setResults([]);
        setOpen(false);
        return;
      }
      const matches = matcher.search(next, 8);
      setResults(matches);
      setOpen(matches.length > 0);
    }, 150);
  }

  function handleNumberChange(e) {
    const raw = e.target.value;
    const num = raw === '' ? null : parseInt(raw, 10);
    const validNum = Number.isFinite(num) ? num : null;
    // A number typed into an empty box closes the history suggestions.
    if (historyMode) setOpen(false);
    // Auto-fill the title from the catalogue when the number resolves to a
    // known hymn. If the number is empty or unknown, leave the title alone
    // so a manually typed title is not clobbered.
    const match = validNum != null ? matcher.byNumber(validNum) : null;
    if (match) {
      onChange({ ...value, number: validNum, title: match.title });
    } else {
      onChange({ ...value, number: validNum });
    }
  }

  function pickSuggestion(h) {
    onChange({ ...value, number: h.number, title: h.title });
    setQuery(h.title);
    setOpen(false);
  }

  // Focusing an empty title box, or tapping one that already has focus, opens the suggestions.
  function openHistory() {
    if (historyMode) setOpen(true);
  }
  function handleTitleFocus() {
    if (results.length > 0) setOpen(true);
    else openHistory();
  }

  const entries = historyMode
    ? history.entries
    : results.map((h) => ({ id: h.number, number: h.number, title: h.title, song: h }));
  const showList = open && entries.length > 0;

  return (
    <div className="hymn-search" ref={containerRef} onBlur={onBlur}>
      <input
        type="number"
        inputMode="numeric"
        className="number-input"
        placeholder="No."
        aria-label="Number"
        aria-describedby={describedBy}
        value={value.number ?? ''}
        onChange={handleNumberChange}
        min="1"
      />
      <input
        ref={titleRef}
        type="text"
        className="title-input"
        placeholder={titlePlaceholder}
        aria-label="Title"
        autoComplete="off"
        aria-describedby={describedBy}
        value={query}
        onChange={handleTitleChange}
        onKeyDown={(e) => onInputKeyDown(e, showList)}
        onFocus={handleTitleFocus}
        onClick={openHistory}
      />
      {showList && (
        <SuggestionList
          entries={entries}
          listRef={listRef}
          inputRef={titleRef}
          onPick={pickSuggestion}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
