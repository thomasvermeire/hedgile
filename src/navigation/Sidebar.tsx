import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Lock } from '../ui/Lock';
import { icons } from './icons';
import type { MenuItem } from './menu';

function under(path: string, pathname: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** The entry's own path, or one of its `also` paths, holds `pathname`. */
function owns(item: MenuItem, pathname: string): boolean {
  return [item.path, ...(item.also ?? [])].some((p) => p !== undefined && under(p, pathname));
}

function contains(item: MenuItem, pathname: string): boolean {
  if (owns(item, pathname)) return true;
  return item.children?.some((c) => contains(c, pathname)) ?? false;
}

/**
 * The groups that hold `pathname`, outermost first: the path the accordion
 * opens for the current page.
 */
export function openGroupsFor(menu: MenuItem[], pathname: string): string[] {
  for (const item of menu) {
    if (!item.children || !contains(item, pathname)) continue;
    return [item.id, ...openGroupsFor(item.children, pathname)];
  }
  return [];
}

interface Accordion {
  open: string[];
  toggle: (item: MenuItem, parentPath: string[]) => void;
}

function Entry({
  item,
  depth,
  parentPath,
  accordion,
}: {
  item: MenuItem;
  depth: number;
  parentPath: string[];
  accordion: Accordion;
}) {
  const { pathname } = useLocation();
  const Icon = item.icon ? icons[item.icon] : null;
  const label = (
    <>
      {Icon && <Icon aria-hidden="true" size={16} className="nav__icon" />}
      <span className="nav__label">{item.label}</span>
    </>
  );

  if (item.locked && !item.path) {
    return (
      <li>
        <span className="nav__item nav__item--locked" aria-disabled="true">
          {label}
          <Lock label={`${item.label} is locked`} />
        </span>
      </li>
    );
  }

  if (item.children) {
    const ownPath = [...parentPath, item.id];
    const isOpen = accordion.open.includes(item.id);
    return (
      <li>
        <details className="nav__group" data-tour={item.tour} open={isOpen}>
          <summary
            className="nav__item nav__item--group"
            onClick={(event) => {
              event.preventDefault();
              accordion.toggle(item, parentPath);
            }}
          >
            {label}
          </summary>
          {item.children.length > 0 ? (
            <ul className="nav__list">
              {item.children.map((child) => (
                <Entry
                  key={child.id}
                  item={child}
                  depth={depth + 1}
                  parentPath={ownPath}
                  accordion={accordion}
                />
              ))}
            </ul>
          ) : (
            <p className="nav__empty">No active references</p>
          )}
        </details>
      </li>
    );
  }

  return (
    <li>
      <NavLink
        to={item.path ?? '/'}
        end={item.exact}
        className={({ isActive }) =>
          isActive || (item.also ?? []).some((p) => under(p, pathname))
            ? 'nav__item is-active'
            : 'nav__item'
        }
      >
        {label}
        {item.locked && <Lock label={`${item.label} is locked`} />}
      </NavLink>
    </li>
  );
}

/**
 * The main menu. At every level only one group is open at a time (an
 * accordion): opening a group closes the one opened before, clicking an open
 * group closes it, and moving to another page opens the groups that hold it.
 */
export function Sidebar({ menu }: { menu: MenuItem[] }) {
  const { pathname } = useLocation();
  const [state, setState] = useState(() => ({ pathname, open: openGroupsFor(menu, pathname) }));
  if (state.pathname !== pathname) {
    setState({ pathname, open: openGroupsFor(menu, pathname) });
  }

  const accordion: Accordion = {
    open: state.open,
    toggle: (item, parentPath) =>
      setState((s) => ({
        ...s,
        open: s.open.includes(item.id) ? parentPath : [...parentPath, item.id],
      })),
  };

  return (
    <nav className="nav" aria-label="Main">
      <ul className="nav__list nav__list--root">
        {menu.map((item) => (
          <Entry key={item.id} item={item} depth={0} parentPath={[]} accordion={accordion} />
        ))}
      </ul>
    </nav>
  );
}
