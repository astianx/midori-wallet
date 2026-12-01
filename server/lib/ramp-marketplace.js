import { fiatPrecision } from './ramp-receive.js';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { parseUnits } from 'ethers';
import { changellyFiatService } from './changelly-fiat-service.js';
import { transakClient } from './transak.js';
import { rampService } from './ramp.js';
import { bitcoinAddress } from './bitcoin.js';
import { account } from './repositories.js';
import { ApiError, exactKeys, requireValue } from './errors.js';
import { exchangeDecimal } from './changelly.js';
import { uuidPattern } from './crypto.js';

export function rankRampQuotes(quotes) {
  return quotes.sort((a, b) => {
    if (a.environment !== b.environment) return a.environment === 'PRODUCTION' ? -1 : 1;
    if (a.amountType === 'receive' && b.amountType === 'receive') {
      const x = parseUnits(a.amount, 36), y = parseUnits(b.amount, 36);
      if (x !== y) return x < y ? -1 : 1;
    }
    const x = parseUnits(a.amountTo, 36), y = parseUnits(b.amountTo, 36);
    return x > y ? -1 : x < y ? 1 : a.id.localeCompare(b.id);
  });
}
export function rampMarketplace(db, config, fiatProvider, directProvider = transakClient(config, fetch, db)) {
  const useDirect = config.transakEnabled && (!config.changellyFiatEnabled || config.changellyFiatEnvironment !== 'PRODUCTION' || config.transakEnvironment === 'PRODUCTION');
  const fiat = changellyFiatService(db, config, fiatProvider), direct = rampService(db, config, directProvider);
  const directOrder = row => ({ ...row, providerCode: 'transak', checkoutUrl: row.widgetUrl || null });
  return {
    async options(walletId, accountId, body) {
      exactKeys(body, ['kind','cryptoCurrency','network']);
      requireValue(['buy','sell'].includes(body.kind), 'Invalid flow');
      const saved = await account(db, walletId, accountId);
      const results = await Promise.allSettled([
        config.changellyFiatEnabled ? fiat.options(walletId, accountId, body) : Promise.resolve(null),
        useDirect ? direct.options() : Promise.resolve(null),
      ]);
      const changelly = results[0].status === 'fulfilled' ? results[0].value : null;
      const transak = results[1].status === 'fulfilled' ? results[1].value : null;
      if (!changelly && !transak) throw new ApiError(503, 'RAMP_PROVIDER_UNAVAILABLE', 'Providers are temporarily unavailable');
      const asset = transak?.assets.find(item => item.symbol === body.cryptoCurrency && (item.network || 'base') === body.network && item[body.kind]);
      const fiats = asset ? transak.fiatCurrencies.filter(item => item[body.kind]) : [];
      const countries = new Map((changelly?.countries || []).map(item => [item.code, item]));
      const currencies = new Map((changelly?.currencies || []).map(item => [item.code, item]));
      for (const item of fiats) {
        currencies.set(item.code, { code: item.code, decimals: item.decimals });
        for (const code of item.countries || []) if (!countries.has(code)) countries.set(code, { code, name: code });
      }
      return { provider: 'marketplace', environment: changelly?.environment || transak?.environment, walletAddress: changelly?.walletAddress || saved.address, countries: [...countries.values()], currencies: [...currencies.values()], providers: [changelly?.countries.length ? 'changelly' : null, asset ? 'transak' : null].filter(Boolean), partial: results.some(item => item.status === 'rejected') };
    },
    async quote(walletId, accountId, body, ip) {
      exactKeys(body, ['kind','cryptoCurrency','network','fiatCurrency','country','amount'], ['state','amountType']);
      requireValue(body.amountType === undefined || body.kind === 'buy' && body.amountType === 'receive', 'Invalid amount type');
      requireValue(['buy','sell'].includes(body.kind) && ['USDC','USDT','BTC'].includes(body.cryptoCurrency) && ['base','bitcoin','spark','ethereum'].includes(body.network) && /^[A-Z]{3}$/.test(body.fiatCurrency) && /^[A-Z]{2}$/.test(body.country) && isIP(ip) && exchangeDecimal(body.amount) && parseUnits(body.amount,36) > 0n, 'Invalid quote');
      requireValue(body.state === undefined || typeof body.state === 'string' && /^[A-Z0-9-]{1,12}$/.test(body.state), 'Invalid region');
      try { parseUnits(body.amount, body.kind === 'buy' && body.amountType !== 'receive' ? fiatPrecision(body.fiatCurrency) : body.cryptoCurrency === 'BTC' ? 8 : 6); } catch { throw new ApiError(400, 'INVALID_REQUEST', 'Invalid precision'); }
      const saved = await account(db, walletId, accountId);
      const results = await Promise.allSettled([
        config.changellyFiatEnabled ? fiat.quote(walletId, accountId, body, ip) : Promise.resolve({ quotes: [] }),
        useDirect && body.network !== 'spark' ? directProvider.quotes(body, ip) : Promise.resolve([]),
      ]);
      if (results.every(item => item.status === 'rejected')) throw new ApiError(503, 'RAMP_PROVIDER_UNAVAILABLE', 'Providers are temporarily unavailable');
      const quotes = results[0].status === 'fulfilled' ? results[0].value.quotes : [];
      if (results[1].status === 'fulfilled') for (const item of results[1].value) {
        const q = { ...item, currencyFrom: body.kind === 'buy' ? body.fiatCurrency : body.cryptoCurrency, currencyTo: body.kind === 'buy' ? body.cryptoCurrency : body.fiatCurrency, walletAddress: body.network === 'bitcoin' ? await bitcoinAddress(db,walletId,accountId) : saved.address };
        requireValue(q.walletAddress, 'Unsupported wallet');
        const id = randomUUID();
        const result = await db.query('INSERT INTO changelly_fiat_quotes(id,wallet_id,account_id,quote) VALUES($1,$2,$3,$4) RETURNING expires_at', [id,walletId,accountId,q]);
        quotes.push({ ...q, id, expiresAt: result.rows[0].expires_at });
      }
      return { quotes: rankRampQuotes(quotes), partial: results.some(item => item.status === 'rejected') || !!(results[0].status === 'fulfilled' && results[0].value.partial) };
    },
    async create(walletId, accountId, body, ip) {
      exactKeys(body, ['quoteId','idempotencyKey']);
      requireValue(uuidPattern.test(body.quoteId) && uuidPattern.test(body.idempotencyKey), 'Invalid order');
      await account(db, walletId, accountId);
      const row = (await db.query('SELECT *,expires_at>clock_timestamp() AS valid FROM changelly_fiat_quotes WHERE id=$1 AND wallet_id=$2 AND account_id=$3', [body.quoteId,walletId,accountId])).rows[0];
      if (!row) throw new ApiError(409, 'QUOTE_EXPIRED', 'Review this order again');
      if (row.quote.gateway !== 'transak') return fiat.create(walletId,accountId,body,ip);
      const previous = (await db.query('SELECT quote_id FROM fiat_orders WHERE wallet_id=$1 AND idempotency_key=$2', [walletId,body.idempotencyKey])).rows[0];
      requireValue(!previous || previous.quote_id === body.quoteId, 'Order key already used');
      if (!previous && !row.valid) throw new ApiError(409, 'QUOTE_EXPIRED', 'Review this order again');
      const q = row.quote;
      if (!previous && q.amountType === 'receive') {
        const current = (await directProvider.quotes({ ...q, amount: q.requestedAmount }, ip)).find(item => item.paymentMethod === q.paymentMethod && item.amountType === 'receive');
        if (!current || parseUnits(current.amountTo, 36) < parseUnits(q.requestedAmount, 36) || parseUnits(current.amount, 36) > parseUnits(q.amount, 36)) throw new ApiError(409, 'QUOTE_EXPIRED', 'Review this order again');
      }
      return directOrder(await direct.create({ wallet_id: walletId }, accountId, { idempotencyKey: body.idempotencyKey, kind: q.kind, cryptoCurrency: q.cryptoCurrency, fiatCurrency: q.fiatCurrency, [q.kind === 'buy' && q.amountType !== 'receive' ? 'fiatAmount' : 'cryptoAmount']: q.requestedAmount || q.amount, paymentMethod: q.paymentMethod }, ip, body.quoteId));
    },
    async get(walletId, id) { try { return await fiat.get(walletId,id); } catch (error) { if (error.status !== 404) throw error; return directOrder(await direct.get(walletId,id)); } },
    async list(walletId, accountId) { const [a,b] = await Promise.all([fiat.list(walletId,accountId), direct.list(walletId,accountId)]); return { orders: [...a.orders,...b.orders.map(directOrder)].sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,50) }; },
    reconcile: () => fiat.reconcile(),
  };
}
