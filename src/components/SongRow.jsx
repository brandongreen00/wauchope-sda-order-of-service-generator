import HymnSearchInput from './HymnSearchInput.jsx';
import { KEYS } from '../data/keys.js';

export default function SongRow({ label, value, onChange, onRemove, hideSearch = false, describedBy, className = "", note = null }) {
  const modulationEnabled = value.modulation !== null && value.modulation !== undefined;

  function update(patch) {
    onChange((prev) => ({ ...prev, ...patch })); // an updater: the parent applies it to the latest song
  }

  function toggleModulation(e) {
    if (e.target.checked) {
      update({ modulation: value.key || KEYS[0] });
    } else {
      update({ modulation: null });
    }
  }

  return (
    <div className={`song-row ${label ? "with-label" : ""} ${className || ""}`.trim()}>
      {label && <div className="row-label">{label}</div>}

      {hideSearch ? (
        <div className="hymn-search">
          <input
            type="text"
            placeholder="Song title"
            aria-describedby={describedBy}
            value={value.title || ''}
            onChange={(e) => update({ title: e.target.value })}
          />
        </div>
      ) : (
        <HymnSearchInput value={value} onChange={onChange} describedBy={describedBy} />
      )}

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

      <label className="modulation">
        <input
          type="checkbox"
          checked={modulationEnabled}
          onChange={toggleModulation}
          aria-label="Modulates to"
        />
        <span>→</span>
      </label>

      <select
        className="song-row__modkey"
        value={value.modulation || ''}
        onChange={(e) => update({ modulation: e.target.value })}
        disabled={!modulationEnabled}
        aria-label="Modulates to key"
      >
        <option value="">Key</option>
        {KEYS.map((k) => (
          <option key={k} value={k}>{k}</option>
        ))}
      </select>

      {onRemove ? (
        <button type="button" className="btn-remove" onClick={onRemove} aria-label="Remove song">
          ×
        </button>
      ) : (
        <span className="song-row__spacer" />
      )}
      {note ? <div className="song-row__note">{note}</div> : null}
    </div>
  );
}
