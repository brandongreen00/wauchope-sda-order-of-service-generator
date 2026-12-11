import { useEffect, useMemo, useRef, useState } from 'react';
import { loadHymnal, createMatcher } from '../prefill/hymnal.js';

export default function HymnSearchInput({ value, onChange, describedBy, titlePlaceholder = 'Hymn title' }) {
  const [hymns, setHymns] = useState([]);
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value.title || '');
  const debounceRef = useRef(null);
  const containerRef = useRef(null);
  const titleRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    loadHymnal().then(setHymns);
  }, []);

  // Keep input in sync if the value.title changes externally (e.g. picking a suggestion).
  useEffect(() => {
    setQuery(value.title || '');
  }, [value.title]);

  const matcher = useMemo(() => createMatcher(hymns), [hymns]);

  // Close on outside click.
  useEffect(() => {
    function handleClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  function handleTitleChange(e) {
    const next = e.target.value;
    setQuery(next);
    onChange({ ...value, title: next });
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

  // Keyboard: Down arrow moves into the suggestions, Up/Down move between them,
  // Escape closes the list and returns to the title.
  const options = () => Array.from(listRef.current?.querySelectorAll('button') ?? []);
  function handleTitleKeyDown(e) {
    if (e.key === 'ArrowDown' && open && results.length > 0) {
      e.preventDefault();
      options()[0]?.focus();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  }
  function handleOptionKeyDown(e, i) {
    const list = options();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list[Math.min(i + 1, list.length - 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (i === 0) titleRef.current?.focus();
      else list[i - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      titleRef.current?.focus(); // focus first: the title's onFocus reopens the list
      setOpen(false);
    }
  }
  // Tabbing to another field closes the list. A blur with no new focus (a tap on a suggestion on
  // some phones) is left to the outside-click handler, so the tap still picks the hymn.
  function handleBlur(e) {
    const next = e.relatedTarget;
    if (next && containerRef.current && !containerRef.current.contains(next)) setOpen(false);
  }

  const showList = open && results.length > 0;

  return (
    <div className="hymn-search" ref={containerRef} onBlur={handleBlur}>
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
        onKeyDown={handleTitleKeyDown}
        onFocus={() => results.length > 0 && setOpen(true)}
      />
      {showList && (
        <div className="suggestions" ref={listRef}>
          {results.map((h, i) => (
            <button
              type="button"
              key={h.number}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickSuggestion(h)}
              onKeyDown={(e) => handleOptionKeyDown(e, i)}
            >
              <span className="num">{h.number}</span>
              <span className="suggestions__title">{h.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
