export default function ChildrensStorySection({ value, onChange }) {
  return (
    <div className="section">
      <h2>Children’s Story</h2>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={value}
          onChange={(e) => onChange(e.target.checked)}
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
    </div>
  );
}
