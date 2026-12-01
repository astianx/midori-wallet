import { isValidTagAlias, normalizeTagAlias } from './tags.js';

const key = 'midori.referral.v1';
const lifetime = 30 * 86400000;
export function referralDraft(storage = globalThis.localStorage, now = Date.now()) {
  try { const draft = JSON.parse(storage.getItem(key)); return draft && now - draft.at < lifetime && draft.at <= now && isValidTagAlias(draft.tag) ? draft.tag : ''; } catch { return ''; }
}
export function rememberReferral(tag, storage = globalThis.localStorage, now = Date.now()) {
  if (!isValidTagAlias(tag)) return false;
  try { storage.setItem(key, JSON.stringify({ tag: normalizeTagAlias(tag), at: now })); return true; } catch { return false; }
}
export function registrationDraft(storage = globalThis.sessionStorage) {
  try { return JSON.parse(storage.getItem('midori.registration.v1')) || undefined; } catch { return undefined; }
}
export function saveRegistrationDraft(profile, storage = globalThis.sessionStorage) { storage.setItem('midori.registration.v1', JSON.stringify(profile)); }
export function clearRegistrationDraft() { try { sessionStorage.removeItem('midori.registration.v1'); localStorage.removeItem(key); } catch { /* Storage can be unavailable. */ } }
export function invitationUrl(siteUrl, tag) {
  if (!isValidTagAlias(tag)) return '';
  const base = new URL(siteUrl);
  base.pathname = base.pathname.replace(/\/?$/, '/'); base.search = ''; base.hash = '';
  return new URL(`invite/${normalizeTagAlias(tag)}`, base).href;
}
export function contactsAvailable(runtime) { return runtime === 'phonegap' && !!window.cordova?.exec || typeof navigator.contacts?.select === 'function'; }
export async function pickContacts(runtime) {
  let contacts;
  if (runtime === 'phonegap' && window.cordova?.exec) contacts = await new Promise((resolve, reject) => window.cordova.exec(resolve, reject, 'MidoriVault', 'pickContacts', []));
  else contacts = await navigator.contacts.select(['name', 'email', 'tel'], { multiple: true });
  return contacts.map(item => ({ name: (Array.isArray(item.name) ? item.name[0] : item.name || '').slice(0, 120), emails: [...new Set(item.email || [])].filter(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)).slice(0, 10), phones: [...new Set(item.tel || [])].filter(value => /^\+?[0-9]{7,15}$/.test(value.replace(/[(). \-]/g, ''))).slice(0, 10) })).filter(item => item.emails.length || item.phones.length);
}
export async function shareInvitation(text, runtime) {
  if (runtime === 'phonegap' && window.cordova?.exec) return new Promise((resolve, reject) => window.cordova.exec(resolve, reject, 'MidoriVault', 'shareText', [text]));
  if (!navigator.share) return 'fallback';
  try { await navigator.share({ title: 'Midori Wallet', text }); return 'closed'; } catch (error) { if (error.name === 'AbortError') return 'cancelled'; throw error; }
}
