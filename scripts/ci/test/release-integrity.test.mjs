import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import * as policy from '../plan.mjs';
import { collectArtifacts } from '../artifacts.mjs';
import { planReleaseAssets } from '../release.mjs';
import { verifyManifest } from '../../../packages/update-core/index.js';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midori-release-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (name, content) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };
  for (const directory of ['.', 'electron', 'server', 'web', 'phonegap']) {
    write(`${directory}/package.json`, JSON.stringify({ version: '1.0.6' }));
    write(`${directory}/package-lock.json`, JSON.stringify({ version: '1.0.6', packages: { '': { version: '1.0.6' } } }));
  }
  return { root, write };
}

test('release versions and lockfiles stay synchronized and match the tag', t => {
  const f = fixture(t);
  assert.equal(policy.checkReleaseVersions({ root: f.root, ref: 'refs/tags/v1.0.6' }), '1.0.6');
  assert.equal(policy.checkReleaseVersions({ root: f.root, ref: 'refs/tags/v1.0.6-beta.1' }), '1.0.6');
  assert.throws(() => policy.checkReleaseVersions({ root: f.root, ref: 'refs/tags/v1.0.7' }), /does not match/);
  for (const file of ['electron/package.json', 'server/package-lock.json', 'web/package-lock.json']) {
    const original = fs.readFileSync(path.join(f.root, file), 'utf8');
    f.write(file, original.replace('1.0.6', '1.0.4'));
    assert.throws(() => policy.checkReleaseVersions({ root: f.root }), /version mismatch/);
    f.write(file, original);
  }
  f.write('phonegap/package-lock.json', JSON.stringify({ version: '1.0.6', packages: { '': { version: '1.0.4' } } }));
  assert.throws(() => policy.checkReleaseVersions({ root: f.root }), /version mismatch/);
});

test('the repository release packages are synchronized', () => {
  assert.match(policy.checkReleaseVersions(), /^\d+\.\d+\.\d+$/);
});

test('Android version codes preserve the historical version range and allow store rebuilds', () => {
  const template = fs.readFileSync(new URL('../../../phonegap/config.xml.template', import.meta.url), 'utf8');
  const widget = template.match(/<widget\b([^>]*)>/)?.[1];
  assert.ok(widget, 'Cordova widget configuration must exist');
  assert.match(widget, /\bversion="{{version}}"/);
  const version = JSON.parse(fs.readFileSync(new URL('../../../phonegap/package.json', import.meta.url))).version;
  const [major, minor, patch] = version.split('.').map(Number);
  const base = (major * 10000 + minor * 100 + patch) * 10;
  const code = Number(widget.match(/\bandroid-versionCode="(\d+)"/)?.[1]);
  // The final digit is a store rebuild revision, not part of versionName.
  assert.ok(Number.isSafeInteger(code) && code >= base && code <= base + 9, 'Android code must stay in the app version range');
  assert.ok(code > 100060, 'Release numbering must advance beyond the historical 1.0.6 APK');
});

test('the confirmed Android store rebuild keeps versionName 1.0.7 and advances code 100070 to 100071', () => {
  const version = JSON.parse(fs.readFileSync(new URL('../../../phonegap/package.json', import.meta.url))).version;
  const template = fs.readFileSync(new URL('../../../phonegap/config.xml.template', import.meta.url), 'utf8');
  assert.equal(version, '1.0.7');
  assert.equal(Number(template.match(/\bandroid-versionCode="(\d+)"/)?.[1]), 100071);
});

test('web build metadata uses the package version and preserves native version overrides', async t => {
  const previous = { ...process.env };
  t.after(() => { process.env = previous; });
  process.env.VITE_SITE_URL = 'https://midoriwallet.com/wallet/';
  process.env.VITE_API_ORIGIN = 'https://midoriwallet.com';
  delete process.env.VITE_VERSION;
  const { default: configure } = await import('../../../web/vite.config.js');
  const web = configure({ mode: 'production', command: 'build' });
  const version = JSON.parse(fs.readFileSync(new URL('../../../web/package.json', import.meta.url))).version;
  assert.equal(JSON.parse(web.define['import.meta.env.VITE_VERSION']), version);
  const emitted = [];
  web.plugins.find(plugin => plugin.name === 'midori-build-info').generateBundle.call({ emitFile: file => emitted.push(file) });
  assert.equal(JSON.parse(emitted[0].source).version, version);
  process.env.VITE_BUILD_TYPE = 'electron';
  process.env.VITE_VERSION = '2.3.4';
  const native = configure({ mode: 'production', command: 'build' });
  assert.equal(JSON.parse(native.define['import.meta.env.VITE_VERSION']), '2.3.4');
});

test('desktop collection produces safe update URLs without renaming Squirrel packages', async t => {
  const f = fixture(t);
  f.write('electron/out/make/squirrel.windows/x64/Midori Wallet Setup.exe', 'installer');
  f.write('electron/out/make/squirrel.windows/x64/midori_wallet-1.0.6-full.nupkg', 'package');
  f.write('electron/out/make/squirrel.windows/x64/RELEASES', 'midori_wallet-1.0.6-full.nupkg');
  f.write('electron/out/make/zip/win32/x64/Midori Wallet-win32-x64-1.0.6.zip', 'zip');
  const manifest = await collectArtifacts('desktop', { root: f.root, platform: 'win32', env: { MIDORI_BUILD_PROFILE: 'release' } });
  assert.equal(manifest.complete, true);
  assert.ok(manifest.files.every(file => /^[a-zA-Z0-9._-]+$/.test(path.basename(file.path))));
  assert.equal(fs.readFileSync(path.join(f.root, 'artifacts/desktop/squirrel.windows/x64/RELEASES'), 'utf8'), 'midori_wallet-1.0.6-full.nupkg');
  const plan = planReleaseAssets([...manifest.files.map(file => file.path), 'android/app.apk', 'android/app.aab', 'mac/app.dmg', 'linux/app.deb']);
  assert.ok(plan.manifestAssets.find(asset => asset.platform === 'win32').file.endsWith('/Midori-Wallet-Setup.exe'));
  f.write('electron/out/make/squirrel.windows/x64/Midori-Wallet-Setup.exe', 'conflicting installer');
  await assert.rejects(collectArtifacts('desktop', { root: f.root, platform: 'win32', env: {} }), /Duplicate artifact name/);
});

test('release uploads reject conflicting basenames before gh can overwrite an asset', () => {
  assert.throws(() => planReleaseAssets([
    'android/app.apk', 'android/app.aab', 'mac/app.dmg', 'linux/app.deb', 'windows/Midori Wallet Setup.exe',
    'linux/client.zip', 'mac/client.zip',
  ]), /Duplicate release asset name/);
});

test('signed release manifests round-trip through the client and reject a mismatched public key', async t => {
  const f = fixture(t);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const key = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64url');
  const file = f.write('Midori-Wallet-Setup.exe', 'installer');
  const out = path.join(f.root, 'signed');
  fs.mkdirSync(out);
  const args = ['scripts/sign-update-manifest.mjs', '--tag', 'v1.0.6', '--channel', 'stable', '--out', out, '--asset', `platform=win32,arch=x64,file=${file}`];
  const env = { ...process.env, UPDATE_SIGNING_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), MIDORI_UPDATE_PUBLIC_KEY: key };
  const result = spawnSync(process.execPath, args, { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const bytes = fs.readFileSync(path.join(out, 'midori-updates-stable.json'));
  const signature = fs.readFileSync(path.join(out, 'midori-updates-stable.json.sig'), 'utf8');
  assert.equal(verifyManifest(bytes, signature, { channel: 'stable', publicKey: key }, 'v1.0.6')[0].platform, 'win32');
  const wrongKey = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64url');
  assert.notEqual(spawnSync(process.execPath, args, { env: { ...env, MIDORI_UPDATE_PUBLIC_KEY: wrongKey }, encoding: 'utf8' }).status, 0);
  const unsafe = f.write('Midori Wallet Setup.exe', 'installer');
  assert.notEqual(spawnSync(process.execPath, [...args.slice(0, -1), `platform=win32,arch=x64,file=${unsafe}`], { env, encoding: 'utf8' }).status, 0);
});
