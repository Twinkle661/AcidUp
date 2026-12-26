/*
  Static demo only: stands in for the service's /api/*.
  Edits are kept in sessionStorage, so the start page shows what you changed in
  /admin, in this tab, until it is closed. Nothing is sent anywhere.
*/
(() => {
  const BASE = '__BASE__';
  const KEY = 'acidup.demo';
  const realFetch = window.fetch.bind(window);

  const stored = () => {
    try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; }
  };
  const seed = async (name) => (await realFetch(`${BASE}/api/${name}.json`)).json();
  const reply = (status, body, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };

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

  /* Like GET /api/state: iconUrl is the manual icon, else the known favicon. */
  async function getState() {
    const original = await seed('state');
    const current = stored() ?? { tag: '"seed"', state: original };
    const favicons = new Map(original.groups.flatMap((g) => g.links).map((l) => [originOf(l.url), l.icon ? '' : l.iconUrl]));
    for (const link of current.state.groups.flatMap((g) => g.links)) link.iconUrl = link.icon || favicons.get(originOf(link.url));
    return current;
  }

  async function api(name, method, init) {
    if (name === 'themes') return reply(200, await seed('themes'));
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
      try { sessionStorage.setItem(KEY, JSON.stringify({ tag, state })); }
      catch { return reply(507, { error: 'this demo keeps everything in the browser and is out of space' }); }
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

  document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('#groups-view')) {
      const note = document.createElement('p');
      note.textContent = 'This is a demo. Your changes stay in this tab, and nothing is sent anywhere.';
      note.style.cssText = 'padding: 8px 30px; background: var(--panel); border-bottom: 1px solid var(--line)';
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
