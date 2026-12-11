import FieldFlag, { describedBy, withHighlight } from './FieldFlag.jsx';

export default function ChildrensStorySection({ value, onChange, fx }) {
  return (
    <section className="section">
      <div className="section__head">
        <h2>Children’s Story</h2>
      </div>
      <label className={withHighlight(fx, 'childrensStory', 'toggle-row')}>
        <input
          type="checkbox"
          checked={value}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={describedBy(fx, 'childrensStory')}
        />
        <span className="toggle-row__text">
          Include a children’s story
          <span className="toggle-row__hint">
            {value
              ? 'The order of service will list “Children’s Story”.'
              : 'The order of service will print “NO Children’s Story”.'}
          </span>
        </span>
      </label>
      <FieldFlag path="childrensStory" fx={fx} />
    </section>
  );
}
