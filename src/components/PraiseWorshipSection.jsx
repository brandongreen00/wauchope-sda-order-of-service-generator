import SongRow from './SongRow.jsx';
import Icon from './Icon.jsx';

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
    <section className="section">
      <div className="section__head">
        <h2>Praise &amp; Worship</h2>
        <p className="section__desc">Search the hymnal by number or title, or type any song.</p>
      </div>
      <div className="song-list">
        {songs.map((s, i) => (
          <SongRow
            key={s.id}
            srLabel={`Song ${i + 1}`}
            value={s}
            titlePlaceholder="Song title"
            kind="pw"
            onChange={(next) => updateSong(s.id, next)}
            onRemove={() => removeSong(s.id)}
          />
        ))}
      </div>
      <div className="add-song">
        <button type="button" className="btn btn-add" onClick={addSong}>
          <Icon name="plus" />
          Add song
        </button>
      </div>
      <div className="song-list song-list--kids">
        <SongRow
          label="Kids Song"
          value={kidsSong}
          onChange={onKidsSongChange}
          hideSearch
          kind="kids"
        />
      </div>
    </section>
  );
}
