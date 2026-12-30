import type { Part } from '../../view';
import { Dialog } from '../ui/Dialog';

/** Who did what in a group, and the way back to an earlier day. */
export function History({ history }: { history: Part<'history'> }) {
  const { days, versions, earlier, pick, look, isBusy, error } = history;
  return (
    <Dialog title="History" width={560} scrolls>
      <div class="dialog-page">
        <p class="field-label">Go back to how the plans were</p>
        {versions && versions.length > 0 ? (
          <>
            <div class="when-row">
              <select aria-label="When" onChange={(e) => pick(e.currentTarget.value)}>
                {versions.map(({ value, name, isOn }) => (
                  <option key={value} value={value} selected={isOn}>
                    {name}
                  </option>
                ))}
              </select>
              <button type="button" class="primary" onClick={look ?? undefined} disabled={!look}>
                Compare
              </button>
            </div>
            {earlier ? (
              <div class="earlier" role="status">
                <p>{earlier.lead}</p>
                <ul>
                  {earlier.rows.map((row) => (
                    <li key={row.id}>
                      <b>{row.name}</b> <span class={row.isLoss ? 'alert-text' : 'soft'}>{row.text}</span>
                    </li>
                  ))}
                </ul>
                {earlier.restore && (
                  <button type="button" class="primary wide-button" onClick={earlier.restore}>
                    Bring it back
                  </button>
                )}
              </div>
            ) : (
              <p class="soft small">See first what would change. Nothing does until you bring it back.</p>
            )}
          </>
        ) : (
          <p class="soft small">
            {versions
              ? 'There is nothing to go back to yet. The server starts keeping how it was once the plans are changed again.'
              : isBusy && 'Asking the server'}
          </p>
        )}
        {error && (
          <p role="alert" class="open-error">
            {error}
          </p>
        )}
        {days.map(({ day, entries }) => (
          <section key={day} class="history-day">
            <h3>{day}</h3>
            <ul>
              {entries.map(({ key, time, by, text, open }) => {
                const content = (
                  <>
                    <span class="soft small">{time}</span>
                    <span>
                      <b>{by}</b> {text}
                    </span>
                  </>
                );
                return (
                  <li key={key}>
                    {open ? (
                      <button type="button" class="ghost history-entry" onClick={open}>
                        {content}
                      </button>
                    ) : (
                      <div class="history-entry">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {!days.length && <p class="soft">Nothing has been changed in the last 30 days.</p>}
      </div>
    </Dialog>
  );
}
