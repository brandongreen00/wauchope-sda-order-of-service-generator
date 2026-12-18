import { useEffect, useMemo, useRef, useState } from 'react';
import { useHymnHistory } from '../history/context.js';
import { suggest } from '../history/songs.js';

// The dropdown under a song's title box, shared by the hymn search (search results and
// history suggestions) and the Kids Song box (history suggestions only).

// Open state, refs and the close rules: a tap outside closes the list; tabbing to another
// field closes it. A blur with no new focus (a tap on a suggestion on some phones) is left to
// the outside-tap handler, so the tap still picks the song.
export function useDropdown() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    function handleClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  function onBlur(e) {
    const next = e.relatedTarget;
    if (next && containerRef.current && !containerRef.current.contains(next)) setOpen(false);
  }

  // On the title box: Down moves into the list, Escape closes it.
  function onInputKeyDown(e, showList) {
    if (e.key === 'ArrowDown' && showList) {
      e.preventDefault();
      listRef.current?.querySelector('button')?.focus();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  return { open, setOpen, containerRef, inputRef, listRef, onBlur, onInputKeyDown };
}

const timesText = (n) => (n === 1 ? 'sung once' : `sung ${n} times`);

// suggest()'s result as list entries: the overdue songs, then a "Never sung here" heading and
// its hymns. `numbers: false` leaves numbers out (the Kids Song box fills the title only).
export function historyEntries({ overdue, neverSung }, { numbers = true } = {}) {
  const entries = overdue.map((s) => {
    const meta = `${s.weeksText} · ${timesText(s.timesSung)}`;
    const number = numbers ? s.number : null;
    return {
      id: s.key,
      number,
      title: s.title,
      meta,
      label: [number, s.title].filter((x) => x != null && x !== '').join(' ') + ` · ${meta}`,
      song: { number: s.number, title: s.title },
    };
  });
  if (neverSung.length > 0) {
    entries.push({ heading: 'Never sung here', id: 'heading:never-sung' });
    for (const h of neverSung) {
      entries.push({
        id: `never:${h.number}`,
        number: h.number,
        title: h.title,
        label: `${h.number} ${h.title}`,
        song: { number: h.number, title: h.title },
      });
    }
  }
  return entries;
}

// History suggestions for an empty box of this kind ('hymn' | 'pw' | 'kids'), worked out only
// while `active`. [] when there is no history (the Pages copy, a failed load) or no kind.
export function useHistorySuggestions(kind, active) {
  const history = useHymnHistory();
  const enabled = !!(history && kind);
  const entries = useMemo(() => {
    if (!enabled || !active) return [];
    const result = suggest(history.index, {
      kind,
      form: history.form,
      serviceIso: history.serviceIso,
      hymnal: history.hymnal,
      matcher: history.matcher,
    });
    return historyEntries(result, { numbers: kind !== 'kids' });
  }, [enabled, active, kind, history]);
  return { enabled, entries };
}

// The list itself. Entries are { id, number, title, meta?, label?, song } options, or
// { id, heading } group headings (plain text, skipped by the arrow keys). `showNumbers: false`
// drops the number column. Up from the first option returns to the title box; Escape closes the
// list and returns to it.
export default function SuggestionList({ entries, listRef, inputRef, onPick, onClose, showNumbers = true }) {
  const options = () => Array.from(listRef.current?.querySelectorAll('button') ?? []);
  function handleKeyDown(e) {
    const list = options();
    const i = list.indexOf(e.currentTarget);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list[Math.min(i + 1, list.length - 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (i <= 0) inputRef.current?.focus();
      else list[i - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      inputRef.current?.focus(); // focus first: the title's onFocus may reopen the list
      onClose();
    }
  }

  return (
    <div className="suggestions" ref={listRef}>
      {entries.map((entry) =>
        entry.heading ? (
          <div key={entry.id} className="suggestions__heading">{entry.heading}</div>
        ) : (
          <button
            type="button"
            key={entry.id}
            aria-label={entry.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(entry.song)}
            onKeyDown={handleKeyDown}
          >
            {showNumbers ? <span className="num">{entry.number ?? ''}</span> : null}
            {entry.meta ? (
              <span className="suggestions__body">
                <span className="suggestions__title">{entry.title}</span>
                <span className="suggestions__meta">{entry.meta}</span>
              </span>
            ) : (
              <span className="suggestions__title">{entry.title}</span>
            )}
          </button>
        ),
      )}
    </div>
  );
}
