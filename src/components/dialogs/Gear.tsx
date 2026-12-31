import type { Part } from '../../view';
import { ChoiceGroup } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

export function Gear({ gear }: { gear: Part<'gear'> }) {
  return (
    <Dialog title="Unlocked tiers" width={560} intro="Marks links that need more than one belt or pipe.">
      <div class="dialog-body gear">
        {gear.groups.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <ChoiceGroup label={group.label} class="is-tall" choices={group.choices}>
              {(choice) => <span class="soft">{choice.note}</span>}
            </ChoiceGroup>
            {group.about && <p class="soft small">{group.about}</p>}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
