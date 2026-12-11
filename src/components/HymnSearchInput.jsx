import { useEffect, useMemo, useRef, useState } from 'react';
import { loadHymnal, createMatcher } from '../prefill/hymnal.js';

export default function HymnSearchInput({ value, onChange, describedBy }) {
  const [hymns, setHymns] = useState([]);
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value.title || '');
  const debounceRef = useRef(null);
  const containerRef = useRef(null);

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

  return (
    <div className="hymn-search" ref={containerRef}>
      <input
        type="text"
        placeholder="Hymn title"
        aria-describedby={describedBy}
        value={query}
        onChange={handleTitleChange}
        onFocus={() => results.length > 0 && setOpen(true)}
      />
      <input
        type="number"
        className="number-input"
        placeholder="No."
        aria-describedby={describedBy}
        value={value.number ?? ''}
        onChange={handleNumberChange}
        min="1"
      />
      {open && results.length > 0 && (
        <div className="suggestions">
          {results.map((h) => (
            <button
              type="button"
              key={h.number}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickSuggestion(h)}
            >
              <span className="num">{h.number}</span>
              {h.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
