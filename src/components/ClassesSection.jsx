import FieldFlag, { describedBy, withHighlight } from './FieldFlag.jsx';

const FIELDS = [
  ['frontOfChurch', 'Front of Church'],
  ['backOfChurch', 'Back of Church'],
  ['seekersHall', "Seeker's (Hall)"],
  ['threeAngels', '3 Angels Class'],
];

export default function ClassesSection({ value, onChange, fx }) {
  function update(key, val) {
    onChange((prev) => ({ ...prev, [key]: val }));
  }
  return (
    <div className="section">
      <h2>Classes</h2>
      {FIELDS.map(([key, label]) => (
        <div className={withHighlight(fx, `classes.${key}`, 'field-row')} key={key}>
          <label htmlFor={key}>{label}</label>
          <input
            id={key}
            type="text"
            value={value[key]}
            onChange={(e) => update(key, e.target.value)}
            aria-describedby={describedBy(fx, `classes.${key}`)}
          />
          <FieldFlag path={`classes.${key}`} fx={fx} />
        </div>
      ))}
    </div>
  );
}
