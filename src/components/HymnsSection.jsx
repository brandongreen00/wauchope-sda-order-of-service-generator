import SongRow from './SongRow.jsx';
import FieldFlag, { describedBy, withHighlight } from './FieldFlag.jsx';

export default function HymnsSection({ value, onChange, fx }) {
  function update(slot, next) {
    onChange((prev) => ({ ...prev, [slot]: typeof next === 'function' ? next(prev[slot]) : next }));
  }
  function slotProps(slot) {
    const path = `hymns.${slot}`;
    return {
      describedBy: describedBy(fx, path),
      className: withHighlight(fx, path),
      note: <FieldFlag path={path} fx={fx} />,
    };
  }
  return (
    <section className="section">
      <div className="section__head">
        <h2>Hymns</h2>
        <p className="section__desc">Type a hymn number to fill in its title. Key and modulation are optional.</p>
      </div>
      <FieldFlag path="hymns" fx={fx} />
      <div className="song-list">
        <SongRow
          label="Invocational"
          value={value.invocational}
          onChange={(next) => update('invocational', next)}
          kind="hymn"
        />
        <SongRow
          label="Hymn (post-offering)"
          value={value.postOffering}
          onChange={(next) => update('postOffering', next)}
          kind="hymn"
          {...slotProps('postOffering')}
        />
        <SongRow
          label="Hymn (before sermon)"
          value={value.beforeSermon}
          onChange={(next) => update('beforeSermon', next)}
          kind="hymn"
          {...slotProps('beforeSermon')}
        />
        <SongRow
          label="Closing Hymn"
          value={value.closing}
          onChange={(next) => update('closing', next)}
          kind="hymn"
          {...slotProps('closing')}
        />
      </div>
    </section>
  );
}
