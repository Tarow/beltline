import type { Part } from '../../view';
import { ChoiceGroup, SwitchTrack } from '../ui/controls';

export function Settings({ settings }: { settings: Part<'settings'> }) {
  const { game, reserve, themes, backup, save } = settings;
  return (
    <div class="page">
      <section class="page-card float" aria-label="Your game">
        <h2>Your game</h2>
        <p class="soft">These count for every plan.</p>
        {game.map((setting) => (
          <button key={setting.name} type="button" class="ghost setting" onClick={setting.open}>
            <span>{setting.name}</span>
            <span class="soft small nowrap">{setting.value}</span>
          </button>
        ))}
        <button
          type="button"
          class="ghost setting"
          onClick={reserve.toggle}
          role="switch"
          aria-checked={reserve.isOn}
          aria-describedby="reserve-about"
        >
          <span>Plans reserve their nodes</span>
          <SwitchTrack isOn={reserve.isOn} />
        </button>
        <p class="soft small" id="reserve-about">
          {reserve.about}
        </p>
      </section>
      <section class="page-card float split is-row" aria-label="Appearance">
        <h2>Appearance</h2>
        <ChoiceGroup label="Appearance" class="is-small" choices={themes} />
      </section>
      <section class="page-card float" aria-label="Backup">
        <h2>Backup</h2>
        <p class="soft">One file with your plans, your save and your recipes.</p>
        <div class="page-actions">
          <button type="button" class="filled" onClick={save.run}>
            {save.label}
          </button>
          <button type="button" class="filled" onClick={settings.restore}>
            Open a backup
          </button>
          {backup?.start && (
            <button type="button" class="filled" onClick={backup.start.run}>
              {backup.start.label}
            </button>
          )}
          {backup?.stop && (
            <button type="button" class="filled" onClick={backup.stop}>
              Stop backing up automatically
            </button>
          )}
        </div>
        {backup?.text && <p class={`small ${backup.isFailing ? 'alert-text' : 'soft'}`}>{backup.text}</p>}
      </section>
      <p class="soft credits">
        Fan-made. Not affiliated with Coffee Stain Studios, who own Satisfactory, its map and its artwork. Resource
        positions by the Satisfactory Node Heatmap project, MIT license.
        <br />
        Version {__VERSION__}.{' '}
        <a href="licenses.txt" target="_blank" rel="noreferrer">
          Licenses
        </a>
      </p>
    </div>
  );
}
