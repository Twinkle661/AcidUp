/*
  AcidUp admin
  ---------------------------------------------------------------------------
  The whole page edits one in-memory copy of state.json and writes it back
  with PUT /api/state. The ETag from the last GET/PUT goes in If-Match, so a
  save made from another tab is detected (412) instead of silently overwritten.

  Two ways to edit the same copy:
  - Groups: pick a group, see its links, edit one in the side panel.
  - Text:   everything as plain text (format and parser in admin-text.js).
    `text` holds the edited text; it is read back into `state` on save and on
    leaving text mode, never while it has problems.

  Rendering: model changes go through edit(), which re-renders. Typing in a
  field updates the model and only the *other* parts that show the value, so
  the field being typed in is never replaced.

  Conflicts never throw edits away:
  - On 412 the edits stay in memory and a bar offers "Overwrite with mine"
    (re-read the ETag, save again) or "Discard mine, load latest".
  - When the tab becomes visible again it re-checks the ETag, so a change made
    elsewhere shows up before you start editing a stale copy (reloaded quietly
    if you have no edits, flagged as a conflict if you do).
  - Unsaved edits are mirrored to sessionStorage (per tab, survives reload and
    crash restore) and offered back on the next load.

  Auth: every request goes through api(). A 401 calls onUnauthorized(). With
  HTTP Basic the browser already prompted when /admin loaded, so the hook only
  reports. A future cookie login would redirect to its login page here.
*/

import { parseText, toText } from './admin-text.js';
import { useCursor } from './cursor.js';

/* ---- model -------------------------------------------------------------- */

let state = null;
let etag = null;
let themes = null; // null: the list could not be loaded
let cursors = null; // same
let dirty = false;
let revision = 0; // counts edits, so a save can tell if you kept typing
let saving = false;
let conflict = false;

/* ---- view --------------------------------------------------------------- */

let mode = 'groups';
let text = null; // edited text, or null while it is the same as state
let dirtyBeforeText = false;
let sel = { page: null, g: 0, l: null }; // page: 'text' | 'theme' | 'pointer' | null
let query = '';
let pasted = '';
let undoGroups = null;
let dragged = null;

/* ---- dom helpers -------------------------------------------------------- */

const $ = (selector, root = document) => root.querySelector(selector);
const statusEl = $('#status');
const saveBtn = $('#save');
const undoBtn = $('#undo');
const conflictEl = $('#conflict');
const findEl = $('#find');
const groupsEl = $('#groups');
const mainEl = $('#main');
const editorEl = $('#editor');
const sourceEl = $('#source');

/* h('button', { class: 'x', onclick: fn }, 'text', node, …). Text is always
   set as text, never as HTML. false/null children and props are skipped. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value') el.value = value;
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((child) => child != null && child !== false));
  return el;
}

const button = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);

/* Replace children, keeping keyboard focus on the control with the same data-key. */
function fill(root, ...children) {
  const active = document.activeElement;
  const key = root.contains(active) ? active.dataset.key : null;
  root.replaceChildren(...children.flat().filter(Boolean));
  if (key) root.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

/* Compressing proxies (Cloudflare, nginx gzip) send W/"…" on GET, while the
   PUT body carries the plain tag. Compare them without the prefix. */
const sameTag = (a, b) => !!a && !!b && a.replace(/^W\//, '') === b.replace(/^W\//, '');

/* ---- api ---------------------------------------------------------------- */

function onUnauthorized() {
  setStatus('Not signed in or wrong password: reload the page to sign in again', 'error');
}

async function api(method, url, { body, headers = {} } = {}) {
  const res = await fetch(url, { method, body, headers, cache: 'no-store', credentials: 'same-origin' });
  if (res.status === 401) onUnauthorized();
  return res;
}

async function errorText(res) {
  try { return (await res.json()).error || `HTTP ${res.status}`; }
  catch { return `HTTP ${res.status}`; }
}

/* ---- status / dirty ----------------------------------------------------- */

function setStatus(message, kind = '') {
  statusEl.textContent = message;
  statusEl.className = kind;
}

const textProblems = () => (mode === 'text' && text != null ? readText().problems : []);

function updateSave() {
  // During a conflict saving would only hit the same 412.
  saveBtn.disabled = !dirty || saving || conflict || textProblems().length > 0;
  undoBtn.hidden = !undoGroups;
}

function markDirty() {
  dirty = true;
  revision++;
  undoGroups = null;
  saveDraft();
  if (!conflict) setStatus('Unsaved changes');
  updateSave();
}

function showConflict(message) {
  conflict = true;
  $('#conflict-text').textContent = message;
  conflictEl.hidden = false;
  setStatus('Not saved', 'error');
  updateSave();
}

function clearConflict() {
  conflict = false;
  conflictEl.hidden = true;
}

/* Change the model, then redraw. */
function edit(change) {
  change();
  markDirty();
  renderGroupsView();
}

/* Like edit(), but offers Undo until the next change. */
function remove(what, change) {
  const before = structuredClone(state.groups);
  edit(change);
  undoGroups = before;
  if (!conflict) setStatus(`Deleted ${what}`);
  updateSave();
}

undoBtn.addEventListener('click', () => {
  const groups = undoGroups;
  edit(() => { state.groups = groups; });
});

/* ---- draft -------------------------------------------------------------- */

const DRAFT_KEY = 'acidup.admin.draft';

function saveDraft() {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ etag, state, text: mode === 'text' ? text : null }));
  } catch { /* storage off or full */ }
}

function takeDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    return draft?.state ? draft : null;
  } catch { return null; }
}

function dropDraft() {
  try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

window.addEventListener('beforeunload', (event) => {
  if (dirty) event.preventDefault();
});

/* ---- links -------------------------------------------------------------- */

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return ''; }
}

/* First check only; the server has the final say. */
const urlProblem = (url) =>
  (/^https?:\/\/[^\s/]/i.test((url ?? '').trim()) ? '' : 'Start the address with http:// or https://');

/* Accepts "https://host/…" and bare "host.tld", "host.tld:8080/path". */
function toURL(input) {
  const value = input.trim();
  if (/^https?:\/\/[^\s/]\S*$/i.test(value)) return value;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(value)) return `https://${value}`;
  return '';
}

/* iconUrl is what the server resolved on the last GET (manual icon, else favicon). */
function iconNode(link, size) {
  const letter = () => (link.name?.trim() || hostOf(link.url) || '?')[0].toUpperCase();
  const box = h('span', { class: 'icon', 'aria-hidden': 'true', style: { '--size': `${size}px` } });
  const src = link.icon || link.iconUrl;
  if (src) {
    const img = h('img', { src, alt: '' });
    img.addEventListener('error', () => { box.textContent = letter(); });
    box.append(img);
  } else {
    box.textContent = letter();
  }
  return box;
}

/*
  Sorting. Intl.Collator rather than < so case, accents and digits behave
  ("Item 2" before "Item 10", "éclair" next to "eclair"); CJK names get the
  browser locale's collation. A link without a name sorts by its URL host.
  Array.prototype.sort is stable, so equal keys keep their current order.
*/
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const linkKey = (link) => link.name?.trim() || hostOf(link.url) || link.url || '';
const byKey = (key) => (a, b) => collator.compare(key(a), key(b));

/* Sorts A→Z; if the list is already A→Z, reverses to Z→A. */
function sortToggle(list, key) {
  const asc = byKey(key);
  const sorted = list.every((item, i) => i === 0 || asc(list[i - 1], item) <= 0);
  list.sort(sorted ? (a, b) => asc(b, a) : asc);
}

function swap(list, i, j) {
  [list[i], list[j]] = [list[j], list[i]];
}

/* ---- selection ---------------------------------------------------------- */

/* Phones show one pane at a time; wider screens ignore data-pane. */
function setPane(pane) {
  document.body.dataset.pane = pane;
}

function select(next, pane) {
  sel = { page: null, g: null, l: null, ...next };
  query = findEl.value = '';
  pasted = '';
  if (pane) setPane(pane);
  renderGroupsView();
}

function clampSelection() {
  if (sel.page) return;
  if (!state.groups.length) { sel = { page: null, g: null, l: null }; return; }
  sel.g = Math.min(sel.g ?? 0, state.groups.length - 1);
  if (sel.l != null && !state.groups[sel.g].links[sel.l]) sel.l = null;
}

/* Drop the dragged link into group g, before link l (or at the end). */
function dropLink(g, l) {
  const from = dragged;
  dragged = null;
  if (!from || (from.g === g && from.l === l)) return;
  edit(() => {
    const [link] = state.groups[from.g].links.splice(from.l, 1);
    const target = state.groups[g].links;
    target.splice(l ?? target.length, 0, link);
    sel = { page: null, g, l: target.indexOf(link) };
  });
}

function dropTarget(el, g, l) {
  el.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    el.classList.add('drop');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (event) => {
    event.preventDefault();
    el.classList.remove('drop');
    dropLink(g, l);
  });
  return el;
}

/* ---- groups view: navigation -------------------------------------------- */

function renderNav() {
  const current = (on) => String(!!on && !query.trim());
  fill(groupsEl,
    state.groups.map((group, g) => dropTarget(h('button', {
      type: 'button', class: 'nav-group', 'data-key': `group-${g}`,
      'aria-pressed': current(!sel.page && sel.g === g),
      onclick: () => select({ g }, 'main')
    }, h('span', { class: 'cut' }, group.name || '(no name)'), h('span', { class: 'muted' }, String(group.links.length))), g, null)),
    button('Add group', addGroup, { class: 'accent', 'data-key': 'add-group' }),
    h('div', { class: 'nav-page' },
      button('Sort groups A–Z', () => edit(() => {
        const open = state.groups[sel.g];
        sortToggle(state.groups, (group) => group.name || '');
        if (open) sel.g = state.groups.indexOf(open);
      }), { class: 'muted', 'data-key': 'sort-groups', title: 'Sort the groups by name. Click again to reverse' }),
      button('Sort links in every group A–Z', () => edit(() => {
        // Always A→Z: a mixed "reverse" across groups would be confusing.
        for (const group of state.groups) group.links.sort(byKey(linkKey));
        sel.l = null;
      }), { class: 'muted', 'data-key': 'sort-links' }),
      button('Page text', () => select({ page: 'text' }, 'main'), { 'data-key': 'page-text', 'aria-pressed': current(sel.page === 'text') }),
      button(`Theme: ${themeName()}`, () => select({ page: 'theme' }, 'main'), { 'data-key': 'page-theme', 'aria-pressed': current(sel.page === 'theme') }),
      button(`Pointer: ${cursorName(state.cursor)}`, () => select({ page: 'pointer' }, 'main'), { 'data-key': 'page-pointer', 'aria-pressed': current(sel.page === 'pointer') })
    )
  );
}

function addGroup() {
  const taken = new Set(state.groups.map((group) => group.name));
  let n = state.groups.length + 1;
  while (taken.has(`New ${n}`)) n++;
  setPane('main');
  edit(() => {
    state.groups.push({ name: `New ${n}`, links: [] });
    sel = { page: null, g: state.groups.length - 1, l: null };
    query = findEl.value = '';
  });
  $('.title', mainEl)?.select();
}

findEl.addEventListener('input', () => {
  query = findEl.value;
  renderNav();
  renderMain();
  renderEditor();
});
findEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') $('.link', mainEl)?.click();
  if (event.key === 'Escape' && query) { event.preventDefault(); select(sel); }
});

/* ---- groups view: middle ------------------------------------------------ */

const back = (label, pane) => button(label, () => { setPane(pane); }, { class: 'back accent' });

function renderMain() {
  const finding = !!query.trim();
  document.body.toggleAttribute('data-finding', finding);
  if (finding) fill(mainEl, foundPage());
  else if (sel.page === 'text') fill(mainEl, textPage());
  else if (sel.page === 'theme') renderThemePage();
  else if (sel.page === 'pointer') fill(mainEl, pointerPage());
  else if (state.groups[sel.g]) fill(mainEl, groupPage(state.groups[sel.g], sel.g));
  else fill(mainEl, back('All groups', 'nav'), h('p', { class: 'muted' }, 'No groups yet. Add one to start collecting links.'));
}

/* A row is a div, not a <button>: Firefox does not start a drag from a button. */
function linkRow(link, { on, onpick, where }) {
  const problem = urlProblem(link.url);
  return h('div', {
    class: 'link', role: 'button', tabindex: '0', 'aria-pressed': where ? null : String(!!on),
    onclick: onpick,
    onkeydown: (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onpick();
    }
  },
  iconNode(link, 40),
  h('span', { class: 'link-text' },
    h('span', { class: 'link-name cut' }, link.name || 'New link'),
    h('span', { class: `link-host cut${problem ? ' bad' : ''}` }, problem ? 'Needs an address' : hostOf(link.url))),
  where && h('span', { class: 'small muted' }, where));
}

function foundPage() {
  const needle = query.trim().toLowerCase();
  const hits = state.groups.flatMap((group, g) => group.links
    .map((link, l) => ({ link, g, l, where: group.name }))
    .filter(({ link }) => `${link.name} ${link.url}`.toLowerCase().includes(needle)));
  return h('div', {},
    h('h2', { class: 'title' }, 'Found'),
    hits.map(({ link, g, l, where }) => linkRow(link, { where, onpick: () => select({ g, l }, 'editor') })),
    !hits.length && h('p', { class: 'muted' }, 'No link matches.'));
}

function groupNameProblem(g) {
  const name = state.groups[g].name.trim();
  if (!name) return 'Give the group a name';
  return state.groups.some((other, i) => i !== g && other.name.trim() === name) ? 'Another group already has this name' : '';
}

function groupPage(group, g) {
  const problem = h('p', { class: 'bad' }, groupNameProblem(g));
  const name = h('input', {
    class: 'title', type: 'text', value: group.name, 'aria-label': 'Group name', 'data-key': 'group-name',
    oninput: () => {
      group.name = name.value;
      problem.textContent = groupNameProblem(g);
      markDirty();
      renderNav();
      renderEditor(); // its group menu lists the names
    }
  });
  const shift = (delta) => edit(() => { swap(state.groups, g, g + delta); sel = { page: null, g: g + delta, l: null }; });
  const count = group.links.length;

  return h('div', {},
    back('All groups', 'nav'),
    name, problem,
    pasteBar(group, g),
    h('div', { class: 'group-tools' },
      button('Sort A–Z', () => edit(() => { sortToggle(group.links, linkKey); sel.l = null; }), { 'data-key': 'sort', title: 'Sort these links by name. Click again to reverse' }),
      button('Move up', () => shift(-1), { 'data-key': 'group-up', disabled: g === 0 }),
      button('Move down', () => shift(1), { 'data-key': 'group-down', disabled: g === state.groups.length - 1 }),
      button(count ? `Delete group and its ${count === 1 ? 'link' : `${count} links`}` : 'Delete group', () => {
        setPane('nav');
        remove(`“${group.name}”`, () => { state.groups.splice(g, 1); sel = { page: null, g: Math.max(0, g - 1), l: null }; });
      }, { class: 'danger' })),
    group.links.map((link, l) => {
      const row = dropTarget(linkRow(link, { on: sel.l === l, onpick: () => select({ g, l }, 'editor') }), g, l);
      row.draggable = true;
      row.dataset.key = `link-${l}`;
      row.addEventListener('dragstart', (event) => {
        dragged = { g, l };
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', link.url);
      });
      row.addEventListener('dragend', () => { dragged = null; });
      return row;
    }),
    !count && h('p', { class: 'muted' }, 'No links yet. Paste an address above to add one.'));
}

function pasteBar(group, g) {
  const add = h('button', { type: 'submit', class: 'primary' }, 'Add');
  const why = h('p', { class: 'paste-why' });
  const refresh = () => {
    add.hidden = !pasted.trim();
    add.disabled = !toURL(pasted);
    why.textContent = '';
  };
  const input = h('input', {
    type: 'text', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    value: pasted, 'data-key': 'paste',
    'aria-label': 'Address of a new link in this group',
    placeholder: `Paste an address to add it to ${group.name || 'this group'}`,
    oninput: () => { pasted = input.value; refresh(); }
  });
  refresh();
  return h('form', {
    onsubmit: (event) => {
      event.preventDefault();
      const url = toURL(pasted);
      if (!url) {
        if (pasted.trim()) why.textContent = 'Paste a full address, such as https://example.com';
        return;
      }
      pasted = '';
      setPane('editor');
      edit(() => {
        group.links.push({ name: hostOf(url), url });
        sel = { page: null, g, l: group.links.length - 1 };
      });
      $('[data-key="link-name"]', editorEl)?.select();
    }
  }, h('div', { class: 'paste' }, input, add), why);
}

const CONTENT_FIELDS = [
  ['pageTitle', 'Browser tab title'],
  ['brandJp', 'Brand'],
  ['brandEn', 'Brand, small line'],
  ['eyebrow', 'Line above the title'],
  ['title', 'Title'],
  ['meta', 'Line below the title'],
  ['dockTitle', 'Links heading']
];

function textPage() {
  return h('div', {},
    back('All groups', 'nav'),
    h('h2', { class: 'title' }, 'Page text'),
    h('div', { class: 'fields' }, CONTENT_FIELDS.map(([key, label]) => {
      const input = h('input', {
        class: 'field', type: 'text', value: state.content[key] ?? '',
        oninput: () => { state.content[key] = input.value; markDirty(); }
      });
      return h('label', { class: 'labelled' }, label, input);
    })));
}

/* ---- groups view: link editor ------------------------------------------- */

function renderEditor() {
  const link = !query.trim() && !sel.page && state.groups[sel.g]?.links[sel.l];
  editorEl.hidden = !link;
  if (!link) { editorEl.replaceChildren(); return; }

  const { g, l } = sel;
  const group = state.groups[g];
  const head = h('div', { class: 'editor-head' });
  const urlNote = h('span', { class: 'bad' });
  const refresh = () => {
    head.replaceChildren(iconNode(link, 56), h('h2', {}, link.name || 'New link'));
    urlNote.textContent = urlProblem(link.url);
  };
  refresh();

  const field = (label, key, props, note) => {
    const input = h('input', {
      class: 'field', type: 'text', value: link[key] ?? '', 'data-key': `link-${key}`, ...props,
      oninput: () => {
        link[key] = input.value;
        if (key === 'url') delete link.iconUrl; // belonged to the old address
        markDirty();
        refresh();
        renderMain();
      }
    });
    return h('label', { class: 'labelled' }, label, input, note);
  };

  const file = h('input', { type: 'file', accept: 'image/*', onchange: () => uploadIcon(link, file.files[0]) });
  const groupMenu = h('select', {
    class: 'field', 'data-key': 'link-group',
    onchange: () => edit(() => {
      const to = Number(groupMenu.value);
      group.links.splice(l, 1);
      state.groups[to].links.push(link);
      sel = { page: null, g: to, l: state.groups[to].links.length - 1 };
    })
  }, state.groups.map((other, i) => h('option', { value: String(i) }, other.name || `(group ${i + 1})`)));
  groupMenu.value = String(g);

  const shift = (delta) => edit(() => { swap(group.links, l, l + delta); sel.l = l + delta; });

  fill(editorEl, h('div', { class: 'editor-body' },
    back(`Back to ${group.name || 'group'}`, 'main'),
    button('Close', () => select({ g }, 'main'), { class: 'close' }),
    head,
    field('Name', 'name'),
    field('Address', 'url', { type: 'url' }, urlNote),
    h('label', { class: 'labelled' }, 'Group', groupMenu),
    field('Icon address', 'icon', { placeholder: 'Empty: use the site’s icon' }),
    h('div', { class: 'row' },
      h('label', { class: 'upload' }, 'Upload icon', file),
      link.icon && button('Use site icon', () => edit(() => { delete link.icon; delete link.iconUrl; }))),
    h('div', { class: 'row' },
      button('Move up', () => shift(-1), { class: 'outline', 'data-key': 'link-up', disabled: l === 0 }),
      button('Move down', () => shift(1), { class: 'outline', 'data-key': 'link-down', disabled: l === group.links.length - 1 })),
    button('Delete link', () => {
      setPane('main');
      remove(`“${link.name || link.url}”`, () => { group.links.splice(l, 1); sel.l = null; });
    }, { class: 'danger flush' })));
}

async function uploadIcon(link, file) {
  if (!file) return;
  const form = new FormData();
  form.append('file', file);
  setStatus('Uploading icon…');
  const res = await api('POST', '/api/icons', { body: form });
  if (!res.ok) { setStatus(`Upload failed: ${await errorText(res)}`, 'error'); return; }
  const { path } = await res.json();
  // The page may have been reloaded with a newer copy while uploading.
  if (!state.groups.some((group) => group.links.includes(link))) {
    setStatus('The link changed while uploading. Upload the icon again', 'error');
    return;
  }
  edit(() => { link.icon = path; });
}

/* ---- themes ------------------------------------------------------------- */

const themeById = (id) => themes?.find((theme) => theme.id === id);
const themeName = () => themeById(state.theme)?.name ?? state.theme;

function applyColors(id) {
  const [a, b] = themeById(id)?.colors ?? [];
  const root = document.documentElement.style;
  if (a && b) { root.setProperty('--a', a); root.setProperty('--b', b); }
  else { root.removeProperty('--a'); root.removeProperty('--b'); }
}

const previewSize = new ResizeObserver(([entry]) => {
  entry.target.style.setProperty('--scale', entry.contentRect.width / 1440);
});

/*
  The preview is the start page itself in an iframe, asked to use another theme
  (/?preview=<id>). Only the selected theme is loaded, since each one may start
  its own WebGL scene. It is inert: a picture, not a second page to use.
*/
function renderThemePage() {
  previewSize.disconnect();
  const current = themeById(state.theme);
  const list = (themes ?? []).map((theme) => {
    const [a, b] = theme.colors ?? ['#8a8a8a', '#8a8a8a'];
    return h('button', {
      type: 'button', class: 'theme', 'data-key': `theme-${theme.id}`, 'aria-pressed': String(theme.id === state.theme),
      onclick: () => { if (theme.id !== state.theme) edit(() => { state.theme = theme.id; }); }
    },
    h('span', { class: 'swatch', 'aria-hidden': 'true' },
      h('span', { style: { background: a } }), h('span', { style: { background: b } })),
    h('span', { class: 'cut' }, theme.name));
  });

  const preview = current && h('div', { class: 'preview', inert: true },
    h('iframe', { src: `/?preview=${encodeURIComponent(current.id)}`, title: `Preview of ${current.name}`, tabindex: '-1' }));
  if (preview) previewSize.observe(preview);

  fill(mainEl, h('div', {},
    back('All groups', 'nav'),
    h('h2', { class: 'title' }, 'Theme'),
    h('div', { class: 'themes' },
      h('div', { class: 'theme-list', role: 'group', 'aria-label': 'Themes' }, list,
        !themes && h('p', { class: 'bad' }, 'Could not load the list of themes. Reload the page to try again.')),
      h('div', { class: 'theme-side' },
        preview,
        themes && !current && h('p', { class: 'bad' }, `The saved theme “${state.theme}” is missing. Choose another one.`),
        h('p', { class: 'small muted' }, 'The preview shows your saved links and text. Save to put the theme on your start page.')))));
}

/* ---- mouse pointer ------------------------------------------------------- */

const cursorById = (id) => cursors?.find((cursor) => cursor.id === id);

/* The pointer a setting stands for right now; undefined for the system's. */
const resolveCursor = (setting) => cursorById(setting === 'theme' ? themeById(state.theme)?.cursor : setting);

function cursorName(setting) {
  if (!setting || setting === 'system') return 'System';
  if (setting === 'theme') return 'From the theme';
  return cursorById(setting)?.name ?? setting;
}

/* The editor wears the chosen pointer, so picking one is also trying it. */
const applyCursor = () => useCursor(resolveCursor(state.cursor)?.base ?? null);

function pointerPage() {
  const setting = state.cursor || 'system';
  const own = resolveCursor('theme');
  const option = (id, cursor, note) => h('button', {
    type: 'button', class: 'theme', 'data-key': `pointer-${id}`, 'aria-pressed': String(id === setting),
    onclick: () => { if (id !== setting) edit(() => { state.cursor = id; }); }
  },
  h('span', { class: 'pointer-art', 'aria-hidden': 'true' },
    cursor && h('span', { style: { 'background-image': `url("${cursor.image}")` } })),
  h('span', { class: 'link-text' },
    h('span', { class: 'cut' }, cursorName(id)),
    h('span', { class: 'link-host cut' }, note)));

  return h('div', {},
    back('All groups', 'nav'),
    h('h2', { class: 'title' }, 'Pointer'),
    h('div', { class: 'themes' },
      h('div', { class: 'theme-list', role: 'group', 'aria-label': 'Pointers' },
        option('system', null, 'Your own mouse pointer'),
        option('theme', own, `${themeName()}: ${own?.name ?? 'none, so your own'}`),
        (cursors ?? []).map((cursor) => option(cursor.id, cursor, cursor.id.includes('/') ? `Comes with ${themeById(cursor.id.split('/')[0])?.name}` : 'Works with every theme')),
        !cursors && h('p', { class: 'bad' }, 'Could not load the list of pointers. Reload the page to try again.')),
      h('div', { class: 'theme-side' },
        h('div', { class: 'try' },
          button('Point at this', null, { class: 'outline' }),
          button('Drag this', null, { class: 'outline drag' })),
        cursors && setting !== 'system' && setting !== 'theme' && !cursorById(setting)
          && h('p', { class: 'bad' }, `The saved pointer “${setting}” is missing, so your own shows. Everything else can still be saved.`),
        h('p', { class: 'small muted' }, 'This page already uses the pointer you pick. Save to put it on your start page.'))));
}

/* ---- text view ---------------------------------------------------------- */

/* The saved pointer stays allowed even when its files are gone. */
const readText = () => parseText(text ?? toText(state), themes?.map((theme) => theme.id) ?? null,
  cursors && [...new Set(['system', 'theme', ...cursors.map((cursor) => cursor.id), ...(state.cursor ? [state.cursor] : [])])]);

/* Read the edited text back into state. Icons the server had resolved are
   carried over by address, since the text does not mention them. */
function applyText(parsed) {
  const icons = new Map(state.groups.flatMap((group) => group.links).map((link) => [link.url, link.iconUrl]));
  state = {
    ...state,
    theme: parsed.theme,
    cursor: parsed.cursor,
    content: { ...state.content, ...parsed.content },
    groups: parsed.groups.map((group) => ({
      name: group.name,
      links: group.links.map(({ name, url, icon }) => (icon ? { name, url, icon } : { name, url, iconUrl: icons.get(url) }))
    }))
  };
}

const lineStart = (value, line) => value.split('\n').slice(0, line - 1).reduce((sum, row) => sum + row.length + 1, 0);

function goToLine(line, whole = true) {
  const start = lineStart(sourceEl.value, line);
  const end = sourceEl.value.indexOf('\n', start);
  sourceEl.focus({ preventScroll: true });
  sourceEl.setSelectionRange(start, whole ? (end < 0 ? sourceEl.value.length : end) : start);
  $('#highlight').children[line - 1]?.scrollIntoView({ block: 'center', inline: 'nearest' });
}

function renderText() {
  const value = text ?? toText(state);
  if (sourceEl.value !== value) sourceEl.value = value;
  const parsed = readText();
  applyColors(parsed.theme);

  const bad = new Set(parsed.problems.map((problem) => problem.line));
  $('#gutter').replaceChildren(...parsed.lines.map((_, i) => h('div', { class: bad.has(i + 1) ? 'bad' : null }, String(i + 1))));
  $('#highlight').replaceChildren(...parsed.lines.map(({ kind, head, tail }) =>
    h('div', { class: `hl-${kind}` }, h('span', { class: 'hl-head' }, head), h('span', { class: 'hl-tail' }, tail))));

  const count = parsed.groups.reduce((sum, group) => sum + group.links.length, 0);
  const icons = new Map(state.groups.flatMap((group) => group.links).map((link) => [link.url, link.iconUrl]));
  fill($('#result'),
    parsed.problems.length > 0 && h('section', { class: 'problems' },
      h('h2', {}, 'Fix these to save or go back to groups'),
      parsed.problems.map(({ line, why }) => button(`Line ${line}: ${why}`, () => goToLine(line), { class: 'danger' })),
      button('Discard text changes', discardText, { class: 'outline' })),
    h('h2', {}, parsed.content.title || 'No title'),
    h('p', { class: 'muted' }, `${count === 1 ? '1 link' : `${count} links`} in ${parsed.groups.length === 1 ? '1 group' : `${parsed.groups.length} groups`}`),
    parsed.groups.map((group) => h('section', {},
      h('h3', {}, group.name || 'No name'),
      h('div', { class: 'links' }, group.links.map((link) => button('', () => goToLine(link.line))).map((el, i) => {
        const link = { ...group.links[i], iconUrl: icons.get(group.links[i].url) };
        el.append(iconNode(link, 24), h('span', { class: 'cut' }, link.name));
        return el;
      })))));

  $('#mode-groups').disabled = parsed.problems.length > 0;
  updateSave();
}

sourceEl.addEventListener('input', () => {
  if (text == null) dirtyBeforeText = dirty;
  text = sourceEl.value;
  markDirty();
  renderText();
});

function discardText() {
  text = null;
  dirty = dirtyBeforeText;
  revision++;
  if (dirty) saveDraft(); else dropDraft();
  if (!conflict) setStatus(dirty ? 'Unsaved changes' : 'Everything is saved');
  renderText();
}

$('#mode-text').addEventListener('click', () => {
  if (mode === 'text' || !state) return;
  mode = 'text';
  text = null;
  undoGroups = null;
  render();
  // Start where you were: the selected link, else its group.
  const group = sel.page ? null : readText().groups[sel.g];
  if (group) goToLine(group.links[sel.l]?.line ?? group.line, false);
});

$('#mode-groups').addEventListener('click', () => {
  if (mode === 'groups' || !state) return;
  const parsed = readText();
  if (parsed.problems.length) return;
  const line = sourceEl.value.slice(0, sourceEl.selectionStart).split('\n').length;
  if (text != null) applyText(parsed);
  mode = 'groups';
  text = null;
  if (dirty) saveDraft();
  const at = parsed.groups.findLastIndex((group) => group.line <= line);
  sel = { page: null, g: Math.max(at, 0), l: null };
  setPane('main');
  render();
});

/* ---- render ------------------------------------------------------------- */

function renderGroupsView() {
  clampSelection();
  applyColors(state.theme);
  applyCursor();
  renderNav();
  renderMain();
  renderEditor();
  updateSave();
}

function render() {
  document.body.dataset.mode = mode;
  $('#groups-view').hidden = mode !== 'groups';
  $('#text-view').hidden = mode !== 'text';
  $('#mode-groups').setAttribute('aria-pressed', String(mode === 'groups'));
  $('#mode-text').setAttribute('aria-pressed', String(mode === 'text'));
  if (mode === 'text') {
    fill(mainEl); // stops a running theme preview
    renderText();
  } else {
    $('#mode-groups').disabled = false;
    renderGroupsView();
  }
}

/* ---- load / save -------------------------------------------------------- */

async function fetchState() {
  const res = await api('GET', '/api/state');
  if (!res.ok) { setStatus(`Could not load: ${await errorText(res)}`, 'error'); return null; }
  const tag = res.headers.get('ETag');
  if (!tag) {
    // Without it every save would send If-Match: null and fail as a conflict.
    setStatus('No ETag on /api/state (stripped by a proxy?). Saving will not work', 'error');
  }
  const body = await res.json();
  // Go writes empty lists as null.
  body.groups = (body.groups ?? []).map((group) => ({ ...group, links: group.links ?? [] }));
  return { etag: tag, state: body };
}

async function fetchList(url) {
  try {
    const res = await api('GET', url);
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/* Replace the page with the server's copy, dropping local edits. */
async function load() {
  const latest = await fetchState();
  if (!latest) return;
  ({ etag, state } = latest);
  dirty = false;
  text = null;
  undoGroups = null;
  dropDraft();
  clearConflict();
  render();
  if (etag) setStatus('Everything is saved');
}

/* First load: offer back unsaved edits from before a reload or crash. The
   draft keeps the ETag it was based on, so a save still detects conflicts. */
async function start() {
  [themes, cursors] = await Promise.all([fetchList('/api/themes'), fetchList('/api/cursors')]);
  const draft = takeDraft();
  if (!draft || !window.confirm('Restore the unsaved edits from your last visit to this tab?')) {
    await load();
    return;
  }
  ({ etag, state } = draft);
  if (draft.text != null) {
    mode = 'text';
    text = draft.text;
    dirtyBeforeText = true; // unknown, so assume there were other edits too
  }
  markDirty();
  render();
  setStatus('Restored unsaved edits');
}

/* iconUrl is computed by the server; drop it so the saved file stays clean. */
function toPayload() {
  return {
    ...state,
    groups: state.groups.map((group) => ({
      name: group.name,
      links: group.links.map(({ name, url, icon }) => (icon ? { name, url, icon } : { name, url }))
    }))
  };
}

async function save() {
  if (saving) return;
  if (mode === 'text' && text != null) {
    const parsed = readText();
    if (parsed.problems.length) return;
    applyText(parsed);
  }
  const savedRevision = revision;
  saving = true;
  updateSave();
  setStatus('Saving…');
  try {
    const res = await api('PUT', '/api/state', {
      body: JSON.stringify(toPayload()),
      headers: { 'Content-Type': 'application/json', 'If-Match': etag ?? '' }
    });
    if (res.status === 412) {
      showConflict('Changed elsewhere (another tab?). Your edits are still here.');
      return;
    }
    if (!res.ok) {
      setStatus(`Save failed: ${await errorText(res)}`, 'error');
      return;
    }
    etag = (await res.json()).etag;
    clearConflict();
    if (revision === savedRevision) {
      dirty = false;
      dirtyBeforeText = false;
      undoGroups = null;
      dropDraft();
      setStatus('Saved');
    } else {
      saveDraft(); // typed while saving: still unsaved, now based on the new ETag
      setStatus('Unsaved changes');
    }
  } catch {
    setStatus('Save failed: could not reach the server. Your edits are still here', 'error');
  } finally {
    saving = false;
    updateSave();
  }
}

saveBtn.addEventListener('click', save);

/* Take the latest ETag, keep our state, save again: last writer wins, on purpose. */
$('#overwrite').addEventListener('click', async () => {
  if (textProblems().length) { setStatus('Fix the marked lines first', 'error'); return; }
  const latest = await fetchState();
  if (!latest) return;
  etag = latest.etag;
  await save();
});

$('#discard').addEventListener('click', () => {
  if (window.confirm('Throw away your edits and load the latest saved version?')) load();
});

/* Coming back to the tab: has someone saved since we loaded? */
let checking = false;
async function recheck() {
  if (document.visibilityState !== 'visible' || checking || saving || conflict || !state) return;
  checking = true;
  const seen = etag;
  try {
    const latest = await fetchState();
    // etag moved: a save of our own overlapped this check, so it proves nothing.
    if (saving || etag !== seen || !latest?.etag || sameTag(latest.etag, etag)) return;
    if (!dirty) {
      ({ etag, state } = latest);
      text = null;
      render();
      setStatus('Updated with changes saved elsewhere');
    } else {
      showConflict('Changed elsewhere while you were editing. Your edits are still here.');
    }
  } catch { /* offline: the next save reports it */ } finally {
    checking = false;
  }
}
document.addEventListener('visibilitychange', recheck);
window.addEventListener('focus', recheck);

start();
