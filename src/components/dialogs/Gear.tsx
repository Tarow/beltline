import type { Part } from '../../view';
import { ChoiceGroup } from '../ui/controls';
import { Dialog } from '../ui/Dialog';

export function Gear({ gear }: { gear: Part<'gear'> }) {
  return (
    <Dialog
      title="What you can build"
      width={560}
      intro="Pick the best you have. Links that need more than one belt or pipe are then marked."
    >
      <div class="dialog-body gear">
        {gear.groups.map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <ChoiceGroup label={group.title} class="is-tall" choices={group.choices}>
              {(choice) => <span class="soft">{choice.note}</span>}
            </ChoiceGroup>
            {group.about && <p class="soft small">{group.about}</p>}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
