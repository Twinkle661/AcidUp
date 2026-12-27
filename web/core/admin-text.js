/*
  AcidUp admin — plain-text form of state.json
  ---------------------------------------------------------------------------
  Pure functions, no DOM. The text exists only in the browser: the server still
  stores and validates state.json, and never sees this format.

    theme: citrus-press
    pointer: system                               ("theme", or a pointer's id)
    title: Welcome, Master
    …
                                                  (blank lines are ignored)
    # Group name
    Link name  https://example.com/
    Link name  https://example.com/  icon=/icons/abc.png

  A link name that would read as something else (it starts with "#" or "\")
  is written with a "\" in front.

  parseText() never guesses: a line it cannot place becomes a problem with a
  line number, and the page refuses to save or leave text mode until it is
  fixed. So nothing is dropped silently.
*/

/* text key → key in state.content, in the order they are written */
const PAGE_KEYS = {
  tab: 'pageTitle',
  brand: 'brandJp',
  tagline: 'brandEn',
  above: 'eyebrow',
  title: 'title',
  below: 'meta',
  links: 'dockTitle'
};

const oneLine = (value) => String(value ?? '').replace(/\s*[\r\n]+\s*/g, ' ');
const escapeName = (name) => (/^[#\\]/.test(name) ? `\\${name}` : name);
const unescapeName = (name) => (/^\\[#\\]/.test(name) ? name.slice(1) : name);

const linkLine = (link) =>
  `${escapeName(oneLine(link.name).trim())}  ${link.url}${link.icon ? `  icon=${link.icon}` : ''}`;

export function toText(state) {
  const lines = [`theme: ${state.theme}`, `pointer: ${state.cursor || 'system'}`];
  for (const [key, field] of Object.entries(PAGE_KEYS)) lines.push(`${key}: ${oneLine(state.content[field])}`);
  for (const group of state.groups) {
    lines.push('', `# ${oneLine(group.name)}`, ...group.links.map(linkLine));
  }
  return lines.join('\n');
}

/*
  Returns { theme, cursor, content, groups, lines, problems }.
  - groups[i].line and links[j].line are 1-based line numbers.
  - lines[i] = { kind, head, tail } splits each line for colouring.
  - problems = [{ line, why }].
  `themeIds` may be null when the theme list could not be loaded; the theme
  name is then left for the server to check. `cursors` works the same way. No
  pointer line means the system pointer.
*/
export function parseText(text, themeIds = null, cursors = null) {
  const content = Object.fromEntries(Object.values(PAGE_KEYS).map((field) => [field, '']));
  const out = { theme: '', cursor: 'system', content, groups: [], lines: [], problems: [] };
  const seenKeys = new Set();

  text.split('\n').forEach((raw, index) => {
    const line = index + 1;
    const bad = (why) => {
      out.problems.push({ line, why });
      out.lines.push({ kind: 'bad', head: raw, tail: '' });
    };
    const ok = (kind, head = raw, tail = '') => out.lines.push({ kind, head, tail });

    if (!raw.trim()) return ok('blank');

    const group = /^#\s*(.*?)\s*$/.exec(raw);
    if (group) {
      const name = group[1];
      const twin = out.groups.some((g) => g.name === name);
      out.groups.push({ name, links: [], line });
      if (!name) return bad('give the group a name after the #');
      if (twin) return bad(`another group is already called ${name}`);
      return ok('group');
    }

    const current = out.groups.at(-1);
    if (!current) {
      const pair = /^(\w+):[ \t]?(.*)$/.exec(raw);
      const key = pair?.[1];
      if (!pair || (key !== 'theme' && key !== 'pointer' && !Object.hasOwn(PAGE_KEYS, key))) {
        return bad('start a group with “# Name” before listing links');
      }
      if (seenKeys.has(key)) return bad(`${key} is already set above`);
      seenKeys.add(key);
      if (key === 'theme') {
        out.theme = pair[2].trim();
        if (!out.theme || (themeIds && !themeIds.includes(out.theme))) {
          return bad(themeIds ? `use one of these themes: ${themeIds.join(', ')}` : 'name a theme');
        }
      } else if (key === 'pointer') {
        out.cursor = pair[2].trim();
        if (!out.cursor || (cursors && !cursors.includes(out.cursor))) {
          return bad(cursors ? `use one of these pointers: ${cursors.join(', ')}` : 'name a pointer, or write system');
        }
      } else {
        content[PAGE_KEYS[key]] = pair[2];
      }
      return ok('page', `${key}:`, raw.slice(key.length + 1));
    }

    const link = /^(.*?)(\s*)(https?:\/\/[^\s/]\S*)(?:\s+icon=(\S+))?\s*$/i.exec(raw);
    if (!link) return bad('write a name, then an address starting with http:// or https://');
    const name = unescapeName(link[1].trim());
    if (!name) return bad('put a name before the address');
    current.links.push({ name, url: link[3], ...(link[4] ? { icon: link[4] } : {}), line });
    return ok('link', link[1], raw.slice(link[1].length));
  });

  if (!seenKeys.has('theme')) out.problems.unshift({ line: 1, why: 'add a “theme: name” line at the top' });
  return out;
}
