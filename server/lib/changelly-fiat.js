import { createPrivateKey, sign } from 'node:crypto';
import { ApiError } from './errors.js';

const origin = 'https://fiat-api.changelly.com';
export function fiatCredentials(secret, apiKey) {
  try {
    if (typeof secret !== 'string' || typeof apiKey !== 'string' || !/^[a-f0-9]{64}$/i.test(apiKey)) throw new Error();
    const text = secret.trim().replace(/\\n/g, '\n');
    const key = text.startsWith('-----BEGIN ') ? createPrivateKey(text) : /^[a-f0-9]+$/i.test(text) ? createPrivateKey({ key: Buffer.from(text, 'hex'), format: 'der', type: 'pkcs8' }) : createPrivateKey(Buffer.from(text, 'base64').toString('utf8'));
    if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 2048) throw new Error();
    return { key, apiKey };
  } catch { throw new Error('CHANGELLY_FIAT_API_SECRET must contain the complete RSA private key, including both parts supplied by Changelly'); }
}
export function changellyFiatClient(config, fetchImpl = fetch) {
  let credentials;
  let nextRequest = 0;
  let queue = Promise.resolve();
  const request = async (method, path, query = {}, data, signal) => {
    const slot = queue.then(async () => {
      if (signal?.aborted) return;
      const wait = nextRequest - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      nextRequest = Date.now() + 550;
    });
    queue = slot.catch(() => {});
    await slot;
    if (signal?.aborted) throw new ApiError(503, 'RAMP_PROVIDER_UNAVAILABLE', 'Quote calculation timed out');
    credentials ??= fiatCredentials(config.changellyFiatApiSecret, config.changellyFiatApiKey);
    const url = new URL(`/v1/${path}`, origin);
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') url.searchParams.set(key, value);
    const body = JSON.stringify(data || {});
    let response;
    try { response = await fetchImpl(url.href, { method, redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]), headers: { 'Content-Type': 'application/json', 'X-Api-Key': credentials.apiKey, 'X-Api-Signature': sign('sha256', Buffer.from(url.href + body), credentials.key).toString('base64') }, ...(method === 'POST' ? { body } : {}) }); }
    catch { throw new ApiError(503, 'RAMP_PROVIDER_UNAVAILABLE', 'Changelly Fiat is temporarily unavailable'); }
    const value = await response.json().catch(() => null);
    if (!response.ok || !value || value.errorType) throw new ApiError(response.status === 401 ? 503 : 502, response.status === 401 ? 'RAMP_CREDENTIALS_UNAVAILABLE' : 'RAMP_PROVIDER_UNAVAILABLE', 'Changelly Fiat could not confirm the request');
    return value;
  };
  return {
    providers: () => request('GET', 'providers'),
    validate: data => request('POST', 'validate-address', {}, data),
    countries: kind => request('GET', 'available-countries', { supportedFlow: kind }),
    currencies: kind => request('GET', 'currencies', { supportedFlow: kind }),
    offers: (kind, query, options = {}) => request('GET', kind === 'sell' ? 'sell/offers' : 'offers', query, undefined, options.signal),
    create: (kind, data) => request('POST', kind === 'sell' ? 'sell/orders' : 'orders', {}, data),
    resolveCheckout: value => resolveFiatCheckout(value, config.changellyFiatEnvironment, fetchImpl),
    orders: externalOrderId => request('GET', 'orders', { externalOrderId, limit: '2' }),
  };
}
export { fiatCheckoutOrigins, fiatCheckoutUrl } from '../../config/ramp-checkout.js';
import { fiatCheckoutUrl } from '../../config/ramp-checkout.js';
// Consume Changelly's one-use gateway once and retain the validated provider URL for resume.
export async function resolveFiatCheckout(value, environment, fetchImpl = fetch) {
  const checkout = fiatCheckoutUrl(value, environment);
  if (!checkout) throw new ApiError(502, 'RAMP_PROVIDER_UNAVAILABLE', 'Unsupported checkout');
  if (new URL(checkout).origin !== 'https://web-api-v2.changelly.com') return checkout;
  const response = await fetchImpl(checkout, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (response.status === 410) return null;
  const location = response.headers.get('location');
  const target = location && fiatCheckoutUrl(new URL(location, checkout).href, environment);
  if (![301,302,303,307,308].includes(response.status) || !target || new URL(target).origin === 'https://web-api-v2.changelly.com') throw new ApiError(502, 'RAMP_PROVIDER_UNAVAILABLE', 'Unsupported checkout redirect');
  return target;
}
