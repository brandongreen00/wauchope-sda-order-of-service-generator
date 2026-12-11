import { useId } from 'react';
import HymnSearchInput from './HymnSearchInput.jsx';
import Icon from './Icon.jsx';
import { KEYS } from '../data/keys.js';

// One song: number and title, then key and modulation. `label` is shown above
// the row; `srLabel` names an unlabelled row for screen readers only.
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
}) {
  const labelId = useId();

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
          <div className="hymn-search hymn-search--title-only">
            <input
              type="text"
              placeholder={titlePlaceholder || 'Song title'}
              aria-label="Title"
              autoComplete="off"
              aria-describedby={describedBy}
              value={value.title || ''}
              onChange={(e) => update({ title: e.target.value })}
            />
          </div>
        ) : (
          <HymnSearchInput value={value} onChange={onChange} describedBy={describedBy} titlePlaceholder={titlePlaceholder} />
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
      {note ? <div className="song-row__note">{note}</div> : null}
    </div>
  );
}
