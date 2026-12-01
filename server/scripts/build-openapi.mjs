import { writeFile } from 'node:fs/promises';
import { CHART_PERIODS, MARKET_COINS, MARKET_CURRENCIES } from '../../config/market.js';

const ref = name => ({ $ref: `#/components/schemas/${name}` });
const string = { type: 'string' };
const uuid = { type: 'string', format: 'uuid' };
const b64 = { type: 'string', pattern: '^[A-Za-z0-9_-]+$' };
const key = { ...b64, minLength: 43, maxLength: 43 };
const signature = { ...b64, minLength: 86, maxLength: 86 };
const address = { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' };
const atomic = { type: 'string', pattern: '^(0|[1-9][0-9]{0,77})$', description: 'Exact uint256 in base units; never a JSON number' };
const revision = { type: 'string', pattern: '^(0|[1-9][0-9]{0,18})$' };
const object = (properties, required = Object.keys(properties), additionalProperties = false) => ({ type: 'object', properties, required, additionalProperties });
const array = items => ({ type: 'array', items });
const json = schema => ({ content: { 'application/json': { schema } } });
const schemas = {
  Error: object({ error: object({ code: string, message: string, requestId: uuid, details: { type: 'object', additionalProperties: true } }, ['code', 'message', 'requestId']) }),
  Descriptor: object({ schema: { const: 'midori.safe-account' }, version: { const: 1 }, chainId: { const: 8453 }, accountType: { const: 'safe-erc4337' }, index: { type: 'integer', minimum: 0, maximum: 2147483647 }, derivationPath: string, ownerAddress: address, address, factoryAddress: address, factoryData: { type: 'string', pattern: '^0x[0-9a-fA-F]+$' }, threshold: { const: 1 }, safeModulesVersion: { const: '0.3.0' }, entryPoint: address, saltNonce: { type: 'string', pattern: '^0x[0-9a-f]{64}$' }, module: address, setup: address, sdk: object({ core: string, evm: string, erc4337: string, abstractionkit: string, ethers: string }) }),
  Registration: object({ walletPublicKey: key, devicePublicKey: key, descriptor: ref('Descriptor'), profile: ref('RegistrationProfile') }, ['walletPublicKey','devicePublicKey','descriptor']),
  RegistrationProfile: object({ email: { type: 'string', format: 'email', maxLength: 254 }, marketingOptIn: { type: 'boolean' }, referralTag: { type: 'string', maxLength: 65 } }, ['email','marketingOptIn']),
  RegistrationProof: object({ id: uuid, challenge: b64, walletSignature: signature, deviceSignature: signature, ownerSignature: { type: 'string', pattern: '^0x[0-9a-fA-F]{130}$' } }),
  Challenge: object({ id: uuid, purpose: string, challenge: b64, context: { type: 'object', additionalProperties: true }, expiresAt: { type: 'string', format: 'date-time' }, message: string, options: { type: 'object', additionalProperties: true } }, ['id', 'purpose', 'challenge', 'context', 'expiresAt', 'message']),
  Session: object({ walletId: uuid, deviceId: uuid, sessionId: uuid, token: key, expiresAt: { type: 'string', format: 'date-time' }, accountId: uuid }, ['walletId', 'deviceId', 'sessionId', 'token', 'expiresAt']),
  LoginOptions: object({ deviceId: uuid }),
  LoginProof: object({ id: uuid, challenge: b64, signature }),
  Recovery: object({ walletPublicKey: key, devicePublicKey: key }),
  RecoveryProof: object({ id: uuid, challenge: b64, walletSignature: signature, deviceSignature: signature }),
  WebAuthnProof: object({ id: uuid, challenge: b64, response: { type: 'object', additionalProperties: true, description: 'WebAuthn RegistrationResponseJSON or AuthenticationResponseJSON; user verification required' } }),
  Asset: object({ chainId: { const: 8453 }, contract: address, symbol: { type: 'string', enum: ['USDT', 'USDC'] }, decimals: { const: 6 }, representation: string }),
  AccountAsset: object({ contract: address, symbol: string, decimals: { const: 6 }, representation: string, address, balanceAtomic: { anyOf: [atomic, { type: 'null' }] }, observedBlock: { anyOf: [atomic, { type: 'null' }] } }),
  Account: object({ id: uuid, descriptor: ref('Descriptor'), chainId: { const: 8453 }, address, assets: array(ref('AccountAsset')) }),
  BlobWrite: object({ expectedRevision: revision, cipherVersion: { const: 1 }, ciphertext: { ...b64, minLength: 38, maxLength: 1398102 } }),
  BlobDelete: object({ expectedRevision: revision }),
  Blob: object({ namespace: string, revision, cipherVersion: { const: 1 }, ciphertext: { anyOf: [b64, { type: 'null' }] }, deleted: { type: 'boolean' }, updatedAt: { type: 'string', format: 'date-time' } }),
  DeviceEnrollment: object({ publicKey: key, signature }),
  Device: object({ id: uuid, publicKey: key, createdAt: { type: 'string', format: 'date-time' }, revokedAt: { type: ['string', 'null'], format: 'date-time' } }),
  Authenticator: object({ credentialId: b64, deviceId: uuid, deviceType: { enum: ['singleDevice', 'multiDevice'] }, backedUp: { type: 'boolean' }, createdAt: { type: 'string', format: 'date-time' }, revokedAt: { type: ['string', 'null'], format: 'date-time' } }),
  Configuration: object({ apiVersion: { const: 'v1' }, network: object({ name: { const: 'base' }, chainId: { const: 8453 }, testnet: { const: false } }), account: object({ schema: { const: 'midori.safe-account' }, version: { const: 1 }, type: { const: 'safe-erc4337' } }), capabilities: object({ registration: { type: 'boolean' }, devices: { type: 'boolean' }, webauthn: { type: 'boolean' }, encryptedBlobs: { type: 'boolean' }, payments: { type: 'boolean' }, sponsorship: { type: 'boolean' }, ramp: { type: 'boolean' }, exchange: { type: 'boolean' }, tags: { const: true }, history: { const: true }, signing: { const: 'client' }, optionalProviders: { const: false }, rampProvider: { enum: ['transak','changelly'] }, evm: array({ enum: ['ethereum','arbitrum','polygon','avalanche'] }) }), gas: object({ midoriFeeAtomic: atomic, preferredMode: { const: 'token' }, tokenPolicy: { const: 'same_as_payment' }, paymaster: { anyOf: [address, { type: 'null' }] }, maxFeeAtomic: atomic, enabled: { type: 'boolean' } }), limits: object({ maxDevices: { type: 'integer' }, maxAuthenticators: { type: 'integer' }, maxBlobBytes: { type: 'integer' } }), authentication: object({ rpID: string, origin: { type: 'string', format: 'uri' }, signedRequests: { const: 'ed25519-v1' }, sessionLifetimeSeconds: { type: 'integer' } }) }),
};
const spec = { openapi: '3.1.0', info: { title: 'Midori API', version: '1.0.0', description: 'PostgreSQL identity, devices and opaque encrypted storage on Base mainnet. Server authentication does not unlock funds or authorize chain transactions. Registration verifies the descriptor derivation and an owner message signature; it does not deploy a Safe.' }, servers: [{ url: '/' }], security: [], paths: {}, components: { securitySchemes: { Session: { type: 'http', scheme: 'bearer', description: 'Session token plus an Ed25519 signature over every request. Keys stay client-side.' }, Timestamp: { type: 'apiKey', in: 'header', name: 'X-Midori-Timestamp' }, Nonce: { type: 'apiKey', in: 'header', name: 'X-Midori-Nonce' }, Signature: { type: 'apiKey', in: 'header', name: 'X-Midori-Signature', description: 'Base64url Ed25519 signature over UTF-8: Midori request v1\\nMETHOD\\nexact path and query\\nUnix seconds\\nnonce\\nSHA256(token)\\nSHA256(raw body). A nonce can be used once per device. Clock tolerance 60 seconds.' } }, schemas } };
function endpoint(method, path, summary, request, response, { auth = false, status = 200 } = {}) {
  const parameters = [...path.matchAll(/\{([^}]+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: name === 'namespace' ? { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,63}$' } : path.includes('authenticators') ? b64 : uuid }));
  const operation = { operationId: summary.replace(/[^a-zA-Z0-9]/g, ''), summary, security: auth ? [{ Session: [], Timestamp: [], Nonce: [], Signature: [] }] : [], ...(parameters.length ? { parameters } : {}), responses: { [status]: { description: 'Success', ...json(response) }, ...Object.fromEntries([400, 401, 403, 404, 409, 429, 502, 503].map(code => [code, { description: { 400: 'Validation failed', 401: 'Expired, consumed or invalid authentication', 403: 'Origin denied', 404: 'Missing or foreign resource', 409: 'Duplicate, replay or revision conflict', 429: 'Rate limited', 502: 'Chain unavailable', 503: 'Database unavailable' }[code], ...json(ref('Error')) }])) } };
  if (request) operation.requestBody = { required: true, ...json(request) };
  spec.paths[path] ||= {}; spec.paths[path][method] = operation;
}
endpoint('get', '/healthz', 'Liveness', null, object({ status: { const: 'ok' }, service: { const: 'midori-api' }, apiVersion: { const: 'v1' } }));
endpoint('get', '/readyz', 'Readiness and migration checksum', null, object({ status: { enum: ['ready', 'unavailable'] }, database: { enum: ['ready', 'unavailable'] } }));
endpoint('get', '/api/v1/config', 'Public configuration', null, ref('Configuration'));
endpoint('get', '/api/v1/assets', 'Approved contracts', null, object({ assets: array(ref('Asset')) }));
endpoint('get', '/api/v1/market/{symbol}/chart', 'Reference price history', null, object({ symbol: { enum: Object.keys(MARKET_COINS) }, currency: { enum: MARKET_CURRENCIES }, period: { enum: Object.keys(CHART_PERIODS) }, source: { const: 'CoinGecko' }, updatedAt: { type: 'string', format: 'date-time' }, prices: { type: 'array', minItems: 2, maxItems: 10000, items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number', exclusiveMinimum: 0 }, description: '[Unix timestamp in milliseconds, reference price in the requested currency]' } } }));
spec.paths['/api/v1/market/{symbol}/chart'].get.parameters = [
  { name: 'symbol', in: 'path', required: true, schema: { enum: Object.keys(MARKET_COINS) } },
  { name: 'period', in: 'query', schema: { enum: Object.keys(CHART_PERIODS), default: '1D' } },
  { name: 'currency', in: 'query', schema: { enum: MARKET_CURRENCIES, default: 'USD' } },
];
spec.paths['/api/v1/market/{symbol}/chart'].get.responses[503].description = 'Market reference data unavailable';
for (const [base, input, proof, result] of [['registration', 'Registration', 'RegistrationProof', 'Session'], ['auth', 'LoginOptions', 'LoginProof', 'Session'], ['recovery', 'Recovery', 'RecoveryProof', 'Session'], ['auth/webauthn', 'LoginOptions', 'WebAuthnProof', 'Session']]) {
  endpoint('post', `/api/v1/${base}/options`, `${base} challenge`, ref(input), ref('Challenge'));
  endpoint('post', `/api/v1/${base}/verify`, `${base} verification`, ref(proof), ref(result), { status: ['registration', 'recovery'].includes(base) ? 201 : 200 });
}
const auth = { auth: true };

endpoint('put', '/api/v1/accounts/{id}/bitcoin', 'Bind a native Bitcoin address using Bitcoin and Base owner signatures', object({ address: string, signature: string, ownerSignature: string }), object({ address: string, network: { const: 'bitcoin' } }), auth);
endpoint('post', '/api/v1/bitcoin/tx', 'Broadcast a client-signed Bitcoin transaction and bind exchange deposits idempotently', object({ raw: { type: 'string', pattern: '^[a-f0-9]+$', maxLength: 400000 }, exchangeOrderId: uuid }, ['raw']), string, auth);

endpoint('get', '/api/v1/me', 'Own wallet and accounts', null, object({ walletId: uuid, deviceId: uuid, accounts: array(ref('Account')) }), auth);
endpoint('get', '/api/v1/accounts/{id}', 'Own chain account', null, ref('Account'), auth);
endpoint('get', '/api/v1/accounts/{id}/balances', 'Live Base balances at one block', null, object({ accountId: uuid, chainId: { const: 8453 }, address, blockNumber: atomic, readAt: { type: 'string', format: 'date-time' }, assets: array(object({ chainId: { const: 8453 }, contract: address, symbol: string, decimals: { const: 6 }, address, balanceAtomic: atomic })) }), auth);
endpoint('get', '/api/v1/devices', 'List devices', null, object({ devices: array(ref('Device')) }), auth);
endpoint('post', '/api/v1/devices', 'Enroll device with possession proof', ref('DeviceEnrollment'), object({ id: uuid, publicKey: key }), { ...auth, status: 201 });
endpoint('delete', '/api/v1/devices/{id}', 'Revoke device and its sessions and authenticators', null, object({ revoked: { const: true } }), auth);
endpoint('post', '/api/v1/auth/logout', 'Revoke current session', null, object({ revoked: { const: true } }), auth);
endpoint('get', '/api/v1/blobs/{namespace}', 'Read encrypted blob or deletion tombstone', null, ref('Blob'), auth);
endpoint('put', '/api/v1/blobs/{namespace}', 'Compare and swap encrypted blob', ref('BlobWrite'), ref('Blob'), auth);
endpoint('delete', '/api/v1/blobs/{namespace}', 'Delete ciphertext and preserve monotonic revision', ref('BlobDelete'), ref('Blob'), auth);
endpoint('post', '/api/v1/authenticators/options', 'Authenticator registration options', object({}), ref('Challenge'), auth);
endpoint('post', '/api/v1/authenticators/verify', 'Authenticator registration verification', ref('WebAuthnProof'), object({ registered: { const: true } }), { ...auth, status: 201 });
endpoint('get', '/api/v1/authenticators', 'List authenticators', null, object({ authenticators: array(ref('Authenticator')) }), auth);
endpoint('delete', '/api/v1/authenticators/{id}', 'Revoke authenticator', null, object({ revoked: { const: true } }), auth);
const alias = { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,62}$', description: 'Canonical alias without a prefix; display as $alias.' };
const aliasInput = { type: 'string', maxLength: 65, description: 'Alias with optional $ prefix; legacy @ and unprefixed aliases remain accepted. Trimmed and normalized to lowercase.' };
schemas.Tag = object({ alias, revision, chainId: { const: 8453 }, address });
schemas.TagResult = object({ tag: { anyOf: [ref('Tag'), { type: 'null' }] } });
schemas.TagOptions = object({ id: uuid, message: string, expiresAt: { type: 'string', format: 'date-time' }, alias, chainId: { const: 8453 }, address });
schemas.TagResolution = object({ id: uuid, alias, chainId: { const: 8453 }, address, revision, expiresAt: { type: 'string', format: 'date-time' } });
schemas.HistoryEntry = object({ id: { type: 'string', pattern: '^(e[0-9]+|p[0-9a-f-]{36})$' }, transactionHash: { type: ['string','null'] }, logIndex: { type: 'integer' }, chainId: { const: 8453 }, contract: address, symbol: { enum: ['USDT','USDC'] }, decimals: { const: 6 }, amountAtomic: atomic, from: address, to: address, incoming: { type: 'boolean' }, outgoing: { type: 'boolean' }, status: { enum: ['pending','included','confirmed','reverted','reorganized','expired'] }, confirmations: atomic, minConfirmations: { type: 'integer' }, timestamp: { type: 'string', format: 'date-time' }, origin: { enum: ['midori','unverified'] }, midoriFeeAtomic: { const: '0' }, intentId: { type: ['string','null'] }, feeMode: { type: ['string','null'] }, feeToken: { type: ['string','null'] }, actualFeeAtomic: { type: ['string','null'] }, maxFeeAtomic: { type: ['string','null'] }, userOperationHash: { type: ['string','null'] }, recipientTag: { type: ['string','null'] }, accountingState: { enum: ['pending','settled','review'] } });
schemas.History = object({ transactions: array(ref('HistoryEntry')), hasMore: { type: 'boolean' }, cursor: { type: ['string','null'] }, indexing: object({ enabled: { type: 'boolean' }, status: { enum: ['waiting','syncing','caught_up','stale'] }, lastIndexedBlock: { type: ['string','null'] }, updatedAt: { type: ['string','null'], format: 'date-time' } }) });
const timestamp = { type: ['string','null'], format: 'date-time' };
schemas.ReferralReward = object({ trigger: { const: 'first_deposit' }, payoutAvailable: { const: false }, amount: { type: 'null' } });
schemas.ReferralEntry = object({ id: uuid, alias: { type: ['string','null'] }, email: string, registeredAt: { type: 'string', format: 'date-time' }, depositConfirmedAt: timestamp, rewardPaidAt: timestamp, status: { enum: ['registered','reward_pending','reward_paid'] } });
schemas.ReferralSummary = object({ counts: object({ registered: { type: 'integer' }, unread: { type: 'integer' }, deposited: { type: 'integer' }, rewarded: { type: 'integer' } }), referrals: array(ref('ReferralEntry')), cursor: { type: ['string','null'], format: 'uuid' }, reward: ref('ReferralReward') });
schemas.ReferralContactInput = object({ name: { type: 'string', maxLength: 120 }, emails: { type: 'array', maxItems: 10, items: { type: 'string', format: 'email', maxLength: 254 } }, phones: { type: 'array', maxItems: 10, items: { type: 'string', maxLength: 40 } } });
schemas.ReferralContact = object({ id: uuid, ...schemas.ReferralContactInput.properties });
endpoint('post', '/api/v1/referrals/resolve', 'Resolve a referral tag without exposing account identifiers', object({ tag: aliasInput }), object({ tag: alias, reward: ref('ReferralReward') }));
endpoint('get', '/api/v1/referrals/notifications', 'Unread own referral registrations', null, object({ unread: { type: 'integer' } }), auth);
endpoint('post', '/api/v1/referrals/seen', 'Mark displayed own registrations as read without acknowledging concurrent arrivals', object({ ids: { type: 'array', minItems: 1, maxItems: 50, items: uuid } }), object({ unread: { type: 'integer' } }), auth);
endpoint('get', '/api/v1/referrals', 'Own referrals with persisted registration and deposit status', null, ref('ReferralSummary'), auth);
spec.paths['/api/v1/referrals'].get.parameters = [{ name: 'before', in: 'query', schema: uuid }];
endpoint('get', '/api/v1/referral-contacts', 'Own saved invitation contacts, maximum 1000', null, object({ contacts: array(ref('ReferralContact')) }), auth);
endpoint('post', '/api/v1/referral-contacts', 'Import selected contacts with explicit storage consent; does not imply recipient marketing consent', object({ contacts: { type: 'array', minItems: 1, maxItems: 100, items: ref('ReferralContactInput') }, source: { enum: ['device','manual'] }, storageConsent: { const: true } }), object({ saved: { type: 'integer' } }), auth);
endpoint('delete', '/api/v1/referral-contacts/{id}', 'Delete an own invitation contact', null, object({ deleted: { const: true } }), auth);
endpoint('get', '/api/v1/tag', 'Own registered Midori tag', null, ref('TagResult'), auth);
endpoint('post', '/api/v1/tag/options', 'Validate availability and request one permanent tag binding; TAG_IMMUTABLE or TAG_TAKEN on conflict', object({ alias: aliasInput, accountId: uuid }), ref('TagOptions'), auth);
endpoint('post', '/api/v1/tag/verify', 'Register a permanent unique tag once with account owner proof; concurrent conflicts rejected', object({ id: uuid, signature: { type: 'string', pattern: '^0x[0-9a-fA-F]{130}$' } }), ref('TagResult'), auth);
endpoint('post', '/api/v1/tags/resolve', 'Resolve tag to an expiring Base snapshot', object({ alias: aliasInput, chainId: { const: 8453 } }), ref('TagResolution'), auth);
endpoint('get', '/api/v1/accounts/{id}/history', 'Paginated own token history', null, ref('History'), auth);
spec.paths['/api/v1/accounts/{id}/history'].get.parameters.push(...[
  ['contract', address], ['cursor', { type: 'string', maxLength: 1000 }], ['limit', { type: 'integer', minimum: 1, maximum: 99 }]
].map(([name, schema]) => ({ name, in: 'query', schema })));
endpoint('get', '/api/v1/accounts/{id}/history/{eventId}', 'Own transaction receipt details', null, ref('HistoryEntry'), auth);
spec.paths['/api/v1/accounts/{id}/history/{eventId}'].get.parameters.find(parameter => parameter.name === 'eventId').schema = { type: 'string', pattern: '^(e?[0-9]+|p[0-9a-f-]{36})$' };
schemas.PaymentIntent = object({ id: uuid, accountId: uuid, chainId: { const: 8453 }, contract: address, amountAtomic: atomic, from: address, to: address, recipientKind: { enum: ['address','midori_tag'] }, recipientTag: { type: ['string','null'] }, feeMode: { enum: ['token','sponsored'] }, feeToken: { type: ['string','null'] }, status: { enum: ['preparing','quoted','authorized','submitted','ambiguous','included','confirmed','reverted','reorganized','expired','cancelled','rejected'] }, failureCode: { type: ['string','null'] }, expiresAt: { type: 'string', format: 'date-time' }, createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' }, quote: { type: ['object','null'], additionalProperties: true }, quoteDigest: { type: ['string','null'] }, userOperationHash: { type: ['string','null'] }, transactionHash: { type: ['string','null'] }, actualFeeAtomic: { type: ['string','null'] }, accountingState: { enum: ['pending','settled','review'] } });
schemas.PaymentRequest = object({ idempotencyKey: uuid, contract: address, amountAtomic: { anyOf: [atomic, { const: 'max' }] }, recipient: { oneOf: [object({ kind: { const: 'address' }, address }), object({ kind: { const: 'midori_tag' }, resolutionId: uuid })] }, feeMode: { enum: ['token','sponsored'] }, feeToken: { anyOf: [address, { type: 'null' }] }, maxFeeAtomic: atomic, exchangeOrderId: uuid }, ['idempotencyKey','contract','amountAtomic','recipient','feeMode','feeToken','maxFeeAtomic']);
const nullableReceipt = name => ({ anyOf: [ref(name), { type: 'null' }] });
schemas.ReceiptAmount = object({ value: { type: 'string', pattern: '^[0-9]+(\\.[0-9]+)?$' }, currency: string });
schemas.ReceiptParty = object({ address: string, tag: { type: ['string','null'] } });
schemas.ReceiptDocument = object({ version: { const: 1 }, id: uuid, source: { enum: ['payment','ramp'] }, reference: string, kind: { enum: ['send','receive','buy','sell'] }, symbol: string, status: string, environment: { enum: ['STAGING','PRODUCTION'] }, network: string, amount: nullableReceipt('ReceiptAmount'), paid: nullableReceipt('ReceiptAmount'), received: nullableReceipt('ReceiptAmount'), from: nullableReceipt('ReceiptParty'), to: nullableReceipt('ReceiptParty'), owner: nullableReceipt('ReceiptParty'), date: { type: 'string', format: 'date-time' }, issuedAt: { type: 'string', format: 'date-time' }, transactionHash: { type: ['string','null'] }, midoriFee: nullableReceipt('ReceiptAmount'), networkCost: { anyOf: [ref('ReceiptAmount'), object({ sponsored: { const: true } }), { type: 'null' }] } });
endpoint('post', '/api/v1/accounts/{id}/receipts', 'Publish an own-operation receipt snapshot for a reviewed PNG or PDF', object({ source: { enum: ['payment','ramp'] }, reference: { type: 'string', maxLength: 80 } }), object({ document: ref('ReceiptDocument'), verificationUrl: { type: 'string', format: 'uri' }, digest: string }), { auth: true, status: 201 });
endpoint('post', '/api/v1/receipts/verify', 'Verify a receipt bearer token without disclosing the token in a URL path', object({ token: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' } }), object({ document: ref('ReceiptDocument'), digest: string, currentStatus: { type: ['string','null'] }, checkedAt: { type: 'string', format: 'date-time' } }));
endpoint('post', '/api/v1/accounts/{id}/intents', 'Review an idempotent payment and its network cost', ref('PaymentRequest'), ref('PaymentIntent'), auth);
endpoint('get', '/api/v1/accounts/{id}/intents', 'Restore payment tracking on any device', null, object({ intents: array(ref('PaymentIntent')) }), auth);
endpoint('get', '/api/v1/intents/{id}', 'Track a persisted payment', null, ref('PaymentIntent'), auth);
endpoint('post', '/api/v1/intents/{id}/authorize', 'Authorize the exact quote with the local owner signature', object({ quoteDigest: { type: 'string', pattern: '^[0-9a-f]{64}$' }, signature: { type: 'string', pattern: '^0x[0-9a-fA-F]{130}$' } }), ref('PaymentIntent'), auth);
endpoint('post', '/api/v1/intents/{id}/cancel', 'Cancel an unsigned payment quote', object({}), ref('PaymentIntent'), auth);
schemas.FiatOrder = object({ environment: { enum: ['STAGING','PRODUCTION'] }, id: uuid, accountId: uuid, provider: { const: 'transak' }, kind: { enum: ['buy','sell'] }, status: { enum: ['created','awaiting_payment','processing','completed','failed','refunded','expired'] }, fiatCurrency: { type: 'string', pattern: '^[A-Z]{3}$' }, cryptoCurrency: { enum: ['USDC','USDT','BTC'] }, network: { enum: ['base','bitcoin'] }, walletAddress: string, fiatAmount: { type: ['string','null'] }, cryptoAmount: { type: ['string','null'] }, paymentMethod: { type: ['string','null'] }, transactionHash: { type: ['string','null'] }, failureReason: { type: ['string','null'] }, createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' } });
schemas.FiatOrderWithWidget = object({ ...schemas.FiatOrder.properties, widgetUrl: { type: 'string', format: 'uri' } }, [...schemas.FiatOrder.required, 'widgetUrl']);
schemas.FiatOrderRequest = object({ idempotencyKey: uuid, kind: { enum: ['buy','sell'] }, cryptoCurrency: { enum: ['USDC','USDT','BTC'] }, fiatCurrency: { type: 'string', pattern: '^[A-Z]{3}$' }, fiatAmount: { type: 'string', pattern: '^[0-9]{1,18}(\\.[0-9]{1,18})?$' }, cryptoAmount: { type: 'string', pattern: '^[0-9]{1,18}(\\.[0-9]{1,18})?$' }, paymentMethod: { type: 'string', pattern: '^[a-z0-9_]{1,64}$' } }, ['idempotencyKey','kind','cryptoCurrency','fiatCurrency']);
schemas.RampOptions = object({ products: array({ enum: ['BUY','SELL'] }), environment: { enum: ['STAGING','PRODUCTION'] }, network: { const: 'base' }, assets: array(object({ symbol: { enum: ['USDC','USDT','BTC'] }, network: { enum: ['base','bitcoin'] }, decimals: { type: 'integer' }, roundOff: { type: 'integer' }, chainId: string, buy: { type: 'boolean' }, sell: { type: 'boolean' } }, ['symbol','decimals','roundOff','chainId','buy','sell'])), fiatCurrencies: array(object({ code: string, decimals: { type: 'integer' }, buy: { type: 'boolean' }, sell: { type: 'boolean' } })) });
schemas.ExchangeCurrency = object({ ticker: string, name: string, network: string, contract: { type: ['string','null'] }, decimals: { type: 'integer' }, buy: { type: 'boolean' }, sell: { type: 'boolean' }, extraIdName: { type: ['string','null'] }, address: string, notification: { type: ['string','null'] }, symbol: string }, ['ticker','name','network','contract','decimals','buy','sell','extraIdName','notification']);
schemas.ExchangeQuoteData = object({ provider: { const: 'changelly' }, from: ref('ExchangeCurrency'), to: ref('ExchangeCurrency'), amountFrom: string, amountTo: string, networkFee: string, fee: { type: ['string','null'] }, min: { type: ['string','null'] }, max: { type: ['string','null'] } });
schemas.ExchangeQuote = object({ ...schemas.ExchangeQuoteData.properties, id: uuid, expiresAt: { type: 'string', format: 'date-time' } });
schemas.ExchangeOrder = object({ id: uuid, provider: { const: 'changelly' }, status: { enum: ['creating','uncertain','waiting','confirming','exchanging','sending','finished','failed','refunded','hold','expired','overdue'] }, quote: ref('ExchangeQuoteData'), payoutAddress: string, depositHash: { type: ['string','null'] }, payoutExtraId: { type: ['string','null'] }, paymentIntentId: { anyOf: [uuid, { type: 'null' }] }, depositAddress: { type: ['string','null'] }, providerId: { type: ['string','null'] }, amountTo: { type: ['string','null'] }, payoutHash: { type: ['string','null'] }, createdAt: { type: 'string', format: 'date-time' }, updatedAt: { type: 'string', format: 'date-time' } });
endpoint('get', '/api/v1/accounts/{id}/exchange/options', 'Discover supported sources and destinations inside Midori Wallet', null, object({ providers: array(object({ id: { const: 'changelly' }, name: { const: 'Changelly' }, sources: array(ref('ExchangeCurrency')), destinations: array(ref('ExchangeCurrency')) })) }), auth);
endpoint('post', '/api/v1/accounts/{id}/exchange/quotes', 'Estimate a floating-rate crypto conversion after payout network cost', object({ from: string, to: string, amount: string }), ref('ExchangeQuote'), auth);
endpoint('post', '/api/v1/accounts/{id}/exchange/orders', 'Create an exchange without sending funds', object({ quoteId: uuid, idempotencyKey: uuid, payoutAddress: string, payoutExtraId: string }, ['quoteId','idempotencyKey','payoutAddress']), ref('ExchangeOrder'), auth);
endpoint('get', '/api/v1/accounts/{id}/exchange/orders', 'List own crypto conversions', null, object({ orders: array(ref('ExchangeOrder')) }), auth);
endpoint('get', '/api/v1/exchange/orders/{id}', 'Refresh an own Changelly conversion', null, ref('ExchangeOrder'), auth);
endpoint('get', '/api/v1/ramp/options', 'Supported Transak assets and fiat currencies', null, ref('RampOptions'), auth);
schemas.FiatOrderRequest.oneOf = [{ required: ['fiatAmount'], not: { required: ['cryptoAmount'] } }, { required: ['cryptoAmount'], not: { required: ['fiatAmount'] } }];
schemas.FiatOrderRequest.allOf = [{ if: { properties: { kind: { const: 'sell' } } }, then: { required: ['cryptoAmount'] } }];
endpoint('post', '/api/v1/accounts/{id}/ramp/orders', 'Start a buy or sell order and its one-time widget session', ref('FiatOrderRequest'), ref('FiatOrderWithWidget'), auth);
endpoint('get', '/api/v1/accounts/{id}/ramp/orders', 'List own buy/sell orders', null, object({ orders: array(ref('FiatOrder')) }), auth);
endpoint('post', '/api/v1/ramp/orders/{id}/session', 'Open a fresh checkout session for an existing own order', object({}), ref('FiatOrderWithWidget'), auth);
endpoint('get', '/api/v1/ramp/orders/{id}', 'Track a buy/sell order', null, ref('FiatOrder'), auth);
endpoint('post', '/api/v1/webhooks/transak', 'Transak order status webhook', object({ data: string }, ['data'], true), object({ received: { const: true } }));
endpoint('get', '/api/v1/updates/{platform}/{arch}', 'Verified Midori release manifest', null, object({ enabled: { type: 'boolean' }, update: { type: ['object','null'], additionalProperties: true } }));
spec.paths['/api/v1/updates/{platform}/{arch}'].get.parameters.forEach(parameter => { parameter.schema = { enum: parameter.name === 'platform' ? ['web','linux','darwin','win32','android','ios'] : ['x64','arm64','any'] }; });

// Spark ownership and Changelly Fiat use the same authenticated endpoint builder.
schemas.SparkProof = object({ address: string, depositAddress: string, signature: string, ownerSignature: string });
schemas.SparkAccount = object({ address: string, depositAddress: string, network: { const: "spark" } });
schemas.ChangellyFiatInput = object({ kind: { enum: ["buy", "sell"] }, cryptoCurrency: { enum: ["BTC", "USDC", "USDT"] }, network: { enum: ["bitcoin", "spark", "base"] }, fiatCurrency: string, country: string, state: string, amount: string }, ["kind", "cryptoCurrency", "network", "fiatCurrency", "country", "amount"]);
schemas.ChangellyFiatOptions = object({ provider: { const: "changelly" }, environment: { enum: ["STAGING", "PRODUCTION"] }, countries: array(object({ code: string, name: string, states: array(object({ code: string, name: string })) }, ["code", "name"])), currencies: array(object({ code: string, decimals: { const: 2 } })) });
schemas.ChangellyFiatQuoteData = object({ kind: { enum: ["buy", "sell"] }, cryptoCurrency: { enum: ["BTC", "USDC", "USDT"] }, network: { enum: ["bitcoin", "spark", "base"] }, fiatCurrency: string, country: string, state: string, amount: string, currencyFrom: string, currencyTo: string, walletAddress: string, providerCode: string, paymentMethod: string, amountTo: string, fee: string }, ["kind", "cryptoCurrency", "network", "fiatCurrency", "country", "amount", "currencyFrom", "currencyTo", "walletAddress", "providerCode", "paymentMethod", "amountTo", "fee"]);
schemas.ChangellyFiatQuote = object({ kind: { enum: ["buy", "sell"] }, cryptoCurrency: { enum: ["BTC", "USDC", "USDT"] }, network: { enum: ["bitcoin", "spark", "base"] }, fiatCurrency: string, country: string, state: string, amount: string, currencyFrom: string, currencyTo: string, walletAddress: string, providerCode: string, paymentMethod: string, amountTo: string, fee: string, id: uuid, expiresAt: { type: "string", format: "date-time" } }, ["kind", "cryptoCurrency", "network", "fiatCurrency", "country", "amount", "currencyFrom", "currencyTo", "walletAddress", "providerCode", "paymentMethod", "amountTo", "fee", "id", "expiresAt"]);
schemas.ChangellyFiatOrder = object({ id: uuid, provider: { const: "changelly" }, providerCode: string, environment: { enum: ["STAGING", "PRODUCTION"] }, kind: { enum: ["buy", "sell"] }, cryptoCurrency: { enum: ["BTC", "USDC", "USDT"] }, network: { enum: ["bitcoin", "spark", "base"] }, status: { enum: ["creating", "ambiguous", "created", "awaiting_payment", "processing", "completed", "failed", "refunded", "expired"] }, fiatCurrency: string, fiatAmount: { type: ["string", "null"] }, cryptoAmount: { type: ["string", "null"] }, walletAddress: string, paymentMethod: string, checkoutUrl: { type: ["string", "null"] }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" }, providerOrderId: { type: ["string", "null"] }, quote: ref('ChangellyFiatQuoteData') });
schemas.Configuration.properties.capabilities.properties.rampProvider = { type: "string", enum: ["changelly", "transak", "marketplace"] };
schemas.ChangellyFiatInput.properties.network.enum.push('ethereum');
schemas.ChangellyFiatInput.properties.amountType = { const: 'receive' };
schemas.ChangellyFiatOptions.properties.provider = { enum: ['changelly', 'marketplace'] };
schemas.ChangellyFiatOptions.properties.walletAddress = string;
schemas.ChangellyFiatOptions.properties.providers = array(string);
schemas.ChangellyFiatOptions.properties.partial = { type: 'boolean' };
schemas.ChangellyFiatOptions.properties.currencies.items.properties.decimals = { type: 'integer', minimum: 0, maximum: 4 };
for (const schema of [schemas.ChangellyFiatQuoteData, schemas.ChangellyFiatQuote]) {
  Object.assign(schema.properties, {
    network: { enum: ['bitcoin','spark','base','ethereum'] },
    amountType: { const: 'receive' }, requestedAmount: string,
    gateway: { enum: ['changelly','transak'] },
    environment: { enum: ['STAGING','PRODUCTION'] },
    providerName: string, paymentMethodName: string,
    fee: { type: ['string','null'] },
  });
}
schemas.ChangellyFiatOrder.properties.network.enum.push('ethereum');
schemas.ChangellyFiatOrder.properties.checkoutExpired = { type: 'boolean' };
for (const schema of [schemas.FiatOrder, schemas.FiatOrderWithWidget]) {
  schema.properties.minimumCryptoAmount = string;
  schema.properties.maxFiatAmount = string;
}
schemas.MarketplaceTransakOrder = object({
  ...schemas.FiatOrder.properties, widgetUrl: string, providerCode: { const: 'transak' },
  checkoutUrl: { type: ['string','null'] },
}, [...schemas.FiatOrder.required, 'providerCode', 'checkoutUrl']);
schemas.MarketplaceOrder = { anyOf: [ref('ChangellyFiatOrder'), ref('MarketplaceTransakOrder')] };
schemas.ExchangeCurrency.properties.providerTicker = string;
schemas.ExchangeCurrency.properties.walletNetwork = { const: "spark" };
schemas.ExchangeOrder.properties.depositReference = { type: ["string", "null"] };
endpoint("put", "/api/v1/accounts/{id}/spark", "Register Spark account", ref('SparkProof'), ref('SparkAccount'), auth);
endpoint("post", "/api/v1/exchange/orders/{id}/spark-deposit", "Reserve Spark withdrawal", object({ operationId: uuid }), ref('ExchangeOrder'), auth);
endpoint("post", "/api/v1/accounts/{id}/changelly-fiat/options", "Get fiat marketplace options", object({ kind: { enum: ["buy", "sell"] }, cryptoCurrency: { enum: ["BTC", "USDC", "USDT"] }, network: { enum: ["bitcoin", "spark", "base", "ethereum"] } }), ref('ChangellyFiatOptions'), auth);
endpoint("post", "/api/v1/accounts/{id}/changelly-fiat/quotes", "Quote fiat marketplace order", ref('ChangellyFiatInput'), object({ quotes: array(ref('ChangellyFiatQuote')), partial: { type: 'boolean' } }), auth);
endpoint("post", "/api/v1/accounts/{id}/changelly-fiat/orders", "Create fiat marketplace order", object({ quoteId: uuid, idempotencyKey: uuid }), ref('MarketplaceOrder'), auth);
endpoint("get", "/api/v1/accounts/{id}/changelly-fiat/orders", "List fiat marketplace orders", null, object({ orders: array(ref('MarketplaceOrder')) }), auth);
endpoint("get", "/api/v1/changelly-fiat/orders/{id}", "Get fiat marketplace order", null, ref('MarketplaceOrder'), auth);

const evmHash = { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' };
const evmPayment = { network: { enum: ['ethereum','arbitrum','polygon','avalanche'] }, chainId: { enum: [1,137,42161,43114] }, from: address, to: address, contract: address, symbol: { enum: ['USDC','USDT','USDT0'] }, decimals: { const: 6 }, amountAtomic: atomic, nativeSymbol: { enum: ['ETH','POL','AVAX'] } };
const opQuantity = { type: 'string', pattern: '^0x[0-9a-fA-F]+$' };
const opAddress = { anyOf: [address, { type: 'null' }] };
const opData = { type: 'string', pattern: '^0x[0-9a-fA-F]*$' };
schemas.EvmOperation = object({ sender: address, nonce: opQuantity, callGasLimit: opQuantity, verificationGasLimit: opQuantity, preVerificationGas: opQuantity, maxFeePerGas: opQuantity, maxPriorityFeePerGas: opQuantity, factory: opAddress, factoryData: { anyOf: [opData, { type: 'null' }] }, callData: opData, paymaster: { type: 'null' }, paymasterData: { type: 'null' }, signature: opData });
schemas.EvmPayment = object(evmPayment);
schemas.EvmQuote = object({ ...evmPayment, nonce: atomic,operation: ref('EvmOperation'),maxFeeAtomic: atomic,expiresAt: { type: 'string',format: 'date-time' }, exchangeOrderId: uuid }, [...Object.keys(evmPayment), 'nonce', 'operation', 'maxFeeAtomic', 'expiresAt']);
schemas.EvmStatus = object({ hash: evmHash,transactionHash: evmHash,status: { enum: ['ambiguous','submitted','pending','confirmed','reverted'] },confirmations: atomic },['hash','status']);
schemas.EvmTransfer = object({ hash: evmHash,quote: ref('EvmQuote'),transactionHash: evmHash,confirmations: atomic,status: { enum: ['ambiguous','submitted','pending','confirmed','reverted'] },createdAt: { type: 'string',format: 'date-time' } },['hash','quote','status','createdAt']);
schemas.EvmEntry = object({ id: { type: 'string',pattern: '^0x[0-9a-fA-F]{64}:0x[0-9a-fA-F]+$' },transactionHash: evmHash,contract: address,from: address,to: address,amountAtomic: atomic,timestamp: { type: 'string',format: 'date-time' },status: { enum: ['confirmed','pending'] },incoming: { type: 'boolean' },blockNumber: { type: 'integer',minimum: 0 } },['id','transactionHash','contract','from','to','amountAtomic','timestamp','status','incoming']);
const evmContract = [
 ['balance',object({contract: address}),object({network: string,chainId: {type:'integer'},contract: address,address,readAt:{type:'string',format:'date-time'},balanceAtomic:atomic,nativeBalanceAtomic:atomic,blockNumber:atomic})],
  ['quote',object({contract:address,to:address,amountAtomic:atomic,exchangeOrderId:uuid},['contract','to','amountAtomic']),ref('EvmQuote')],
 ['broadcast',object({raw:{type:'string',pattern:'^0x[0-9a-fA-F]+$',maxLength:16384}}),ref('EvmStatus')],
 ['retry',object({hash:evmHash}),ref('EvmStatus')],
 ['status',object({hash:evmHash}),ref('EvmStatus')],
 ['pending',object({}),object({transfer:{anyOf:[ref('EvmTransfer'),{type:'null'}]}})],
 ['transaction',object({contract:address,reference:{type:'string',pattern:'^0x[0-9a-fA-F]{64}:0x[0-9a-fA-F]+$'}}),ref('EvmEntry')],
 ['history',object({contract:address,cursor:atomic},['contract']),object({transactions:array(ref('EvmEntry')),cursor:atomic,hasMore:{type:'boolean'},indexing:object({enabled:{const:true},status:{enum:['backfilling','caught_up']}})},['transactions','hasMore','indexing'])],
];
for (const [action,request,response] of evmContract) {
 const path = `/api/v1/accounts/{id}/evm/{network}/${action}`;
 endpoint('post',path,`EVM ${action}`,request,response,auth);
 spec.paths[path].post.parameters.find(parameter=>parameter.name==='network').schema=evmPayment.network;
}

await writeFile(new URL('../openapi.json', import.meta.url), JSON.stringify(spec, null, 2) + '\n');
