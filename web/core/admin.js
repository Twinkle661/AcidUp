/*
  AcidUp admin
  ---------------------------------------------------------------------------
  The whole page edits one in-memory copy of state.json and writes it back
  with PUT /api/state. The ETag from the last GET/PUT goes in If-Match, so a
  save made from another tab is detected (412) instead of silently overwritten.

  Auth: every request goes through api(). A 401 calls onUnauthorized(). With
  HTTP Basic the browser already prompted when /admin loaded, so the hook only
  reports. A future cookie login would redirect to its login page here.
*/

let state = null;
let etag = null;
let dirty = false;

const $ = (selector, root = document) => root.querySelector(selector);
const statusEl = $('#status');
const saveBtn = $('#save');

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

function setStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.className = kind;
}

function markDirty() {
  dirty = true;
  saveBtn.disabled = false;
  setStatus('Unsaved changes');
}

window.addEventListener('beforeunload', (event) => {
  if (dirty) event.preventDefault();
});

/* ---- content fields ----------------------------------------------------- */

const CONTENT_FIELDS = [
  ['pageTitle', 'Browser tab title'],
  ['brandJp', 'Brand (large)'],
  ['brandEn', 'Brand (small)'],
  ['eyebrow', 'Eyebrow'],
  ['title', 'Title'],
  ['meta', 'Meta line'],
  ['dockTitle', 'Dock title']
];

function renderContent() {
  const root = $('#content');
  root.replaceChildren(...CONTENT_FIELDS.map(([key, label]) => {
    const wrap = document.createElement('label');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = state.content[key] ?? '';
    input.addEventListener('input', () => { state.content[key] = input.value; markDirty(); });
    wrap.append(span, input);
    return wrap;
  }));
}

/* ---- themes ------------------------------------------------------------- */

async function renderThemes() {
  const res = await api('GET', '/api/themes');
  const themes = res.ok ? await res.json() : [];
  const select = $('#theme');
  select.replaceChildren(...themes.map((theme) => {
    const option = document.createElement('option');
    option.value = theme.id;
    option.textContent = `${theme.name}${theme.builtin ? '' : ' (data)'} — ${theme.id}`;
    return option;
  }));
  select.value = state.theme;
  select.onchange = () => { state.theme = select.value; markDirty(); };
}

/* ---- groups & links ----------------------------------------------------- */

function move(list, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= list.length) return false;
  [list[index], list[to]] = [list[to], list[index]];
  return true;
}

/*
  Sorting. Intl.Collator rather than < so case, accents and digits behave
  ("Item 2" before "Item 10", "éclair" next to "eclair"); CJK names get the
  browser locale's collation. A link without a name sorts by its URL host.
  Array.prototype.sort is stable, so equal keys keep their current order.
*/
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function linkKey(link) {
  if (link.name?.trim()) return link.name.trim();
  try { return new URL(link.url).hostname.replace(/^www\./, ''); }
  catch { return link.url || ''; }
}

const byKey = (key) => (a, b) => collator.compare(key(a), key(b));

function isSorted(list, cmp) {
  return list.every((item, i) => i === 0 || cmp(list[i - 1], item) <= 0);
}

/* Sorts A→Z; if the list is already A→Z, reverses to Z→A. Returns whether anything moved. */
function sortToggle(list, key) {
  const asc = byKey(key);
  const before = list.slice();
  if (isSorted(list, asc)) list.sort((a, b) => asc(b, a));
  else list.sort(asc);
  return list.some((item, i) => item !== before[i]);
}

function iconPreview(link) {
  if (link.icon) return link.icon;
  return link.iconUrl || '';
}

function renderGroups() {
  const root = $('#groups');
  const groupTpl = $('#group-tpl');
  const linkTpl = $('#link-tpl');

  root.replaceChildren(...state.groups.map((group, gi) => {
    const node = groupTpl.content.firstElementChild.cloneNode(true);
    const nameInput = $('.group-name', node);
    nameInput.value = group.name;
    nameInput.addEventListener('input', () => { group.name = nameInput.value; markDirty(); });
    nameInput.addEventListener('change', renderGroups); // refresh "move to" menus

    node.addEventListener('click', (event) => {
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (!act || event.target.closest('.link')) return;
      if (act === 'group-sort' && sortToggle(group.links, linkKey)) { markDirty(); renderGroups(); }
      if (act === 'group-up' && move(state.groups, gi, -1)) { markDirty(); renderGroups(); }
      if (act === 'group-down' && move(state.groups, gi, 1)) { markDirty(); renderGroups(); }
      if (act === 'group-del' && confirmDelete(`group "${group.name}" and its ${group.links.length} link(s)`)) {
        state.groups.splice(gi, 1); markDirty(); renderGroups();
      }
      if (act === 'link-add') {
        group.links.push({ name: '', url: 'https://' }); markDirty(); renderGroups();
        const inputs = root.querySelectorAll('.group')[gi].querySelectorAll('.link-name');
        inputs[inputs.length - 1]?.focus();
      }
    });

    $('.links', node).replaceChildren(...group.links.map((link, li) => renderLink(linkTpl, group, gi, link, li)));
    return node;
  }));
}

function renderLink(tpl, group, gi, link, li) {
  const node = tpl.content.firstElementChild.cloneNode(true);
  const preview = $('.icon-preview', node);
  const showPreview = () => {
    const src = iconPreview(link);
    preview.hidden = !src;
    if (src) preview.src = src;
  };
  showPreview();
  preview.addEventListener('error', () => { preview.hidden = true; });

  const bind = (selector, key, after) => {
    const input = $(selector, node);
    input.value = link[key] ?? '';
    input.addEventListener('input', () => { link[key] = input.value; markDirty(); after?.(); });
  };
  bind('.link-name', 'name');
  bind('.link-url', 'url');
  bind('.link-icon', 'icon', showPreview);

  $('input[type=file]', node).addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setStatus('Uploading icon…');
    const res = await api('POST', '/api/icons', { body: form });
    if (!res.ok) { setStatus(`Upload failed: ${await errorText(res)}`, 'error'); return; }
    link.icon = (await res.json()).path;
    $('.link-icon', node).value = link.icon;
    showPreview();
    markDirty();
  });

  const moveSelect = $('.link-move', node);
  const here = document.createElement('option');
  here.value = '';
  here.textContent = 'Move to…';
  moveSelect.append(here, ...state.groups.map((g, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = g.name || `(group ${index + 1})`;
    option.disabled = index === gi;
    return option;
  }));
  moveSelect.addEventListener('change', () => {
    if (moveSelect.value === '') return;
    const [moved] = group.links.splice(li, 1);
    state.groups[Number(moveSelect.value)].links.push(moved);
    markDirty();
    renderGroups();
  });

  node.addEventListener('click', (event) => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'link-up' && move(group.links, li, -1)) { markDirty(); renderGroups(); }
    if (act === 'link-down' && move(group.links, li, 1)) { markDirty(); renderGroups(); }
    if (act === 'link-del' && confirmDelete(`link "${link.name || link.url}"`)) {
      group.links.splice(li, 1); markDirty(); renderGroups();
    }
  });
  return node;
}

function confirmDelete(what) {
  return window.confirm(`Delete ${what}? Until you save, reloading the page undoes this.`);
}

/* Always A→Z (no toggle): with several groups a mixed "reverse" would be confusing. */
$('#sort-all').addEventListener('click', () => {
  const asc = byKey(linkKey);
  let changed = false;
  for (const group of state.groups) {
    const before = group.links.slice();
    group.links.sort(asc);
    changed ||= group.links.some((link, i) => link !== before[i]);
  }
  if (changed) { markDirty(); renderGroups(); }
  else setStatus('Already sorted');
});

$('#sort-groups').addEventListener('click', () => {
  if (sortToggle(state.groups, (g) => g.name || '')) { markDirty(); renderGroups(); }
});

$('#add-group').addEventListener('click', () => {
  state.groups.push({ name: `New ${state.groups.length + 1}`, links: [] });
  markDirty();
  renderGroups();
  [...document.querySelectorAll('.group-name')].at(-1)?.select();
});

/* ---- load / save -------------------------------------------------------- */

async function load() {
  const res = await api('GET', '/api/state');
  if (!res.ok) { setStatus(`Could not load: ${await errorText(res)}`, 'error'); return; }
  etag = res.headers.get('ETag');
  state = await res.json();
  dirty = false;
  saveBtn.disabled = true;
  renderContent();
  await renderThemes();
  renderGroups();
  setStatus('Loaded');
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

saveBtn.addEventListener('click', async () => {
  saveBtn.disabled = true;
  setStatus('Saving…');
  const res = await api('PUT', '/api/state', {
    body: JSON.stringify(toPayload()),
    headers: { 'Content-Type': 'application/json', 'If-Match': etag }
  });
  if (res.status === 412) {
    setStatus('Changed elsewhere (another tab?). Reload and redo your edits; unsaved changes here will be lost', 'error');
    saveBtn.disabled = false;
    return;
  }
  if (!res.ok) {
    setStatus(`Save failed: ${await errorText(res)}`, 'error');
    saveBtn.disabled = false;
    return;
  }
  etag = (await res.json()).etag;
  dirty = false;
  setStatus('Saved ✓ Reload the start page to see it', 'ok');
});

load();
