import { referralLink } from '../../electron/lib/security.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeContact, normalizeEmail } from '../lib/referrals.js';
import { invitationUrl, rememberReferral, referralDraft } from '../../web/src/lib/referrals.js';

test('referral URLs keep the deployment prefix and canonical tag', () => {
  assert.equal(invitationUrl('https://midoriwallet.com/wallet/', '$Alice'), 'https://midoriwallet.com/wallet/invite/alice');
  assert.equal(invitationUrl('https://midoriwallet.com/wallet', '@Alice'), 'https://midoriwallet.com/wallet/invite/alice');
  assert.equal(invitationUrl('https://midoriwallet.com/', '../escape'), '');
  const values = new Map(), storage = { setItem: (key,value) => values.set(key,value), getItem: key => values.get(key) };
  assert.equal(rememberReferral('$Alice', storage, 100), true);
  assert.equal(referralDraft(storage, 200), 'alice');
  assert.equal(referralDraft(storage, 31 * 86400000), '');
  assert.equal(rememberReferral('https://untrusted.test', storage), false);
});

test('contacts normalize all email/phone fields and reject invalid or oversized data', () => {
  assert.equal(normalizeEmail(' Friend@Example.test '), 'friend@example.test');
  assert.throws(() => normalizeEmail('a@b.test\nBcc:other@example.test'));
  assert.throws(() => normalizeContact({ name: '', emails: [], phones: [] }));
  assert.throws(() => normalizeContact({ name: '', emails: [], phones: ['123'] }));
  assert.throws(() => normalizeContact({ name: '', emails: ['bad'], phones: [] }));
  const result = normalizeContact({ name: ' Friend ', emails: ['Friend@Example.test','friend@example.test'], phones: ['+57 300 123-4567'] });
  assert.equal(result.name, 'Friend'); assert.deepEqual(result.emails, ['friend@example.test']); assert.deepEqual(result.phones, ['+573001234567']);
});

test('native referral links accept only canonical invite paths', () => {
  assert.equal(referralLink('midoriwallet://invite/alice'), '/invite/alice');
  assert.equal(referralLink('midoriwallet-beta://invite/alice'), '/invite/alice');
  for (const value of ['https://invite/alice','midoriwallet://invite/alice?email=secret','midoriwallet://invite/../alice','midoriwallet://evil/alice','midoriwallet://invite/alice#hash','midoriwallet://user@invite/alice','midoriwallet://invite/a/b']) assert.equal(referralLink(value), null);
});
