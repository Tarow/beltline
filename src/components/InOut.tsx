import type { Part } from '../view';
import { Was } from './Draft';
import { ShareBar } from './ui/controls';
import { ItemIcon } from './ui/ItemIcon';

type Rows = Part<'setup'>['ins'];

/** Amounts that go in or out, with how they were before the draft. */
export function InOut({ title, rows }: { title: string; rows: Rows }) {
  if (!rows.length) return null;
  return (
    <div class="in-out">
      <h3>{title}</h3>
      {rows.map((row) => {
        const content = (
          <>
            <ItemIcon at={row.icon} size={32} />
            <span class="grow">
              <span class="split">
                <span class="tight">{row.name}</span>
                <span class="strong nowrap">
                  <Was was={row.was} />
                  {row.amount}
                  {row.available && (
                    <span class="available soft">
                      <span aria-hidden="true"> / </span>
                      <span class="only-said"> of </span>
                      {row.available}
                      <span class="only-said"> available</span>
                    </span>
                  )}
                </span>
              </span>
              {/* On one line, so that the rows below stay where they are. */}
              {(row.note || row.shortage) && (
                <span class="block small soft tight">
                  {row.note}
                  {row.note && row.shortage && ', '}
                  {row.shortage && <span class="alert-text">{row.shortage}</span>}
                </span>
              )}
              {row.coverage && (
                <ShareBar
                  percent={row.coverage.percent}
                  color={row.coverage.isEnough ? 'var(--good)' : 'var(--accent)'}
                />
              )}
            </span>
          </>
        );
        return row.open ? (
          <button
            key={row.name}
            type="button"
            class={`panel-row ${row.isOn ? 'filled' : 'ghost'}`}
            onClick={row.open}
            aria-pressed={row.showNodes ? row.isOn : undefined}
          >
            {content}
          </button>
        ) : (
          <div key={row.name} class="panel-row">
            {content}
          </div>
        );
      })}
    </div>
  );
}
