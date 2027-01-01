import type { Item, Part } from '../view';
import { Faces } from './ui/Faces';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { Menu } from './ui/Menu';
import { NameField } from './ui/NameField';

type NavView = Part<'nav'>;
type HeaderView = Part<'header'>;
type LinkView = Pick<Item<NavView['links']>, 'name' | 'address' | 'go'>;

/** A new tab is up to the browser. */
const follow = (link: LinkView) => (e: MouseEvent) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  link.go();
};

/** Always in sight: at the top, or at the bottom of a small screen. */
export function MainNav({ nav, isNarrow }: { nav: NavView; isNarrow: boolean }) {
  return (
    <div class="main-nav">
      <nav aria-label="Main">
        {nav.links.map((link) => (
          <a
            key={link.name}
            href={link.address}
            class="ghost"
            onClick={follow(link)}
            aria-current={link.isOn ? 'page' : undefined}
          >
            <Icon name={link.icon} />
            {link.name}
          </a>
        ))}
      </nav>
      {!isNarrow && (
        <div class="nav-side">
          {nav.company?.hasButton && <Company company={nav.company} />}
          {nav.world && <WorldMenu world={nav.world} />}
        </div>
      )}
    </div>
  );
}

interface PageHeaderProps {
  header: HeaderView;
  company: NavView['company'];
  world: NavView['world'];
  isNarrow: boolean;
}
/** Where this is, with the way up, and how to look at it. */
export function PageHeader({ header, company, world, isNarrow }: PageHeaderProps) {
  const { parent, name, rename, renaming, note, tabs, more, hasUndo, undo, redo, share, isTight } = header;
  return (
    <header class="page-header">
      <div class="where">
        {parent && (
          <nav aria-label="One level up">
            <a href={parent.address} class="ghost parent" onClick={follow(parent)}>
              {isNarrow && <Icon name="back" />}
              <span class="clip">{parent.name}</span>
            </a>
          </nav>
        )}
        {renaming ? (
          <NameField renaming={renaming} />
        ) : (
          // With the keyboard, it is in the menu.
          <h1
            class={`page-name clip ${rename ? 'is-editable' : ''}`}
            tabIndex={-1}
            title={name}
            onClick={rename ?? undefined}
          >
            {name}
          </h1>
        )}
        {note && (
          <span role="status" class="soft small nowrap">
            {note}
          </span>
        )}
      </div>
      {tabs.length > 0 && (
        <div class="tabs" role="group" aria-label="Views">
          {tabs.map((tab) => (
            <button key={tab.name} type="button" class="tab" onClick={tab.go} aria-pressed={tab.isOn}>
              {tab.name}
            </button>
          ))}
        </div>
      )}
      <div class="header-actions">
        {isNarrow && company?.hasButton && <Company company={company} />}
        {hasUndo && (
          <>
            <IconButton icon="undo" label="Undo" title="Undo" onClick={undo} />
            <IconButton icon="redo" label="Redo" title="Redo" onClick={redo} />
          </>
        )}
        {share &&
          (isTight ? (
            <IconButton icon="link" label={share.label} title={share.label} onClick={share.run} />
          ) : (
            <button type="button" class="ghost share-button" onClick={share.run}>
              <Icon name="link" />
              {share.label}
            </button>
          ))}
        {/* Inside a plan, a small screen has no room for it. */}
        {isNarrow && world && !parent && <WorldMenu world={world} />}
        {more && <Menu label={more.label} choices={more.choices} />}
      </div>
    </header>
  );
}

function WorldMenu({ world }: { world: NonNullable<NavView['world']> }) {
  return (
    <Menu label={`World: ${world.name}`} choices={world.choices}>
      <span class="clip">{world.name}</span>
      <Icon name="chevron" />
    </Menu>
  );
}

/** Where else the world is open, or that there is no connection. Opens everything about sharing it. */
function Company({ company }: { company: NonNullable<NavView['company']> }) {
  const { faces, most, trouble, isBad, label, open } = company;
  return (
    <button type="button" class="ghost company" onClick={open} aria-label={label} title={label}>
      {trouble ? (
        <span class={`trouble ${isBad ? 'alert-text' : 'soft'}`}>{trouble}</span>
      ) : (
        <>
          <Icon name="people" />
          <Faces faces={faces} most={most} />
        </>
      )}
    </button>
  );
}
