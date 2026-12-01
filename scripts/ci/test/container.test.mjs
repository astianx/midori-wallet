import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the production image includes the shared checkout policy used by the API and web build', () => {
  const ignore = readFileSync(new URL('../../../container/.containerignore', import.meta.url), 'utf8');
  assert.match(ignore, /^!config\/ramp-checkout\.js$/m);
});

test('private platform environment files cannot override production image build configuration', () => {
  const ignore = readFileSync(new URL('../../../container/.containerignore', import.meta.url), 'utf8');
  assert.match(ignore, /^\*\*\/\.env$/m);
  assert.match(ignore, /^\*\*\/\.env\.\*$/m);
});
