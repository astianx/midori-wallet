// Only provider-owned HTTPS checkout origins are opened by the clients. No wildcard hosts.
export const fiatCheckoutOrigins = Object.freeze(['https://changelly.com','https://buy.moonpay.com','https://sell.moonpay.com','https://widget.paybis.com','https://app.topperpay.com','https://checkout.banxa.com','https://global.transak.com','https://pay.sendwyre.com','https://buy.wert.io']);
export function fiatCheckoutUrl(value, environment) {
  try {
    const url = new URL(value);
    const gateway = url.origin === 'https://web-api-v2.changelly.com' && /^\/public\/f2c\/redirect\/transactions\/[0-9a-f-]{36}\/provider\/?$/i.test(url.pathname);
    if (url.username || url.password || !fiatCheckoutOrigins.includes(url.origin) && !gateway) return null;
    const sandbox = url.origin === 'https://changelly.com' && /^\/(buy|sell)\/?$/.test(url.pathname);
    if (environment === 'STAGING' && !sandbox || environment === 'PRODUCTION' && (sandbox || url.hostname.includes('sandbox'))) return null;
    return url.href;
  } catch { return null; }
}


export function canEmbedCheckout(offer, moonpayFrameEnabled = false) {
  return offer.providerCode !== 'moonpay' || moonpayFrameEnabled;
}
export function inAppPaymentMethod(offer, runtime, moonpayFrameEnabled = false) {
  return offer.providerCode !== 'moonpay' || runtime === 'web' && !moonpayFrameEnabled || !/apple|google/i.test(offer.paymentMethod);
}
