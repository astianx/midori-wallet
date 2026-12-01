import { evmPaymentService } from './lib/evm-payments.js';
import { evmGateway } from './lib/evm.js';
import { evmNetworks } from '../config/stablecoin-networks.js';
import express from 'express';
import { captureServerError } from './lib/sentry.js';
import githubUpdates from './lib/github.js';
import { randomUUID } from 'node:crypto';
import { ApiError, exactKeys, notFound, requireValue } from './lib/errors.js';
import { uuidPattern } from './lib/crypto.js';
import { checkSchema } from './lib/migrations.js';
import { authenticate, enrollDevice, limitUnauthenticated, revokeDevice } from './lib/auth.js';
import { account, activePrincipal, catalog, limitAttempts } from './lib/repositories.js';
import { walletService } from './lib/wallets.js';
import { webauthnService } from './lib/webauthn.js';
import { readBlob, writeBlob } from './lib/storage.js';
import { readBalances } from './lib/balances.js';
import { history } from './lib/history.js';
import { paymentService } from './lib/payments.js';
import { chainRpc } from './lib/chain-rpc.js';
import { ownTag, tagOptions, registerTag, resolveTag, verifyTagRegistration, verifyTagSnapshot } from './lib/tags.js';
import { bitcoinGateway, registerBitcoin, broadcastBitcoin } from './lib/bitcoin.js';
import { registerSpark } from './lib/spark.js';
import { rampMarketplace } from './lib/ramp-marketplace.js';
import { rampClientIp } from './lib/ramp-client-ip.js';
import { referralNotifications, markReferralsSeen, referralTag, referralSummary, importContacts, listContacts, deleteContact } from './lib/referrals.js';
import { exchangeService } from './lib/exchange.js';
import { rampService } from './lib/ramp.js';
import { receiptService } from './lib/receipts.js';
import { marketService } from './lib/market.js';

const route = action => (req, res, next) => Promise.resolve(action(req, res)).catch(next);
const uuid = value => requireValue(uuidPattern.test(value), 'Invalid resource ID');

export function createApp({ db, config, webApp, provider, rampProvider, exchangeProvider, fiatProvider, marketProvider, reportError = captureServerError, logger = () => {} }) {
  const app = express();
  const wallets = walletService(db, config);
  const bitcoin = bitcoinGateway();
  const evm = evmGateway();
  const evmPayments = evmPaymentService(db, evm);
  const webauthn = webauthnService(db, config);
  const payments = paymentService(db, config, provider);
  const fiat = rampMarketplace(db, config, fiatProvider, rampProvider);
  const exchange = exchangeService(db, config, exchangeProvider);
  const ramp = rampService(db, config, rampProvider);
  const market = marketProvider || marketService({ apiKey: config.coingeckoApiKey });
  const receipts = receiptService({ ...config, receiptPath: webApp?.locals?.receiptPath || '/receipt' });
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 'loopback' : false);
  app.set('query parser', 'simple');
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set({ 'X-Request-ID': req.requestId, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    const origin = req.get('origin');
    if (origin && !config.allowedOrigins.includes(origin)) return next(new ApiError(403, 'ORIGIN_DENIED', 'Origin not allowed'));
    if (origin) res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Midori-Timestamp,X-Midori-Nonce,X-Midori-Signature,sentry-trace,baggage', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Expose-Headers': 'X-Request-ID' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '1450kb', strict: true, verify(req, res, buffer) { req.rawBody = buffer.toString('utf8'); } }));
  app.get('/healthz', (req, res) => res.json({ status: 'ok', service: 'midori-api', apiVersion: 'v1' }));
  app.get('/readyz', route(async (req, res) => {
    let ready = false;
    try { ready = await checkSchema(db); } catch { /* readiness exposes no connection details */ }
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable', database: ready ? 'ready' : 'unavailable' });
  }));
  app.get('/api/v1/openapi.json', (req, res) => res.sendFile(new URL('./openapi.json', import.meta.url).pathname));
  // Released v1.0.7 clients select Fiat by this discriminator; marketplace payloads stay unchanged.
  app.get('/api/v1/config', (req, res) => res.json({ apiVersion: 'v1', network: { name: 'base', chainId: 8453, testnet: false }, account: { schema: 'midori.safe-account', version: 1, type: 'safe-erc4337' }, capabilities: { registration: true, devices: true, webauthn: true, encryptedBlobs: true, payments: config.paymentsEnabled, sponsorship: config.sponsorshipEnabled, rampProvider: config.changellyFiatEnabled ? 'changelly' : 'transak', ramp: config.changellyFiatEnabled || config.transakEnabled, exchange: config.changellyEnabled, tags: true, history: true, signing: 'client', optionalProviders: false, evm: evmNetworks.map(network => network.id) }, gas: { midoriFeeAtomic: '0', preferredMode: 'token', tokenPolicy: 'same_as_payment', paymaster: config.paymasterAddress, maxFeeAtomic: config.maxGasFeeAtomic, enabled: config.paymentsEnabled }, limits: { maxDevices: config.maxDevices, maxAuthenticators: config.maxAuthenticators, maxBlobBytes: config.maxBlobBytes }, authentication: { rpID: config.rpID, origin: config.publicOrigin, signedRequests: 'ed25519-v1', sessionLifetimeSeconds: config.sessionSeconds } }));
  app.get('/api/v1/updates/:platform/:arch', route(async (req, res) => {
    requireValue(['win32','darwin','linux','android','ios','web'].includes(req.params.platform) && ['x64','arm64','any'].includes(req.params.arch));
    try { res.json({ enabled: githubUpdates.enabled, update: await githubUpdates.getUpdate(req.params.platform, req.params.arch) || null }); }
    catch { throw new ApiError(503, 'UPDATES_UNAVAILABLE', 'Updates are temporarily unavailable'); }
  }));
  app.get('/api/v1/assets', route(async (req, res) => res.json({ assets: await catalog(db) })));
  app.get('/api/v1/market/:symbol/chart', route(async (req, res) => res.json(await market.chart(req.params.symbol, req.query))));

  app.get('/api/v1/bitcoin/*', route(async (req, res) => { await limitUnauthenticated(db, config, req); res.json(await bitcoin(req.params[0])); }));

  const publicPost = (path, action, status = 200) => app.post(path, route(async (req, res) => { await limitUnauthenticated(db, config, req); res.status(status).json(await action(req.body)); }));
  publicPost('/api/v1/referrals/resolve', async body => { exactKeys(body, ['tag']); const { alias } = await referralTag(db, body.tag); return { tag: alias, reward: { trigger: 'first_deposit', payoutAvailable: false, amount: null } }; });
  publicPost('/api/v1/receipts/verify', body => receipts.verify(db, body));
  publicPost('/api/v1/registration/options', body => wallets.registrationOptions(body));
  publicPost('/api/v1/registration/verify', body => wallets.register(body), 201);
  publicPost('/api/v1/auth/options', body => wallets.loginOptions(body));
  publicPost('/api/v1/auth/verify', body => wallets.login(body));
  publicPost('/api/v1/recovery/options', body => wallets.recoveryOptions(body));
  publicPost('/api/v1/recovery/verify', body => wallets.recover(body), 201);
  publicPost('/api/v1/auth/webauthn/options', body => webauthn.loginOptions(body));
  publicPost('/api/v1/auth/webauthn/verify', body => webauthn.login(body));
  // Server-to-server from Transak, not a browser call: no session, no CORS
  // origin to check (the shared middleware above only enforces one when an
  // Origin header is present). Authenticity comes from verifying `data` as
  // an HS256 JWT signed with our Transak Partner Access Token (lib/ramp.js
  // handleWebhook / lib/transak.js verifyWebhook), not from a shared secret
  // header. The envelope around `data` is Transak's, not ours, so it is
  // read loosely instead of with the strict exactKeys used for our own API.
  app.post('/api/v1/webhooks/transak', route(async (req, res) => {
    await limitAttempts(db, 'webhook:transak', config.rateLimit * 2);
    requireValue(typeof req.body?.data === 'string' && req.body.data.length > 0 && req.body.data.length <= 65536, 'Invalid webhook payload');
    await ramp.handleWebhook(req.body.data);
    res.json({ received: true });
  }));

  const protectedRoute = (method, path, action, status = 200, transaction = true) => app[method](path, route(async (req, res) => {
    const principal = await authenticate(db, req);
    const value = transaction ? await db.transaction(async client => { await activePrincipal(client, principal); return action(req, client, principal); }) : await action(req, db, principal);
    res.status(status).json(value);
  }));
  protectedRoute('post', '/api/v1/accounts/:id/changelly-fiat/options', (req, client, principal) => { uuid(req.params.id); return fiat.options(principal.wallet_id,req.params.id,req.body); },200,false);
  protectedRoute('post', '/api/v1/accounts/:id/changelly-fiat/quotes', (req, client, principal) => { uuid(req.params.id); return fiat.quote(principal.wallet_id,req.params.id,req.body,rampClientIp(req,config)); },200,false);
  protectedRoute('post', '/api/v1/accounts/:id/changelly-fiat/orders', (req, client, principal) => { uuid(req.params.id); return fiat.create(principal.wallet_id,req.params.id,req.body,rampClientIp(req,config)); },200,false);
  protectedRoute('get', '/api/v1/accounts/:id/changelly-fiat/orders', (req, client, principal) => { uuid(req.params.id); return fiat.list(principal.wallet_id,req.params.id); },200,false);
  protectedRoute('get', '/api/v1/changelly-fiat/orders/:id', (req, client, principal) => { uuid(req.params.id); return fiat.get(principal.wallet_id,req.params.id); },200,false);
  protectedRoute('put', '/api/v1/accounts/:id/spark', (req, client, principal) => { uuid(req.params.id); return registerSpark(db, principal, req.params.id, req.body); }, 200, false);
  protectedRoute('post', '/api/v1/exchange/orders/:id/spark-deposit', (req, client, principal) => { uuid(req.params.id); return exchange.reserveSpark(principal.wallet_id, req.params.id, req.body); }, 200, false);
  protectedRoute('put', '/api/v1/accounts/:id/bitcoin', (req, client, principal) => { uuid(req.params.id); return registerBitcoin(client, principal, req.params.id, req.body); });
  protectedRoute('post', '/api/v1/bitcoin/tx', async (req, client, principal) => { await limitAttempts(client, `bitcoin:${principal.wallet_id}`, 10); return broadcastBitcoin(db, principal, req.body, bitcoin); }, 200, false);
  protectedRoute('post', '/api/v1/accounts/:id/evm/:network/:action', async (req, client, principal) => {
    uuid(req.params.id);
    await activePrincipal(client, principal);
    await limitAttempts(client, `evm:${principal.wallet_id}`, 120);
    const saved = await account(client, principal.wallet_id, req.params.id);
    const descriptor = saved.descriptor, owner = descriptor.address, { network, action } = req.params;
    requireValue(evmNetworks.some(item => item.id === network), 'Unsupported network');
    if (action === 'balance') { exactKeys(req.body, ['contract']); return evm.balance(network, owner, req.body.contract); }
    if (action === 'transaction') { exactKeys(req.body, ['contract', 'reference']); return evm.transaction(network, owner, req.body.contract, req.body.reference); }
    if (action === 'history') { exactKeys(req.body, ['contract'], ['cursor']); return evm.history(network, owner, req.body.contract, req.body.cursor); }
    if (action === 'status') { exactKeys(req.body, ['hash']); return evmPayments.status(req.params.id, network, descriptor, req.body.hash); }
    if (action === 'pending') { exactKeys(req.body, []); return evmPayments.pending(req.params.id, network, descriptor); }
    if (action === 'quote') return evmPayments.quote(req.params.id, network, descriptor, req.body);
    if (action === 'retry') return evmPayments.retry(req.params.id, network, descriptor, req.body);
    if (action === 'broadcast') return evmPayments.broadcast(req.params.id, network, descriptor, req.body);
    throw new ApiError(400, 'INVALID_REQUEST', 'Unsupported EVM action');
  }, 200, false);
  protectedRoute('get', '/api/v1/me', async (req, client, principal) => {
    const { rows } = await client.query('SELECT id FROM chain_accounts WHERE wallet_id=$1 ORDER BY account_index', [principal.wallet_id]);
    return { walletId: principal.wallet_id, deviceId: principal.device_id, accounts: await Promise.all(rows.map(row => account(client, principal.wallet_id, row.id))) };
  });
  protectedRoute('get', '/api/v1/accounts/:id', async (req, client, principal) => { uuid(req.params.id); return account(client, principal.wallet_id, req.params.id); });
  protectedRoute('get', '/api/v1/accounts/:id/balances', async (req, client, principal) => { uuid(req.params.id); return readBalances(db, config, principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('get', '/api/v1/accounts/:id/history', (req, client, principal) => { uuid(req.params.id); return history(client, config, principal.wallet_id, req.params.id, req.query); });
  protectedRoute('get', '/api/v1/accounts/:id/history/:eventId', async (req, client, principal) => { uuid(req.params.id); return (await history(client, config, principal.wallet_id, req.params.id, {}, req.params.eventId)).transactions[0]; });
  protectedRoute('post', '/api/v1/accounts/:id/receipts', (req, client, principal) => { uuid(req.params.id); return receipts.issue(client, principal, req.params.id, req.body); }, 201);
  protectedRoute('post', '/api/v1/accounts/:id/intents', (req, client, principal) => { uuid(req.params.id); return payments.create(principal, req.params.id, req.body); }, 200, false);
  protectedRoute('get', '/api/v1/accounts/:id/intents', (req, client, principal) => { uuid(req.params.id); return payments.list(principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('get', '/api/v1/intents/:id', (req, client, principal) => { uuid(req.params.id); return payments.get(principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('post', '/api/v1/intents/:id/authorize', (req, client, principal) => { uuid(req.params.id); return payments.authorize(principal, req.params.id, req.body); }, 200, false);
  protectedRoute('post', '/api/v1/intents/:id/cancel', (req, client, principal) => { uuid(req.params.id); exactKeys(req.body, []); return payments.cancel(principal, req.params.id); }, 200, false);
  protectedRoute('get', '/api/v1/accounts/:id/exchange/options', (req, client, principal) => { uuid(req.params.id); return exchange.options(principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('post', '/api/v1/accounts/:id/exchange/quotes', (req, client, principal) => { uuid(req.params.id); return exchange.quote(principal.wallet_id, req.params.id, req.body); }, 200, false);
  protectedRoute('post', '/api/v1/accounts/:id/exchange/orders', (req, client, principal) => { uuid(req.params.id); return exchange.create(principal, req.params.id, req.body); }, 200, false);
  protectedRoute('get', '/api/v1/accounts/:id/exchange/orders', (req, client, principal) => { uuid(req.params.id); return exchange.list(principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('get', '/api/v1/exchange/orders/:id', (req, client, principal) => { uuid(req.params.id); return exchange.get(principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('get', '/api/v1/ramp/options', () => ramp.options(), 200, false);
  protectedRoute('post', '/api/v1/accounts/:id/ramp/orders', (req, client, principal) => { uuid(req.params.id); return ramp.create(principal, req.params.id, req.body, rampClientIp(req,config)); }, 200, false);
  protectedRoute('get', '/api/v1/accounts/:id/ramp/orders', (req, client, principal) => { uuid(req.params.id); return ramp.list(principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('post', '/api/v1/ramp/orders/:id/session', async (req, client, principal) => { uuid(req.params.id); exactKeys(req.body, []); await limitAttempts(db, `ramp-session:${principal.wallet_id}`, config.rateLimit); return ramp.resume(principal.wallet_id,req.params.id,rampClientIp(req,config)); },200,false);
  protectedRoute('get', '/api/v1/ramp/orders/:id', (req, client, principal) => { uuid(req.params.id); return ramp.get(principal.wallet_id, req.params.id); }, 200, false);
  protectedRoute('get', '/api/v1/referrals/notifications', (req, client, principal) => referralNotifications(client, principal.wallet_id));
  protectedRoute('post', '/api/v1/referrals/seen', (req, client, principal) => markReferralsSeen(client, principal.wallet_id, req.body));
  protectedRoute('get', '/api/v1/referrals', (req, client, principal) => referralSummary(client, principal.wallet_id, req.query));
  protectedRoute('get', '/api/v1/referral-contacts', (req, client, principal) => listContacts(client, principal.wallet_id));
  protectedRoute('post', '/api/v1/referral-contacts', (req, client, principal) => importContacts(client, principal.wallet_id, req.body));
  protectedRoute('delete', '/api/v1/referral-contacts/:id', (req, client, principal) => { uuid(req.params.id); return deleteContact(client, principal.wallet_id, req.params.id); });
  protectedRoute('get', '/api/v1/tag', (req, client, principal) => ownTag(client, principal.wallet_id));
  protectedRoute('post', '/api/v1/tag/options', (req, client, principal) => tagOptions(client, config, principal, req.body));
  protectedRoute('post', '/api/v1/tag/verify', async (req, client, principal) => {
    await verifyTagRegistration(db, principal, req.body, provider?.chain || chainRpc(config));
    return db.transaction(async client => { await activePrincipal(client, principal); return registerTag(client, principal, req.body); });
  }, 200, false);
  protectedRoute('post', '/api/v1/tags/resolve', async (req, client, principal) => {
    const result = await db.transaction(async client => { await activePrincipal(client, principal); return resolveTag(client, config, principal, req.body); });
    await verifyTagSnapshot(db, result.id, provider?.chain || chainRpc(config)); return result;
  }, 200, false);
  protectedRoute('get', '/api/v1/devices', async (req, client, principal) => {
    const { rows } = await client.query('SELECT id,public_key,created_at,revoked_at FROM devices WHERE wallet_id=$1 ORDER BY created_at', [principal.wallet_id]);
    return { devices: rows.map(row => ({ id: row.id, publicKey: row.public_key, createdAt: row.created_at, revokedAt: row.revoked_at })) };
  });
  protectedRoute('post', '/api/v1/devices', (req, client, principal) => enrollDevice(client, config, principal, req.body), 201);
  protectedRoute('delete', '/api/v1/devices/:id', async (req, client, principal) => { uuid(req.params.id); await revokeDevice(client, principal, req.params.id); return { revoked: true }; });
  protectedRoute('post', '/api/v1/auth/logout', async (req, client, principal) => { await client.query('UPDATE sessions SET revoked_at=clock_timestamp() WHERE id=$1', [principal.session_id]); return { revoked: true }; });
  protectedRoute('get', '/api/v1/blobs/:namespace', (req, client, principal) => readBlob(client, principal.wallet_id, req.params.namespace));
  protectedRoute('put', '/api/v1/blobs/:namespace', (req, client, principal) => writeBlob(client, principal.wallet_id, req.params.namespace, req.body));
  protectedRoute('delete', '/api/v1/blobs/:namespace', (req, client, principal) => writeBlob(client, principal.wallet_id, req.params.namespace, req.body, true));
  protectedRoute('post', '/api/v1/authenticators/options', (req, client, principal) => { exactKeys(req.body, []); return webauthn.registrationOptions(client, principal); });
  protectedRoute('post', '/api/v1/authenticators/verify', (req, client, principal) => webauthn.register(principal, req.body), 201, false);
  protectedRoute('get', '/api/v1/authenticators', async (req, client, principal) => {
    const { rows } = await client.query('SELECT credential_id,device_id,device_type,backed_up,created_at,revoked_at FROM authenticators WHERE wallet_id=$1 ORDER BY created_at', [principal.wallet_id]);
    return { authenticators: rows.map(row => ({ credentialId: row.credential_id, deviceId: row.device_id, deviceType: row.device_type, backedUp: row.backed_up, createdAt: row.created_at, revokedAt: row.revoked_at })) };
  });
  protectedRoute('delete', '/api/v1/authenticators/:id', async (req, client, principal) => {
    requireValue(req.params.id.length <= 2048);
    const result = await client.query('UPDATE authenticators SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE credential_id=$1 AND wallet_id=$2 RETURNING credential_id', [req.params.id, principal.wallet_id]);
    if (!result.rowCount) throw notFound();
    return { revoked: true };
  });
  if (webApp) app.use((req, res, next) => req.path.startsWith('/api/') ? next() : webApp(req, res, next));
  app.use((req, res, next) => next(notFound()));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let status = error instanceof ApiError ? error.status : 500;
    let code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
    let message = error instanceof ApiError ? error.message : 'Request could not be completed';
    if (error.code === '23505') { status = 409; code = 'DUPLICATE_RESOURCE'; message = 'Identity, device or account already registered'; }
    if (['40P01', '40001'].includes(error.code)) { status = 409; code = 'RETRY_REQUIRED'; message = 'Concurrent change; retry the request with a new nonce'; }
    if (['23514', '23503', '22P02', '22003'].includes(error.code)) { status = 400; code = 'INVALID_REQUEST'; message = 'Data violates a persistence constraint'; }
    if (error.code === '23514' && ['wallet_tag_immutable', 'tag_reservation_immutable'].includes(error.constraint)) { status = 409; code = 'TAG_IMMUTABLE'; message = 'The registered tag cannot be changed or reassigned'; }
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') { status = error.status; code = 'INVALID_BODY'; message = 'Invalid or oversized JSON body'; }
    if (/^(08|53|57P)/.test(error.code || '') || ['55000', '3D000', '28P01', '28000', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET'].includes(error.code) || /connection timeout|timeout exceeded|pool.*end/i.test(error.message)) { status = 503; code = 'DATABASE_UNAVAILABLE'; message = 'Persistence is temporarily unavailable'; }
    if (status >= 500) {
      logger({ event: 'request_failed', requestId: req.requestId, code });
      try { reportError(error, { operation: 'api.request', code, requestId: req.requestId, route: req.route?.path, status }); } catch { /* Reporting must preserve the API response. */ }
    }
    if (status === 429) res.set('Retry-After', String(error.details?.retryAfter || 60));
    res.status(status).json({ error: { code, message, requestId: req.requestId, ...(error instanceof ApiError && error.details ? { details: error.details } : {}) } });
  });
  return app;
}
