import { randomUUID, createHash } from 'node:crypto';
import { ApiError, exactKeys, requireValue, notFound } from './errors.js';
import { normalizeTag } from './tags.js';
import { lockWallet, limitAttempts } from './repositories.js';

export function normalizeEmail(value) {
  requireValue(typeof value === 'string' && value.length <= 254, 'Invalid email');
  const email = value.trim().toLowerCase();
  requireValue(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Invalid email');
  return email;
}

export async function referralTag(db, tag) {
  const alias = normalizeTag(tag);
  const { rows } = await db.query('SELECT alias,wallet_id FROM wallet_tags WHERE alias=$1 AND active', [alias]);
  if (!rows.length) throw new ApiError(404, 'REFERRAL_NOT_FOUND', 'Invitation not found');
  return rows[0];
}

export async function registrationProfile(db, value) {
  exactKeys(value, ['email', 'marketingOptIn'], ['referralTag']);
  requireValue(typeof value.marketingOptIn === 'boolean', 'Invalid preference');
  const profile = { email: normalizeEmail(value.email), marketingOptIn: value.marketingOptIn };
  if (value.referralTag !== undefined) profile.referralTag = (await referralTag(db, value.referralTag)).alias;
  return profile;
}

export async function saveRegistrationProfile(client, walletId, profile) {
  if (!profile) return;
  await client.query(`INSERT INTO wallet_profiles(wallet_id,email,marketing_opt_in,consent_at)
    VALUES ($1,$2,$3,CASE WHEN $3 THEN clock_timestamp() END)`, [walletId, profile.email, profile.marketingOptIn]);
  if (!profile.referralTag) return;
  const tag = await referralTag(client, profile.referralTag);
  requireValue(tag.wallet_id !== walletId, 'Self referrals are not allowed');
  const { rows } = await client.query('SELECT 1 FROM wallet_profiles WHERE wallet_id=$1 AND email=$2', [tag.wallet_id, profile.email]);
  requireValue(!rows.length, 'Self referrals are not allowed');
  await client.query('INSERT INTO referrals(id,referrer_wallet_id,referred_wallet_id,tag) VALUES ($1,$2,$3,$4)', [randomUUID(), tag.wallet_id, walletId, tag.alias]);
}

export function normalizeContact(value) {
  exactKeys(value, ['name', 'emails', 'phones']);
  requireValue(typeof value.name === 'string' && value.name.length <= 120, 'Invalid contact name');
  requireValue(Array.isArray(value.emails) && value.emails.length <= 10 && Array.isArray(value.phones) && value.phones.length <= 10, 'Invalid contact details');
  const emails = [...new Set(value.emails.map(normalizeEmail))];
  const phones = [...new Set(value.phones.map(value => {
    requireValue(typeof value === 'string' && value.length <= 40 && /^[+0-9(). \-]+$/.test(value), 'Invalid phone');
    const phone = value.replace(/[(). \-]/g, '');
    requireValue(/^\+?[0-9]{7,15}$/.test(phone), 'Invalid phone');
    return phone;
  }))];
  requireValue(emails.length + phones.length > 0, 'Contact requires email or phone');
  return { name: value.name.trim(), emails, phones, identityKey: createHash('sha256').update(emails[0] || phones[0]).digest('hex') };
}

export async function importContacts(client, walletId, body) {
  exactKeys(body, ['contacts', 'source', 'storageConsent']);
  requireValue(body.storageConsent === true && ['device', 'manual'].includes(body.source), 'Confirm contact storage');
  requireValue(Array.isArray(body.contacts) && body.contacts.length > 0 && body.contacts.length <= 100, 'Import 1 to 100 contacts at a time');
  const contacts = body.contacts.map(normalizeContact);
  await limitAttempts(client, `referral-import:${walletId}`, 30);
  await lockWallet(client, walletId);
  const { rows } = await client.query('SELECT count(*)::integer AS count FROM referral_contacts WHERE wallet_id=$1', [walletId]);
  const existing = await client.query('SELECT identity_key FROM referral_contacts WHERE wallet_id=$1 AND identity_key=ANY($2::text[])', [walletId, contacts.map(item => item.identityKey)]);
  const keys = new Set(existing.rows.map(row => row.identity_key));
  const added = new Set(contacts.filter(item => !keys.has(item.identityKey)).map(item => item.identityKey)).size;
  if (rows[0].count + added > 1000) throw new ApiError(409, 'CONTACT_LIMIT', 'You can save up to 1000 contacts');
  for (const contact of contacts) await client.query(`INSERT INTO referral_contacts(id,wallet_id,name,emails,phones,identity_key,source)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (wallet_id,identity_key) DO UPDATE SET name=EXCLUDED.name,emails=EXCLUDED.emails,phones=EXCLUDED.phones`,
  [randomUUID(), walletId, contact.name, contact.emails, contact.phones, contact.identityKey, body.source]);
  return { saved: contacts.length };
}

export async function listContacts(db, walletId) {
  const { rows } = await db.query(`SELECT id,name,emails,phones FROM referral_contacts WHERE wallet_id=$1 ORDER BY name,id LIMIT 1000`, [walletId]);
  return { contacts: rows };
}

export async function deleteContact(db, walletId, id) {
  const result = await db.query('DELETE FROM referral_contacts WHERE id=$1 AND wallet_id=$2', [id, walletId]);
  if (!result.rowCount) throw notFound();
  return { deleted: true };
}

export async function referralSummary(db, walletId, query = {}) {
  exactKeys(query, [], ['before']);
  const before = query.before;
  if (before !== undefined) requireValue(typeof before === 'string' && /^[0-9a-f-]{36}$/.test(before), 'Invalid cursor');
  const counts = await db.query(`SELECT count(*)::integer AS registered,count(*) FILTER (WHERE seen_at IS NULL)::integer AS unread,count(deposit_confirmed_at)::integer AS deposited,count(reward_paid_at)::integer AS rewarded FROM referrals WHERE referrer_wallet_id=$1`, [walletId]);
  const { rows } = await db.query(`SELECT r.id,t.alias,p.email,r.registered_at,r.deposit_confirmed_at,r.reward_paid_at FROM referrals r
    LEFT JOIN wallet_tags t ON t.wallet_id=r.referred_wallet_id AND t.active
    JOIN wallet_profiles p ON p.wallet_id=r.referred_wallet_id
    WHERE r.referrer_wallet_id=$1 AND ($2::uuid IS NULL OR (r.registered_at,r.id)<(SELECT registered_at,id FROM referrals WHERE id=$2 AND referrer_wallet_id=$1))
    ORDER BY r.registered_at DESC,r.id DESC LIMIT 51`, [walletId, before || null]);
  const items = rows.slice(0, 50).map(row => ({ id: row.id, alias: row.alias || null, email: row.email.replace(/^(.).*(@.*)$/, '$1***$2'), registeredAt: row.registered_at, depositConfirmedAt: row.deposit_confirmed_at, rewardPaidAt: row.reward_paid_at, status: row.reward_paid_at ? 'reward_paid' : row.deposit_confirmed_at ? 'reward_pending' : 'registered' }));
  return { counts: counts.rows[0], referrals: items, cursor: rows.length > 50 ? items.at(-1).id : null, reward: { trigger: 'first_deposit', payoutAvailable: false, amount: null } };
}

export async function referralNotifications(db, walletId) {
  const { rows } = await db.query('SELECT count(*)::integer AS unread FROM referrals WHERE referrer_wallet_id=$1 AND seen_at IS NULL', [walletId]);
  return rows[0];
}
export async function markReferralsSeen(db, walletId, body) {
  exactKeys(body, ['ids']);
  requireValue(Array.isArray(body.ids) && body.ids.length > 0 && body.ids.length <= 50 && body.ids.every(id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)), 'Invalid referrals');
  await db.query('UPDATE referrals SET seen_at=clock_timestamp() WHERE referrer_wallet_id=$1 AND id=ANY($2::uuid[]) AND seen_at IS NULL', [walletId, body.ids]);
  return referralNotifications(db, walletId);
}
