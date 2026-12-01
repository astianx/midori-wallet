import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../app.js';
import { loadConfig } from '../lib/config.js';

test('production fiat keeps the selector recognized by published v1.0.7 clients', async t => {
  const config = {
    ...loadConfig({ DATABASE_URL: 'postgresql://unused:unused@127.0.0.1/unused', MIDORI_PUBLIC_ORIGIN: 'http://localhost:5173' }),
    changellyFiatEnabled: true,
    changellyFiatEnvironment: 'PRODUCTION',
    transakEnabled: true,
    transakEnvironment: 'STAGING',
  };
  const server = createServer(createApp({ db: {}, config }));
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/config`);
  assert.equal(response.status, 200);
  const { capabilities } = await response.json();
  // Released Buy/Sell views select the fiat panel only for this exact value.
  assert.equal(capabilities.rampProvider, 'changelly');
  assert.equal(capabilities.ramp, true);
});
