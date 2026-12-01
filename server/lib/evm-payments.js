import { stablecoinNetwork } from '../../config/stablecoin-networks.js';
import { inspectEvmTransfer, evmSame } from '../../packages/wallet-core/src/evm.js';
import { parseUnits } from 'ethers';
import { uuidPattern } from './crypto.js';
import { ApiError, exactKeys, requireValue } from './errors.js';
const pendingError = () => new ApiError(409, 'PAYMENT_ALREADY_PENDING', 'A payment is still being confirmed');
export function evmPaymentService(db, gateway) {
  const present = row => row ? { hash: row.hash, quote: row.payment, status: row.status, createdAt: row.created_at } : null;
  async function exchange(connection, accountId, network, payment, hash) {
    requireValue(uuidPattern.test(payment.exchangeOrderId || ''), 'Invalid exchange ID');
    const { rows } = await connection.query(`SELECT o.*,q.quote FROM exchange_orders o JOIN exchange_quotes q ON q.id=o.quote_id WHERE o.id=$1 AND o.account_id=$2${hash ? ' FOR UPDATE OF o' : ''}`, [payment.exchangeOrderId,accountId]);
    const order = rows[0];
    if (!order || order.status !== 'waiting' || order.quote.from.network.toLowerCase() !== network || !evmSame(order.quote.from.contract,payment.contract) || !evmSame(order.payin_address,payment.to) || typeof payment.amountAtomic !== 'string' || !/^[1-9][0-9]*$/.test(payment.amountAtomic) || parseUnits(order.quote.amountFrom,order.quote.from.decimals) !== BigInt(payment.amountAtomic) || order.evm_deposit_hash && order.evm_deposit_hash !== hash) throw new ApiError(409,'PAYMENT_CHANGED','The exchange deposit changed or is already being confirmed');
    return order;
  }
  async function status(accountId, network, descriptor, hash) {
    const { rows } = await db.query('SELECT payment FROM evm_transfers WHERE account_id=$1 AND network=$2 AND account_address=$3 AND hash=$4', [accountId, network, descriptor.address.toLowerCase(), hash.toLowerCase()]);
    if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Payment not found');
    const result = await gateway.status(network, descriptor, hash, rows[0].payment);
    await db.query('UPDATE evm_transfers SET status=$4,updated_at=clock_timestamp() WHERE account_id=$1 AND network=$2 AND hash=$3', [accountId, network, hash.toLowerCase(), result.status]);
    return result;
  }
  async function pending(accountId, network, descriptor) {
    const { rows } = await db.query("SELECT * FROM evm_transfers WHERE account_id=$1 AND network=$2 AND account_address=$3 AND status NOT IN ('confirmed','reverted') ORDER BY nonce LIMIT 1", [accountId, network, descriptor.address.toLowerCase()]);
    if (!rows.length) return { transfer: null };
    let result;
    try { result = await status(accountId, network, descriptor, rows[0].hash); } catch { return { transfer: present(rows[0]) }; }
    return { transfer: ['confirmed','reverted'].includes(result.status) ? null : { ...present(rows[0]), ...result } };
  }
  return {
    pending, status,
    async retry(accountId, network, descriptor, body) {
      exactKeys(body, ['hash']);
      const { rows } = await db.query('SELECT raw_transaction FROM evm_transfers WHERE account_id=$1 AND network=$2 AND account_address=$3 AND hash=$4', [accountId, network, descriptor.address.toLowerCase(), body.hash]);
      if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Payment not found');
      return this.broadcast(accountId, network, descriptor, { raw: rows[0].raw_transaction });
    },
    async quote(accountId, network, descriptor, body) {
      if ((await pending(accountId, network, descriptor)).transfer) throw pendingError();
      exactKeys(body, ['contract','to','amountAtomic'], ['exchangeOrderId']);
      if (body.exchangeOrderId) await exchange(db,accountId,network,body);
      const { exchangeOrderId, ...request } = body;
      const quote = await gateway.quote(network, descriptor, request);
      return { ...quote, ...(exchangeOrderId ? {exchangeOrderId} : {}) };
    },
    async broadcast(accountId, networkId, descriptor, body) {
      exactKeys(body, ['raw']);
      const network = stablecoinNetwork(networkId);
      let parsed;
      try { parsed = inspectEvmTransfer(body.raw, network, descriptor); } catch { throw new ApiError(400, 'INVALID_REQUEST', 'Invalid signed transfer'); }
      const payment = parsed.quote, address = descriptor.address.toLowerCase();
      await db.transaction(async client => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,81043))', [`${accountId}:${networkId}:${address}`]);
        const { rows } = await client.query("SELECT hash FROM evm_transfers WHERE account_id=$1 AND network=$2 AND account_address=$3 AND (nonce=$4 OR status NOT IN ('confirmed','reverted'))", [accountId, networkId, address, parsed.operation.nonce.toString()]);
        if (rows.some(row => row.hash !== parsed.hash)) throw pendingError();
        if (payment.exchangeOrderId) {
          const order = await exchange(client,accountId,networkId,payment,parsed.hash);
          await client.query('UPDATE exchange_orders SET evm_deposit_hash=$2,updated_at=clock_timestamp() WHERE id=$1',[order.id,parsed.hash]);
        }
        await client.query("INSERT INTO evm_transfers(account_id,network,chain_id,nonce,hash,contract,raw_transaction,payment,status,account_address) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'ambiguous',$9) ON CONFLICT DO NOTHING", [accountId, networkId, network.chainId, parsed.operation.nonce.toString(), parsed.hash, parsed.asset.contract, body.raw, payment, address]);
      });
      let result;
      try { result = await gateway.broadcast(networkId, descriptor, body); } catch { return { hash: parsed.hash, status: 'ambiguous' }; }
      await db.query('UPDATE evm_transfers SET status=$3,updated_at=clock_timestamp() WHERE account_id=$1 AND hash=$2', [accountId, parsed.hash, result.status]);
      return result;
    },
  };
}
