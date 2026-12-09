import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Lock } from '../ui/Lock';
import { icons } from './icons';
import type { MenuItem } from './menu';

function contains(item: MenuItem, pathname: string): boolean {
  if (item.path && (pathname === item.path || pathname.startsWith(`${item.path}/`))) return true;
  return item.children?.some((c) => contains(c, pathname)) ?? false;
}

/**
 * The groups below the top level that hold `pathname`, outermost first: the
 * path the accordion opens for the current page.
 */
export function openGroupsFor(menu: MenuItem[], pathname: string, depth = 0): string[] {
  for (const item of menu) {
    if (!item.children || !contains(item, pathname)) continue;
    const self = depth > 0 || item.foldedUnlessActive ? [item.id] : [];
    return [...self, ...openGroupsFor(item.children, pathname, depth + 1)];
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
    // Top-level groups stay open, except one flagged foldedUnlessActive (Settings).
    const collapsible = depth > 0 || Boolean(item.foldedUnlessActive);
    const ownPath = collapsible ? [...parentPath, item.id] : parentPath;
    const isOpen = !collapsible || accordion.open.includes(item.id);
    return (
      <li>
        <details className="nav__group" data-tour={item.tour} open={isOpen}>
          <summary
            className="nav__item nav__item--group"
            onClick={
              collapsible
                ? (event) => {
                    event.preventDefault();
                    accordion.toggle(item, parentPath);
                  }
                : undefined
            }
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
        className={({ isActive }) => (isActive ? 'nav__item is-active' : 'nav__item')}
      >
        {label}
        {item.locked && <Lock label={`${item.label} is locked`} />}
      </NavLink>
    </li>
  );
}

/**
 * The main menu. The top-level groups stay open; below them only one group is
 * open at a time (an accordion): opening a group closes the one opened before,
 * and moving to another page opens the group that holds it.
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
