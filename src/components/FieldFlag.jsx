// Flags and "Apply" suggestions for one field, shown under it in words (never
// colour alone). Everything email-derived is rendered as a React text node.
import Icon from './Icon.jsx';

export const FIELD_LABELS = {
  'date.day': 'Day',
  'date.month': 'Month',
  'people.av': 'AV',
  'people.pianist': 'Pianist',
  'people.songTeam': 'Song Team',
  'classes.frontOfChurch': 'Front of Church',
  'classes.backOfChurch': 'Back of Church',
  'classes.seekersHall': "Seeker's (Hall)",
  'classes.threeAngels': '3 Angels Class',
  'hymns.postOffering': 'Hymn (post-offering)',
  'hymns.beforeSermon': 'Hymn (before sermon)',
  'hymns.closing': 'Closing Hymn',
  hymns: 'Hymns',
  childrensStory: 'Children’s Story',
};

export const isCheckFlag = (flag) => flag.kind !== 'info';

export function suggestionText(sug) {
  const v = sug.value;
  if (sug.path.startsWith('hymns.')) {
    const num = v?.number != null && v.number !== '' ? `#${v.number} ` : '';
    return `Newer email says ${num}${v?.title ?? ''}`.trim();
  }
  if (typeof v === 'boolean') return `Newer email says ${v ? 'include a children’s story' : 'no children’s story'}`;
  return `Newer email says ${v}`;
}

export const flagId = (path) => `flag-${path.replace(/\./g, '-')}`;

const flagsFor = (fx, path) => fx?.flags?.[path] ?? [];
const suggestionFor = (fx, path) => (fx?.suggestions ?? []).find((s) => s.path === path);

const hasNote = (fx, path) => flagsFor(fx, path).length > 0 || !!suggestionFor(fx, path);

/** aria-describedby value for the field at `path`, or undefined when it has no note. */
export const describedBy = (fx, path) => (hasNote(fx, path) ? flagId(path) : undefined);

/** Adds the "newly filled" highlight class. */
export const withHighlight = (fx, path, className = '') =>
  [className, fx?.highlight?.has(path) ? 'is-new' : ''].filter(Boolean).join(' ') || undefined;

export default function FieldFlag({ path, fx }) {
  const flags = flagsFor(fx, path);
  const sug = suggestionFor(fx, path);
  if (!flags.length && !sug) return null;
  const checks = flags.filter(isCheckFlag);
  const notes = flags.filter((f) => !isCheckFlag(f));
  const label = FIELD_LABELS[path] ?? 'field';
  return (
    <div className="field-flag" id={flagId(path)}>
      {checks.length > 0 && (
        <div className="field-flag__box field-flag__box--check">
          <Icon name="alert" className="field-flag__icon" />
          <div className="field-flag__body">
            {checks.map((f, i) => (
              <p key={i} className="field-flag__text field-flag__text--check">
                <span className="field-flag__word">Check: </span>
                {f.text}
              </p>
            ))}
          </div>
          <div className="field-flag__actions">
            <button
              type="button"
              className="btn btn-sm field-flag__btn"
              aria-label={`Looks right: ${label}`}
              onClick={() => fx?.onDismissFlag?.(path)}
            >
              <Icon name="check" />
              Looks right
            </button>
          </div>
        </div>
      )}
      {notes.length > 0 && (
        <div className="field-flag__box field-flag__box--info">
          <Icon name="info" className="field-flag__icon" />
          <div className="field-flag__body">
            {notes.map((f, i) => (
              <p key={i} className="field-flag__text field-flag__text--info">
                <span className="field-flag__word">Note: </span>
                {f.text}
              </p>
            ))}
          </div>
        </div>
      )}
      {sug && (
        <div className="field-flag__box field-flag__box--suggest">
          <Icon name="refresh" className="field-flag__icon" />
          <div className="field-flag__body">
            <p className="field-flag__text field-flag__text--suggest">
              <span>{suggestionText(sug)}</span>
            </p>
          </div>
          <div className="field-flag__actions">
            <button
              type="button"
              className="btn btn-sm btn-accent field-flag__btn"
              aria-label={`Apply: ${label}`}
              onClick={() => fx?.onApplySuggestion?.(path)}
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
