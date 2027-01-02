import type { Part } from '../../view';
import { Dialog, DialogClose } from '../ui/Dialog';
import { SearchField } from '../ui/fields';
import { IconButton } from '../ui/IconButton';
import { ItemIcon } from '../ui/ItemIcon';

type MergeView = Part<'merge'>;

export function Merge({ merge }: { merge: MergeView }) {
  const { title, choice, result } = merge;
  const header = result && (
    <div class="dialog-header has-back">
      <IconButton icon="back" label="Back" class="dialog-close" onClick={result.back} />
      <h2>{title}</h2>
      <DialogClose />
    </div>
  );
  return (
    <Dialog title={title} width={480} header={header}>
      {choice && <Choice choice={choice} />}
      {result && <Result result={result} />}
    </Dialog>
  );
}

function Choice({ choice }: { choice: NonNullable<MergeView['choice']> }) {
  const { search, rows, empty } = choice;
  return (
    <>
      {search && (
        <div class="book-tools">
          <SearchField text={search.text} label="Search plans" placeholder="Search" onType={search.type} />
        </div>
      )}
      <div class="dialog-list">
        {rows.map((row) => (
          <button key={row.id} type="button" class="ghost merge-row" onClick={row.pick}>
            <ItemIcon at={row.icon} size={36} />
            <span class="grow">
              <span class="block strong clip">{row.name}</span>
              {row.about && <span class="block small soft clip">{row.about}</span>}
            </span>
          </button>
        ))}
        {empty && <p class="book-empty">{empty}</p>}
      </div>
    </>
  );
}

function Result({ result }: { result: NonNullable<MergeView['result']> }) {
  const { ins, outs, changes, obstacle, run } = result;
  return (
    <>
      <div class="dialog-body merge-result">
        <Amounts title="In /min" rows={ins} />
        <Amounts title="Out /min" rows={outs} />
        {changes.length > 0 && (
          <section>
            <h3>Changes</h3>
            {changes.map((row) => (
              <div key={row.name + row.text} class="merge-amount">
                {row.icon && <ItemIcon at={row.icon} size={32} />}
                <span class="grow">
                  <span class="block">{row.name}</span>
                  <span class="block small soft tight">{row.text}</span>
                </span>
              </div>
            ))}
          </section>
        )}
      </div>
      <div class="merge-acts">
        {obstacle && <p class="alert-text">{obstacle}</p>}
        <button type="button" class="primary" onClick={run ?? undefined} disabled={!run}>
          Merge
        </button>
      </div>
    </>
  );
}

function Amounts({ title, rows }: { title: string; rows: NonNullable<MergeView['result']>['ins'] }) {
  if (!rows.length) return null;
  return (
    <section>
      <h3>{title}</h3>
      {rows.map((row) => (
        <div key={row.name} class="merge-amount">
          <ItemIcon at={row.icon} size={32} />
          <span class="grow">{row.name}</span>
          <span class="strong">{row.amount}</span>
        </div>
      ))}
    </section>
  );
}
