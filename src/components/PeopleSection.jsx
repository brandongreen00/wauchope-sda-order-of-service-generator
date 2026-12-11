import FieldFlag, { describedBy, withHighlight } from './FieldFlag.jsx';

const FIELDS = [
  ['av', 'AV'],
  ['pianist', 'Pianist'],
  ['songTeam', 'Song Team'],
];

export default function PeopleSection({ value, onChange, fx }) {
  function update(key, val) {
    onChange((prev) => ({ ...prev, [key]: val }));
  }
  return (
    <div className="section">
      <h2>People</h2>
      {FIELDS.map(([key, label]) => (
        <div className={withHighlight(fx, `people.${key}`, 'field-row')} key={key}>
          <label htmlFor={key}>{label}</label>
          <input
            id={key}
            type="text"
            value={value[key]}
            onChange={(e) => update(key, e.target.value)}
            aria-describedby={describedBy(fx, `people.${key}`)}
          />
          <FieldFlag path={`people.${key}`} fx={fx} />
        </div>
      ))}
    </div>
  );
}
