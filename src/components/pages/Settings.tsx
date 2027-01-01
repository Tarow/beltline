import type { Part } from '../../view';
import { ChoiceGroup, RadioDot, SettingButtons } from '../ui/controls';
import { Menu } from '../ui/Menu';

export function Settings({ settings }: { settings: Part<'settings'> }) {
  const { worlds, game, themes, backup, save } = settings;
  return (
    <div class="page">
      <section class="page-card float" aria-label="Worlds">
        <h2>Worlds</h2>
        <p class="soft">Each has its own plans, unlocked recipes and gear.</p>
        <ul class="world-list">
          {worlds.rows.map((world) => (
            <li key={world.id} class="plan-row">
              <button type="button" class="ghost plan-open is-line" onClick={world.open} aria-pressed={world.isOpen}>
                <RadioDot isOn={world.isOpen} />
                <span class="grow">{world.name}</span>
                {world.isShared && <span class="soft small">Shared</span>}
              </button>
              {world.more && <Menu label={`More for ${world.name}`} choices={world.more} />}
            </li>
          ))}
        </ul>
        <div class="page-actions">
          <button type="button" class="filled" onClick={worlds.create}>
            New world
          </button>
          {worlds.join && (
            <button type="button" class="filled" onClick={worlds.join}>
              Join with a link
            </button>
          )}
        </div>
      </section>
      <section class="page-card float" aria-label="Game">
        <h2>Game</h2>
        {settings.gameAbout && <p class="soft">{settings.gameAbout}</p>}
        <SettingButtons settings={game} />
      </section>
      <section class="page-card float split is-row" aria-label="Theme">
        <h2>Theme</h2>
        <ChoiceGroup label="Theme" class="is-small" choices={themes} />
      </section>
      <section class="page-card float" aria-label="Backup">
        <h2>Backup</h2>
        {settings.backupAbout && <p class="soft">{settings.backupAbout}</p>}
        <div class="page-actions">
          <button type="button" class="filled" onClick={save.run} aria-label={save.about}>
            {save.label}
          </button>
          <button type="button" class="filled" onClick={settings.restore} aria-label="Open a backup">
            Open
          </button>
          {backup?.start && (
            <button type="button" class="filled" onClick={backup.start.run}>
              {backup.start.label}
            </button>
          )}
          {backup?.stop && (
            <button type="button" class="filled" onClick={backup.stop}>
              Stop auto backup
            </button>
          )}
        </div>
        {backup?.text && <p class={`small ${backup.isFailing ? 'alert-text' : 'soft'}`}>{backup.text}</p>}
      </section>
      <p class="soft credits">
        Fan-made. Not affiliated with Coffee Stain Studios, who own Satisfactory, its map and its artwork. Resource
        positions by the Satisfactory Node Heatmap project, MIT license. Standard nodes only, not randomized.
        <br />
        Version {__VERSION__}.{' '}
        <a href="licenses.txt" target="_blank" rel="noreferrer">
          Licenses
        </a>
      </p>
    </div>
  );
}
