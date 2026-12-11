import SongRow from './SongRow.jsx';

function makeBlankSong() {
  return {
    id: crypto.randomUUID(),
    number: null,
    title: '',
    key: '',
    modulation: null,
  };
}

export default function PraiseWorshipSection({ songs, kidsSong, onSongsChange, onKidsSongChange }) {
  function updateSong(id, next) {
    onSongsChange((prev) => prev.map((s) => (s.id === id ? { ...(typeof next === 'function' ? next(s) : next), id } : s)));
  }
  function removeSong(id) {
    onSongsChange((prev) => prev.filter((s) => s.id !== id));
  }
  function addSong() {
    const song = makeBlankSong();
    onSongsChange((prev) => [...prev, song]);
  }
  return (
    <div className="section">
      <h2>Praise &amp; Worship</h2>
      {songs.map((s) => (
        <SongRow
          key={s.id}
          value={s}
          onChange={(next) => updateSong(s.id, next)}
          onRemove={() => removeSong(s.id)}
        />
      ))}
      <div className="add-song">
        <button type="button" className="btn" onClick={addSong}>+ Add song</button>
      </div>
      <div style={{ marginTop: 16 }}>
        <SongRow
          label="Kids Song"
          value={kidsSong}
          onChange={onKidsSongChange}
          hideSearch
        />
      </div>
    </div>
  );
}
