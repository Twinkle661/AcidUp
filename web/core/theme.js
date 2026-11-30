/*
  Theme background loader
  ---------------------------------------------------------------------------
  The server writes the active theme's module URL and params onto canvas#scene.
  The module must export:

    mount(canvas, ctx)   ctx = { params, baseUrl }

  baseUrl is the theme directory (ends with "/"), for loading the theme's
  own assets. Nothing else is required: switching theme reloads the page, so
  there is no unmount/dispose contract.

  If the module fails, the page falls back to the plain background colour and
  the dock keeps working.
*/

const canvas = document.getElementById('scene');
const moduleUrl = canvas?.dataset.module;

async function bootBackground() {
  if (!moduleUrl) return;

  let params = {};
  try { params = JSON.parse(canvas.dataset.params || '{}'); }
  catch (error) { console.warn('theme: params are not valid JSON; using {}', error); }

  try {
    const mod = await import(moduleUrl);
    if (typeof mod.mount !== 'function') throw new Error(`${moduleUrl} does not export mount()`);
    await mod.mount(canvas, { params, baseUrl: new URL('./', new URL(moduleUrl, location.href)).href });
  } catch (error) {
    document.documentElement.classList.add('no-background');
    console.warn('theme: background failed; continuing without it.', error);
  }
}

bootBackground();
