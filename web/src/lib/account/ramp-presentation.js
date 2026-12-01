import { Amount } from './domain.js';

export const isPendingRampOrder = order => ['creating','ambiguous','created', 'awaiting_payment', 'processing'].includes(order.status);
export function rampAmount(value, currency) {
  if (value == null || !currency) return '—';
  try { return `${Amount.fromString(String(value), 18).toString()} ${currency}`; } catch { return '—'; }
}
export function rampStatus(order, t) {
  return t({ creating:'Processing', ambiguous:'Checking', created: 'Started', awaiting_payment: 'Awaiting payment', processing: 'Processing', completed: 'Completed', failed: 'Failed', refunded: 'Refunded', expired: 'Expired' }[order.status] || 'Unavailable');
}
export function rampStatusMessage(order, t) {
  if (order.checkoutExpired) return t('This payment link expired. Check the order in Activity before starting again.');
  if (['creating','ambiguous'].includes(order.status)) return t('We could not confirm that checkout started. Check this order before trying again.');
  return t(order.status === 'completed' ? 'Your wallet balance updates separately.' : order.status === 'refunded' ? 'Check your original payment method.' : 'We have not confirmed completion. Check the latest order status.');
}
export const rampNetwork = (environment, network = 'base') => network === 'bitcoin' ? 'Bitcoin' : network === 'spark' ? 'Bitcoin ↔ Spark' : network === 'ethereum' ? 'Ethereum' : network === 'base' ? environment === 'STAGING' ? 'Base Sepolia' : environment === 'PRODUCTION' ? 'Base' : '—' : '—';
export function rampAssetSupported(options, asset, kind) {
  if (!options?.products?.includes(kind.toUpperCase()) || !asset?.[kind]) return false;
  if (asset.symbol === 'BTC') return asset.network === 'bitcoin' && asset.decimals === 8;
  if (options.network !== 'base') return false;
  if (options.environment === 'STAGING') return asset.symbol === 'USDC' && String(asset.chainId) === '84532';
  return options.environment === 'PRODUCTION' && String(asset.chainId) === '8453' && asset.decimals === 6;
}

export function rampProvider(item) {
  if (item.gateway === 'transak' || item.provider === 'transak') return 'Transak';
  const name = item.providerName || ({ moonpay: 'MoonPay', banxa: 'Banxa', transak: 'Transak', wert: 'Wert', paybis: 'Paybis', topper: 'Topper' })[item.providerCode] || item.providerCode;
  return `Changelly · ${name}`;
}
