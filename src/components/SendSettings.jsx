import { useId, useState } from 'react';
import Icon from './Icon.jsx';
import { MAX_RECIPIENTS, isEmail, normaliseEmail } from '../send/address.js';
import { MODES, MODE_LABELS, recipientProblem } from '../send/settings.js';

// The Send settings: how Send works, the sender's name, the reply address and who to send to.
// Self-contained: value is { mode, name, replyTo, recipients } and every change calls onChange with
// the whole new value (the owner of the value saves it). appSendAvailable false says that sending
// from the app isn't set up on the server, so Send shares instead whatever the mode.

const MODE_HINTS = {
  app: 'The app emails the PDF to everyone on the list.',
  share: 'Opens your phone’s share sheet with the PDF.',
  both: 'Emails the PDF from the app, and offers your share sheet too, or instead if sending fails.',
};

export default function SendSettings({ value, onChange, appSendAvailable = true }) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState(null);
  const set = (change) => onChange({ ...value, ...change });
  const replyBad = value.replyTo !== '' && !isEmail(normaliseEmail(value.replyTo));

  const add = () => {
    const why = recipientProblem(draft, value.recipients);
    setProblem(why);
    if (why) return;
    set({ recipients: [...value.recipients, normaliseEmail(draft)] });
    setDraft('');
  };
  const remove = (address) => set({ recipients: value.recipients.filter((r) => r !== address) });

  return (
    <div className="send-settings">
      <fieldset className="send-settings__group">
        <legend className="send-settings__legend">When you press Send</legend>
        {!appSendAvailable ? (
          <p className="send-settings__note" role="note">
            <Icon name="info" />
            <span>Sending from the app isn’t set up yet, so Send shares the PDF for now.</span>
          </p>
        ) : null}
        {MODES.map((m) => (
          <label key={m} className="send-settings__mode">
            <input type="radio" name={`${id}-mode`} value={m} checked={value.mode === m} onChange={() => set({ mode: m })} />
            <span>
              <span className="send-settings__mode-label">{MODE_LABELS[m]}</span>
              <span className="send-settings__hint">{MODE_HINTS[m]}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="send-settings__field">
        <label htmlFor={`${id}-name`}>Your name</label>
        <input
          id={`${id}-name`}
          type="text"
          autoComplete="name"
          maxLength={60}
          value={value.name}
          onChange={(e) => set({ name: e.target.value })}
          aria-describedby={`${id}-name-hint`}
        />
        <p className="send-settings__hint" id={`${id}-name-hint`}>
          The email shows “your name via Order of Service”. Leave it blank to show your sign-in email.
        </p>
      </div>

      <div className="send-settings__field">
        <label htmlFor={`${id}-reply`}>Reply address</label>
        <input
          id={`${id}-reply`}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={value.replyTo}
          onChange={(e) => set({ replyTo: e.target.value })}
          aria-invalid={replyBad || undefined}
          aria-describedby={`${id}-reply-hint`}
        />
        <p className={`send-settings__hint${replyBad ? ' send-settings__hint--bad' : ''}`} id={`${id}-reply-hint`}>
          {replyBad ? 'That doesn’t look like an email address.' : 'Replies to the email come here.'}
        </p>
      </div>

      <fieldset className="send-settings__group">
        <legend className="send-settings__legend">
          Send to <span className="send-settings__count">({value.recipients.length} of {MAX_RECIPIENTS})</span>
        </legend>
        {value.recipients.length ? (
          <ul className="send-settings__list">
            {value.recipients.map((r) => (
              <li key={r} className="send-settings__item">
                <span className="send-settings__address">{r}</span>
                <button type="button" className="btn-icon" aria-label={`Remove ${r}`} onClick={() => remove(r)}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="send-settings__hint">Nobody yet.</p>
        )}
        <div className="send-settings__add">
          <label className="sr-only" htmlFor={`${id}-add`}>Email address to add</label>
          <input
            id={`${id}-add`}
            type="email"
            inputMode="email"
            placeholder="name@example.org"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setProblem(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${id}-add-problem` : undefined}
            disabled={value.recipients.length >= MAX_RECIPIENTS}
          />
          <button type="button" className="btn btn-sm btn-accent" onClick={add} disabled={value.recipients.length >= MAX_RECIPIENTS}>
            <Icon name="plus" />
            Add
          </button>
        </div>
        {problem ? (
          <p className="send-settings__hint send-settings__hint--bad" id={`${id}-add-problem`} role="alert">
            {problem}
          </p>
        ) : null}
      </fieldset>
      <p className="send-settings__hint">Saved on this device.</p>
    </div>
  );
}
