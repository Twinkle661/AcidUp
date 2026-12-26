/*
  Dock loader
  ---------------------------------------------------------------------------
  The dock belongs to the theme. This loads the links and hands them, with the
  dock's element, to the theme's module, which must export:

    mount(dock, ctx)   ctx = { groups, links, params, baseUrl }

  The element already holds the title and an empty .filters row. Switching theme
  reloads the page, so there is no unmount.

  A theme without a dock, or one whose dock fails, gets a plain grid of tiles:
  the links must stay reachable whatever a theme does.
*/

import { addLauncher, renderFilters } from './dock-kit.js';

/* Links flattened with their group name, plus group names in state.json order. */
async function loadLinks() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error(`GET /api/state: HTTP ${res.status}`);
    const state = await res.json();
    return {
      groups: state.groups.map((group) => group.name),
      links: state.groups.flatMap((group) => (group.links || []).map((link) => ({ ...link, group: group.name })))
    };
  } catch (error) {
    console.error('dock: could not load links', error);
    return { groups: [], links: [] };
  }
}

function mountPlain(dock, { groups, links }) {
  const show = addLauncher(dock);
  renderFilters(dock.querySelector('.filters'), groups, (tab) => show(tab === 'all' ? links : links.filter((link) => link.group === tab)));
  show(links);
}

async function bootDock() {
  const dock = document.getElementById('dock');
  const { module: moduleUrl, params } = dock.dataset;
  const untouched = dock.cloneNode(true);
  const state = await loadLinks();
  if (!moduleUrl) return mountPlain(dock, state);

  try {
    const mod = await import(moduleUrl);
    if (typeof mod.mount !== 'function') throw new Error(`${moduleUrl} does not export mount()`);
    await mod.mount(dock, { ...state, params: JSON.parse(params || '{}'), baseUrl: new URL('./', new URL(moduleUrl, location.href)).href });
  } catch (error) {
    console.warn('theme: dock failed; showing the plain one.', error);
    document.documentElement.classList.add('no-dock');
    dock.replaceWith(untouched);
    mountPlain(untouched, state);
  }
}

bootDock();

/* iOS Safari only applies :active on touch when a touch listener exists. */
document.addEventListener('touchstart', () => {}, { passive: true });
