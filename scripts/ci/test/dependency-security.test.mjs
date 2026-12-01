import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('build tool lockfiles exclude minimatch versions affected by globparts amplification', () => {
  for (const file of ['package-lock.json', 'electron/package-lock.json', 'phonegap/package-lock.json']) {
    const lock = JSON.parse(fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'));
    for (const [name, pkg] of Object.entries(lock.packages)) {
      if (name.endsWith('/minimatch')) {
        const [major, minor, patch] = pkg.version.split('.').map(Number);
        assert.ok(major < 7 || major > 11 || major === 11 && (minor > 0 || patch >= 1), `${file}: ${name}@${pkg.version} is affected by GHSA-g3hv-75wg-m249`);
      }
    }
  }
});

test('Cordova iOS does not retain the vulnerable legacy uuid dependency', () => {
  const lock = JSON.parse(fs.readFileSync(new URL('../../../phonegap/package-lock.json', import.meta.url), 'utf8'));
  for (const [name, pkg] of Object.entries(lock.packages)) {
    if (!name.endsWith('/uuid')) continue;
    const [major, minor, patch] = pkg.version.split('.').map(Number);
    assert.ok(major > 11 || major === 11 && (minor > 1 || minor === 1 && patch >= 1), `${name}@${pkg.version} is affected by GHSA-w5hq-g745-h8pq`);
  }
});

test('production bundles reject legacy elliptic crypto implementations, not just direct imports', async t => {
  const previous = { ...process.env };
  t.after(() => { process.env = previous; });
  process.env.VITE_SITE_URL = 'https://midoriwallet.com/wallet/';
  process.env.VITE_API_ORIGIN = 'https://midoriwallet.com';
  const { default: configure } = await import('../../../web/vite.config.js');
  const config = configure({ mode: 'production', command: 'build' });
  const policy = config.plugins.find(plugin => plugin.name === 'midori-crypto-polyfill-policy');
  assert.ok(policy, 'The browser build must enforce the crypto polyfill policy');
  for (const file of ['/src/web/node_modules/elliptic/lib/elliptic/ec/index.js', 'C:\\src\\node_modules\\crypto-browserify\\index.js']) {
    assert.throws(() => policy.generateBundle({}, { 'main.js': { type: 'chunk', modules: { [file]: { renderedLength: 10 } } } }), /Legacy crypto polyfill/);
    assert.doesNotThrow(() => policy.generateBundle({}, { 'main.js': { type: 'chunk', modules: { [file]: { renderedLength: 0 } } } }));
  }
  assert.doesNotThrow(() => policy.generateBundle({}, { 'main.js': { type: 'chunk', modules: { '/src/node_modules/@noble/curves/secp256k1.js': { renderedLength: 10 } } } }));
});
