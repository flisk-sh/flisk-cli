import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';

// The shared Flisk bar (65px, https://flisk.si/assets/bar.js) puts itself first in the page. The header is placed from the top of the
// page, so without a rule of its own the bar covers it and a visitor sees no header at all.
test('the header of the front page stands under the shared bar, not behind it', async () => {
  const html = await (await worker.fetch(new Request('https://build.flisk.si/', { headers: { accept: 'text/html' } }), {}, { waitUntil() {} })).text();
  assert.match(html, /assets\/bar\.js/);
  assert.match(html, /\nheader\{position:absolute;/);
  const top = Number(/\nflisk-bar~header\{top:(\d+)px\}/.exec(html)?.[1]);
  assert.ok(top > 65, `the header starts at ${top}px`);
});
