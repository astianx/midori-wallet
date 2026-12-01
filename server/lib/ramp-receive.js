import { formatUnits, parseUnits } from 'ethers';

const zeroDecimals = new Set(['BIF','CLP','DJF','GNF','ISK','JPY','KMF','KRW','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF']);
const threeDecimals = new Set(['BHD','IQD','JOD','KWD','LYD','OMR','TND']);
export const fiatPrecision = code => zeroDecimals.has(code) ? 0 : threeDecimals.has(code) ? 3 : ['CLF','UYW'].includes(code) ? 4 : 2;

const ceil = (numerator, denominator) => {
  if (denominator < 0n) return ceil(-numerator, -denominator);
  return numerator >= 0n ? (numerator + denominator - 1n) / denominator : numerator / denominator;
};

// Invert actual provider quotes; rounding the fiat charge up must never round the receipt down.
export async function quoteForReceipt(targetAmount, initial, read, decimals = 2) {
  const target = parseUnits(targetAmount, 36);
  let current = initial, previous, best;
  const seen = new Set();
  for (let attempt = 0; attempt < 5; attempt++) {
    if (!current) return null;
    const paid = parseUnits(current.amount, decimals), received = parseUnits(current.amountTo, 36);
    if (paid <= 0n || received <= 0n || seen.has(paid.toString())) return null;
    seen.add(paid.toString());
    if (received >= target && (!best || paid < parseUnits(best.amount, decimals))) best = current;
    if (received === target) return current;
    if (previous && best && received < target && parseUnits(best.amount, decimals) - paid === 1n) return best;
    let next;
    if (previous) {
      const deltaPaid = paid - previous.paid, deltaReceived = received - previous.received;
      if (deltaPaid === 0n || deltaReceived === 0n || (deltaPaid > 0n) !== (deltaReceived > 0n)) return null;
      next = paid + ceil((target - received) * deltaPaid, deltaReceived);
    } else next = ceil(paid * target, received);
    if (next === paid) next = received < target ? paid + 1n : paid - 1n;
    if (next <= 0n) return null;
    if (seen.has(next.toString())) {
      if (best && parseUnits(best.amount, decimals) === next && received < target) return best;
      if (!best || parseUnits(best.amount, decimals) !== paid) return null;
      next = paid - 1n;
      if (seen.has(next.toString())) return null;
    }
    previous = { paid, received };
    current = await read(formatUnits(next, decimals));
  }
  return null;
}
