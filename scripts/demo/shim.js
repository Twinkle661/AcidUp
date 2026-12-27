/*
  Static site only: stands in for the service's /api/*.
  Edits are kept in this browser's localStorage, so the page can be used as a
  real start page without hosting anything. People may rely on what is stored
  under KEY: a change to the shape of state.json must still read old copies.
*/
(() => {
  const BASE = '__BASE__';
  const KEY = 'acidup.state';
  const realFetch = window.fetch.bind(window);

  /* Themes that got a new id: follow it in links and in what is stored. */
  const RENAMED = __RENAMED__;
  const currentId = (id) => RENAMED[id] ?? id;

  const stored = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (saved) {
        saved.state.theme = currentId(saved.state.theme);
        saved.state.cursor = saved.state.cursor?.replace(/^[^/]+(?=\/)/, currentId);
      }
      return saved;
    } catch { return null; }
  };

  /*
    One static page per theme (/t/<id>/, and the seed's theme at the root), so
    go to the one that ?preview= or the saved state asks for. Runs in <head>,
    before anything of the wrong theme loads.
  */
  const rendered = document.documentElement.dataset.theme;
  const wanted = currentId(new URLSearchParams(location.search).get('preview') ?? stored()?.state.theme);
  if (rendered && wanted && wanted !== rendered && '__THEMES__'.split(' ').includes(wanted)) {
    location.replace(`${BASE}/t/${wanted}/${location.search}`);
  }

  /* The service names the pointer in the HTML; redo that for the saved one. */
  const pointer = stored()?.state.cursor;
  const pointers = __POINTERS__;
  const pointerBase = pointers[pointer === 'theme' ? `theme:${rendered}` : pointer];
  if (rendered && pointerBase) document.documentElement.dataset.cursor = pointerBase;

  const seed = async (name) => (await realFetch(`${BASE}/api/${name}.json`)).json();
  const reply = (status, body, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };

  /*
    Asks the browser not to evict the data when it runs low on space. Firefox
    asks the user; Chrome and Safari decide by themselves. Called on save, so
    any prompt comes right after something worth keeping.
  */
  async function keepStorage() {
    try { return await navigator.storage.persisted() || await navigator.storage.persist(); }
    catch { return false; }
  }

  /*
    There is no server to find favicons, so the browser asks the site itself,
    not a third-party icon service. Only public https sites: an icon on a home
    network is blocked, or makes the browser ask for local network access.
  */
  function siteIcon(url) {
    try {
      const { protocol, hostname, origin } = new URL(url);
      const local = !/\.[a-z][a-z0-9-]*$/i.test(hostname) || /\.(local|lan|internal|home|arpa|test)$/i.test(hostname);
      return protocol === 'https:' && !local ? `${origin}/favicon.ico` : '';
    } catch { return ''; }
  }

  /* The service checks more; this covers what is easy to run into. */
  function problem(state) {
    for (const group of state.groups) {
      if (!group.name.trim()) return 'a group has no name';
      for (const link of group.links) {
        if (!link.name.trim()) return `${group.name}: a link has no name`;
        if (!/^https?:\/\/[^\s/]/i.test(link.url)) return `${group.name} / ${link.name}: url: must start with http:// or https://`;
      }
    }
    return '';
  }

  /* Like GET /api/state: iconUrl is the manual icon, else the known favicon, else the site's own. */
  async function getState() {
    const original = await seed('state');
    const current = stored() ?? { tag: '"seed"', state: original };
    const favicons = new Map(original.groups.flatMap((g) => g.links).map((l) => [originOf(l.url), l.icon ? '' : l.iconUrl]));
    for (const link of current.state.groups.flatMap((g) => g.links)) {
      link.iconUrl = link.icon || favicons.get(originOf(link.url)) || siteIcon(link.url);
    }
    return current;
  }

  async function api(name, method, init) {
    if (name === 'themes' || name === 'cursors') return reply(200, await seed(name));
    if (name === 'state' && method === 'GET') {
      const { tag, state } = await getState();
      return reply(200, state, { ETag: tag });
    }
    if (name === 'state' && method === 'PUT') {
      const state = JSON.parse(init.body);
      if (new Headers(init.headers).get('If-Match') !== (stored()?.tag ?? '"seed"')) return reply(412, { error: 'state changed' });
      const why = problem(state);
      if (why) return reply(422, { error: why });
      const tag = `"${Date.now()}"`;
      try { localStorage.setItem(KEY, JSON.stringify({ tag, state })); }
      catch { return reply(507, { error: 'this browser has no room for it, or blocks storage. Smaller icons may help' }); }
      keepStorage().then(showNote);
      return reply(200, { etag: tag }, { ETag: tag });
    }
    if (name === 'icons' && method === 'POST') {
      const file = init.body.get('file');
      if (file.size > 512 * 1024) return reply(413, { error: 'icon larger than 512 KiB' });
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reply(201, { path: reader.result }));
        reader.readAsDataURL(file);
      });
    }
    return reply(404, { error: 'not part of the demo' });
  }

  window.fetch = (input, init = {}) => {
    const { origin, pathname } = new URL(input instanceof Request ? input.url : input, location.href);
    const prefix = `${BASE}/api/`;
    if (origin !== location.origin || !pathname.startsWith(prefix)) return realFetch(input, init);
    return api(pathname.slice(prefix.length), (init.method ?? 'GET').toUpperCase(), init);
  };

  const note = document.createElement('p');
  note.style.cssText = 'padding: 8px 30px; background: var(--panel); border-bottom: 1px solid var(--line)';

  function showNote(kept) {
    note.textContent = 'Your links are saved in this browser only. '
      + (stored() && !kept ? 'It may clear them if it runs low on space or you stay away for long. ' : '')
      + 'Clearing site data deletes them. To back up or move them, copy everything under Text.';
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('#groups-view')) {
      showNote(true);
      navigator.storage?.persisted?.().then(showNote, () => showNote(false));
      document.querySelector('.bar').after(note);
      return;
    }
    /* The service renders the page copy into the HTML; redo that for edits. */
    const content = stored()?.state.content;
    if (!content) return;
    document.title = content.pageTitle;
    for (const [selector, key] of [['.brand-jp', 'brandJp'], ['.brand-en', 'brandEn'], ['.eyebrow', 'eyebrow'], ['h1', 'title'], ['.top-meta span', 'meta'], ['.dock-title', 'dockTitle']]) {
      document.querySelector(selector).textContent = content[key];
    }
  });
})();
