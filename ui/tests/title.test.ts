import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pageTitle } from '../src/title.ts';

test('only sample mode is called an offline demo in the page title', () => {
  assert.equal(pageTitle('demo'), 'My Rivian Data · Offline demo');
  assert.equal(pageTitle('live'), 'My Rivian Data');
});

test('the page itself carries a note for browsers too old to run the interface', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const note = page.match(/<div id="root">\s*<div class="startup-note">([^]*?)<\/div>\s*<\/div>/)?.[1] ?? '';
  assert.match(note, /My Rivian Data has not started/);
  assert.match(note, /browser or Android System WebView is probably too old/);
  // The content security policy allows neither inline scripts nor inline styles.
  assert.doesNotMatch(page, /\sstyle=|<style|<script(?![^>]*\ssrc=)|\son\w+=/);
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.startup-note\{visibility:hidden;[^}]*animation:startup-note 1ms 10s forwards\}/);
});

test('the page names no mode before the interface knows it', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(page.match(/<title>([^<]*)<\/title>/)?.[1], 'My Rivian Data');
  assert.doesNotMatch(page, /demo|sample|synthetic|offline|\blive\b/i);
});
