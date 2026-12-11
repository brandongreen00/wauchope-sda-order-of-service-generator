import FieldFlag, { describedBy, withHighlight } from './FieldFlag.jsx';

// [key, label, wide]: a wide field takes the whole row on larger screens.
const FIELDS = [
  ['av', 'AV'],
  ['pianist', 'Pianist'],
  ['songTeam', 'Song Team', true],
];

export default function PeopleSection({ value, onChange, fx }) {
  function update(key, val) {
    onChange((prev) => ({ ...prev, [key]: val }));
  }
  return (
    <section className="section">
      <div className="section__head">
        <h2>People</h2>
      </div>
      <div className="field-grid">
        {FIELDS.map(([key, label, wide]) => (
          <div className={withHighlight(fx, `people.${key}`, `field-row${wide ? ' field-row--wide' : ''}`)} key={key}>
            <label htmlFor={key}>{label}</label>
            <input
              id={key}
              type="text"
              autoComplete="off"
              autoCapitalize="words"
              value={value[key]}
              onChange={(e) => update(key, e.target.value)}
              aria-describedby={describedBy(fx, `people.${key}`)}
            />
            <FieldFlag path={`people.${key}`} fx={fx} />
          </div>
        ))}
      </div>
    </section>
  );
}
