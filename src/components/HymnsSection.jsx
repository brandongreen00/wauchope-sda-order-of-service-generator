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
    <div className="section">
      <h2>Hymns</h2>
      <FieldFlag path="hymns" fx={fx} />
      <SongRow
        label="Invocational"
        value={value.invocational}
        onChange={(next) => update('invocational', next)}
      />
      <SongRow
        label="Hymn (post-offering)"
        value={value.postOffering}
        onChange={(next) => update('postOffering', next)}
        {...slotProps('postOffering')}
      />
      <SongRow
        label="Hymn (before sermon)"
        value={value.beforeSermon}
        onChange={(next) => update('beforeSermon', next)}
        {...slotProps('beforeSermon')}
      />
      <SongRow
        label="Closing Hymn"
        value={value.closing}
        onChange={(next) => update('closing', next)}
        {...slotProps('closing')}
      />
    </div>
  );
}
