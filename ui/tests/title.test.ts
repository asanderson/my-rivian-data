import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pageTitle } from '../src/title.ts';

test('only sample mode is called an offline demo in the page title', () => {
  assert.equal(pageTitle('demo'), 'My Rivian Data · Offline demo');
  assert.equal(pageTitle('live'), 'My Rivian Data');
});

test('the page names no mode before the interface knows it', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(page.match(/<title>([^<]*)<\/title>/)?.[1], 'My Rivian Data');
  assert.doesNotMatch(page, /demo|sample|synthetic|offline|\blive\b/i);
});
