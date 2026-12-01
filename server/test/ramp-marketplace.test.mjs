import test from 'node:test';
import assert from 'node:assert/strict';
import { rankRampQuotes } from '../lib/ramp-marketplace.js';
import { transakClient } from '../lib/transak.js';
import { rampNetwork } from '../../web/src/lib/account/ramp-presentation.js';

test('fiat checkout labels Ethereum deposits without calling them Base', () => {
  assert.equal(rampNetwork('PRODUCTION', 'ethereum'), 'Ethereum');
  assert.equal(rampNetwork('PRODUCTION', 'base'), 'Base');
  assert.equal(rampNetwork('STAGING', 'base'), 'Base Sepolia');
  assert.equal(rampNetwork('PRODUCTION', 'spark'), 'Bitcoin ↔ Spark');
});

test('provider ranking uses exact net receipts and keeps sandbox behind production', () => {
  const quote = (id, amountTo, environment = 'PRODUCTION') => ({ id, amountTo, environment });
  const result = rankRampQuotes([quote('c','99999999','STAGING'),quote('a','1.000000000000000001'),quote('b','1.000000000000000002')]);
  assert.deepEqual(result.map(item=>item.id), ['b','a','c']);
});
test('Transak quotes preserve JSON amount precision and verify pair, amount and payment method', async () => {
  const config = { transakEnvironment: 'PRODUCTION', transakApiKey: 'test', transakApiSecret: 'secret' };
  const client = transakClient(config, async (url, init) => {
    assert.equal(init.headers['x-api-key'], 'test');
    assert.equal(new URL(url).searchParams.get('quoteCountryCode'), 'CO');
    return { ok: true, text: async () => '{"response":{"fiatCurrency":"USD","cryptoCurrency":"USDC","network":"base","isBuyOrSell":"BUY","paymentMethod":"credit_debit_card","fiatAmount":100,"cryptoAmount":97.123456,"totalFee":2.876544}}' };
  });
  client.options = async () => ({ assets: [{symbol:'USDC',network:'base',buy:true}], fiatCurrencies:[{code:'USD',buy:true,countries:['CO'],paymentMethods:[{id:'credit_debit_card',name:'Card',buy:true}]}] });
  const body = {kind:'buy',cryptoCurrency:'USDC',network:'base',fiatCurrency:'USD',country:'CO',amount:'100'};
  const q = await client.quotes(body,'127.0.0.1');
  assert.equal(q[0].amountTo, '97.123456'); assert.equal(q[0].fee,'2.876544');
  assert.deepEqual(await client.quotes({...body,country:'DE'},'127.0.0.1'),[]);
  assert.deepEqual(await client.quotes({...body,amount:'101'},'127.0.0.1'),[]);
});


test('receipt-led ranking compares total charges and keeps production first', () => {
  const q = (id, amount, amountTo = '100', environment = 'PRODUCTION') => ({ id, amount, amountTo, amountType: 'receive', environment });
  assert.deepEqual(rankRampQuotes([q('large', '108', '101'), q('cheap', '106.999999999999999999'), q('near', '107'), q('sandbox', '1', '100', 'STAGING')]).map(q => q.id), ['cheap', 'near', 'large', 'sandbox']);
});

test('receipt quote adds real fixed and variable costs without reducing the target', async () => {
  const { quoteForReceipt } = await import('../lib/ramp-receive.js');
  const { parseUnits, formatUnits } = await import('ethers');
  const read = async amount => ({ amount, amountTo: formatUnits((parseUnits(amount, 2) - 350n) * 9600n, 6) });
  const result = await quoteForReceipt('100', await read('100'), read);
  assert.equal(result.amount, '107.67');
  assert.ok(parseUnits(result.amountTo, 6) >= parseUnits('100', 6));
  assert.ok(parseUnits((await read('107.66')).amountTo, 6) < parseUnits('100', 6));
});

test('receipt quote keeps satoshi precision and fails closed for missing or unstable offers', async () => {
  const { quoteForReceipt } = await import('../lib/ramp-receive.js');
  const { parseUnits, formatUnits } = await import('ethers');
  const read = async amount => ({ amount, amountTo: formatUnits((parseUnits(amount, 2) - 300n) / 100n, 8) });
  const result = await quoteForReceipt('0.00012345', await read('100'), read);
  assert.equal(result.amountTo, '0.00012345');
  assert.equal(await quoteForReceipt('100', {amount:'100',amountTo:'92'}, async()=>null), null);
  assert.equal(await quoteForReceipt('100', {amount:'100',amountTo:'92'}, async amount=>({amount,amountTo:'91'})), null);
});

test('Transak receipt quote requests crypto units and validates the exact target and total', async () => {
  const body = { kind: 'buy', cryptoCurrency: 'USDC', network: 'base', fiatCurrency: 'USD', country: 'CO', amount: '100', amountType: 'receive' };
  let returned = '100', fiat = '108.50';
  const client = transakClient({ transakEnvironment: 'PRODUCTION', transakApiKey: 'test' }, async url => {
    assert.equal(new URL(url).searchParams.get('cryptoAmount'), '100');
    assert.equal(new URL(url).searchParams.has('fiatAmount'), false);
    return { ok: true, text: async () => JSON.stringify({ response: { fiatCurrency:'USD',cryptoCurrency:'USDC',network:'base',isBuyOrSell:'BUY',paymentMethod:'card',fiatAmount:fiat,cryptoAmount:returned,totalFee:'3.5' } }) };
  });
  client.options = async () => ({ assets:[{symbol:'USDC',network:'base',buy:true}],fiatCurrencies:[{code:'USD',decimals:2,buy:true,countries:['CO'],paymentMethods:[{id:'card',name:'Card',buy:true}]}] });
  const [q] = await client.quotes(body, '127.0.0.1');
  assert.equal(q.amount, '108.50'); assert.equal(q.amountTo, '100'); assert.equal(q.requestedAmount, '100');
  returned = '99.999999'; assert.deepEqual(await client.quotes(body, '127.0.0.1'), []);
  returned = '100'; fiat = '-1'; assert.deepEqual(await client.quotes(body, '127.0.0.1'), []);
});


test('Transak receipt quotes map the selected Bitcoin wallet to the provider mainnet', async () => {
  const client = transakClient({transakEnvironment:'PRODUCTION',transakApiKey:'test'}, async url => {
    assert.equal(new URL(url).searchParams.get('network'),'mainnet');
    assert.equal(new URL(url).searchParams.get('cryptoAmount'),'0.00123456');
    return{ok:true,text:async()=>' {"response":{"fiatCurrency":"USD","cryptoCurrency":"BTC","network":"mainnet","isBuyOrSell":"BUY","paymentMethod":"card","fiatAmount":"150.33","cryptoAmount":"0.00123456","totalFee":"3.5"}}'};
  });
  client.options=async()=>({assets:[{symbol:'BTC',network:'bitcoin',buy:true}],fiatCurrencies:[{code:'USD',decimals:2,buy:true,countries:['CO'],paymentMethods:[{id:'card',name:'Card',buy:true}]}]});
  const [quote]=await client.quotes({kind:'buy',cryptoCurrency:'BTC',network:'bitcoin',fiatCurrency:'USD',country:'CO',amount:'0.00123456',amountType:'receive'},'127.0.0.1');
  assert.equal(quote.network,'bitcoin');assert.equal(quote.amountTo,'0.00123456');assert.equal(quote.amount,'150.33');
});


test('receipt charge respects zero and three decimal fiat currencies', async () => {
  const {quoteForReceipt,fiatPrecision}=await import('../lib/ramp-receive.js');
  const {formatUnits,parseUnits}=await import('ethers');
  assert.equal(fiatPrecision('JPY'),0);assert.equal(fiatPrecision('KWD'),3);assert.equal(fiatPrecision('USD'),2);
  for(const decimals of [0,3]){
    const factor=10n**BigInt(decimals);
    const read=async amount=>({amount,amountTo:formatUnits((parseUnits(amount,decimals)-3n*factor)*1000000n/factor,6)});
    const q=await quoteForReceipt('100',await read('100'),read,decimals);
    assert.equal(q.amountTo,'100.0');assert.equal(parseUnits(q.amount,decimals),103n*factor);
  }
});


test('Changelly checkout accepts its official transaction gateway only on its documented path', async () => {
  const {fiatCheckoutUrl}=await import('../lib/changelly-fiat.js');
  const url='https://web-api-v2.changelly.com/public/f2c/redirect/transactions/12345678-1234-4234-8234-123456789abc/provider';
  assert.equal(fiatCheckoutUrl(url,'PRODUCTION'),url);
  assert.equal(fiatCheckoutUrl(url,'STAGING'),null);
  assert.equal(fiatCheckoutUrl(url.replace('/public/f2c/redirect/transactions/','/redirect?target='),'PRODUCTION'),null);
  assert.equal(fiatCheckoutUrl(url.replace('changelly.com','changelly.com.evil.example'),'PRODUCTION'),null);
  assert.equal(fiatCheckoutUrl(url.replace('https:','http:'),'PRODUCTION'),null);
});


test('provider client IP normalizes mapped IPv4 and only overrides genuine loopback requests',async()=>{
 const {canonicalIp,rampClientIp}=await import('../lib/ramp-client-ip.js');
 assert.equal(canonicalIp('::ffff:203.0.113.42'),'203.0.113.42');assert.equal(canonicalIp('2001:0DB8:0:0:0:0:0:1'),'2001:db8::1');
 const cfg={localRampPublicIp:'203.0.113.42'};
 assert.equal(rampClientIp({ip:'127.0.0.1',socket:{remoteAddress:'::ffff:127.0.0.1'}},cfg),'203.0.113.42');
 assert.equal(rampClientIp({ip:'198.51.100.23',socket:{remoteAddress:'127.0.0.1'}},cfg),'198.51.100.23');
 assert.equal(rampClientIp({ip:'127.0.0.1',socket:{remoteAddress:'198.51.100.23'}},cfg),'127.0.0.1');
 assert.equal(rampClientIp({ip:'198.51.100.23',socket:{remoteAddress:'198.51.100.23'},headers:{'x-forwarded-for':'203.0.113.9'}},{}),'198.51.100.23');
});
test('public deployments reject the local payment IP override',async()=>{
 const {loadConfig}=await import('../lib/config.js');const env={DATABASE_URL:'postgresql://localhost/test',MIDORI_PUBLIC_ORIGIN:'https://wallet.example',MIDORI_LOCAL_RAMP_PUBLIC_IP:'203.0.113.42'};
 assert.throws(()=>loadConfig(env),/only valid for local development/);
 assert.equal(loadConfig({...env,MIDORI_PUBLIC_ORIGIN:'http://localhost:5173'}).localRampPublicIp,'203.0.113.42');
});

test('one-use checkout gateway resolves only to an approved provider and does not forward credentials', async()=>{
 const {resolveFiatCheckout}=await import('../lib/changelly-fiat.js');
 const gateway='https://web-api-v2.changelly.com/public/f2c/redirect/transactions/12345678-1234-4234-8234-123456789abc/provider';
 let calls=0;const mock=async(url,init)=>{calls++;assert.equal(url,gateway);assert.equal(init.redirect,'manual');assert.equal(init.headers,undefined);return new Response(null,{status:302,headers:{location:'https://buy.moonpay.com/v2/buy?signed=test'}})};
 assert.equal(await resolveFiatCheckout(gateway,'PRODUCTION',mock),'https://buy.moonpay.com/v2/buy?signed=test');
 assert.equal(await resolveFiatCheckout('https://buy.moonpay.com/v2/buy?signed=test','PRODUCTION',mock),'https://buy.moonpay.com/v2/buy?signed=test');assert.equal(calls,1);
 assert.equal(await resolveFiatCheckout(gateway,'PRODUCTION',async()=>new Response(null,{status:410})),null);
 await assert.rejects(resolveFiatCheckout(gateway,'PRODUCTION',async()=>new Response(null,{status:302,headers:{location:'https://evil.example/'}})),/Unsupported/);
 await assert.rejects(resolveFiatCheckout(gateway,'PRODUCTION',async()=>new Response(null,{status:302,headers:{location:'http://127.0.0.1/'}})),/Unsupported/);
});

test('in-app checkout respects the MoonPay web origin gate and supported methods', async()=>{
 const {canEmbedCheckout,inAppPaymentMethod}=await import('../../config/ramp-checkout.js');
 const offer={providerCode:'moonpay',paymentMethod:'card'};
 assert.equal(canEmbedCheckout(offer),false);assert.equal(canEmbedCheckout(offer,true),true);

 assert.equal(canEmbedCheckout({...offer,providerCode:'banxa'}),true);
 assert.equal(inAppPaymentMethod(offer),true);assert.equal(inAppPaymentMethod({...offer,paymentMethod:'google_pay'},'web'),true);assert.equal(inAppPaymentMethod({...offer,paymentMethod:'google_pay'},'web',true),false);assert.equal(inAppPaymentMethod({...offer,paymentMethod:'apple_pay'}),false);assert.equal(inAppPaymentMethod({...offer,paymentMethod:'google_pay'}),false);
 assert.equal(inAppPaymentMethod({...offer,providerCode:'transak',paymentMethod:'google_pay'}),true);
});
