import { BrowserWindow, dialog, ipcMain, session } from 'electron';
import { assertCaller } from './security.js';
import { fiatCheckoutUrl } from '../dist/ramp-checkout.js';

const windows = new Map();
const httpsUrl = value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };

export function installCheckout() {
  const checkoutSession = session.fromPartition('persist:midori-checkout');
  const cameraGrants = new Set();
  const owns = contents => [...windows.values()].some(item => item.contents.has(contents));
  const origin = value => { const u = httpsUrl(value); return u ? new URL(u).origin : null; };
  checkoutSession.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => owns(contents) && permission === 'media' && details.mediaType === 'video' && cameraGrants.has(origin(details.requestingUrl || requestingOrigin)));
  checkoutSession.setPermissionRequestHandler(async (contents, permission, callback, details) => {
    const host = origin(details.requestingUrl || details.securityOrigin);
    if (!owns(contents) || !host || permission !== 'media' || details.mediaTypes?.length !== 1 || details.mediaTypes[0] !== 'video') return callback(false);
    try {
      const win = BrowserWindow.fromWebContents(contents);
      const result = await dialog.showMessageBox(win, { type: 'question', title: 'Midori Wallet', message: `${host}\n\nAllow camera access for identity verification?`, buttons: ['Block', 'Allow'], defaultId: 0, cancelId: 0 });
      if (!contents.isDestroyed() && result.response === 1) { cameraGrants.add(host); callback(true); } else callback(false);
    } catch { callback(false); }
  });
  ipcMain.handle('checkout:open', async (event, value) => {
    assertCaller(event);
    if (!value || typeof value.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.id)) throw new Error('Invalid checkout');
    const url = fiatCheckoutUrl(value.url, value.environment);
    if (!url || !['PRODUCTION','STAGING'].includes(value.environment)) throw new Error('Invalid checkout');
    const parent = BrowserWindow.fromWebContents(event.sender);
    const previous = windows.get(event.sender.id);
    if (previous) { if (previous.id !== value.id) throw new Error('Checkout already open'); previous.window.focus(); return; }
    const win = new BrowserWindow({ parent, modal: true, width: 500, height: 820, minWidth: 360, minHeight: 500, show: false, title: 'Midori Wallet · Payment', autoHideMenuBar: true, webPreferences: { partition: 'persist:midori-checkout', sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true, webviewTag: false } });
    const record = { id: value.id, window: win, contents: new Set([win.webContents]), children: new Set() };
    windows.set(event.sender.id, record);
    const notify = state => { if (!event.sender.isDestroyed()) event.sender.send('checkout:state', { id: value.id, state }); };
    const protect = window => {
      const content = window.webContents;
      record.contents.add(content);
      const guard = (event, target) => { if (!httpsUrl(target)) event.preventDefault(); };
      content.on('will-navigate', guard); content.on('will-redirect', guard);
      content.on('will-attach-webview', event => event.preventDefault());
      content.setWindowOpenHandler(({ url }) => httpsUrl(url) ? { action: 'allow', overrideBrowserWindowOptions: { parent: window, modal: true, autoHideMenuBar: true, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true, webviewTag: false, preload: undefined, partition: 'persist:midori-checkout' } } } : { action: 'deny' });
      content.on('did-create-window', child => { record.children.add(child); protect(child); child.on('closed', () => record.children.delete(child)); });
      window.on('closed', () => record.contents.delete(content));
    };
    protect(win);
    win.webContents.on('did-finish-load', () => notify('ready'));
    win.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => { if (isMainFrame && code !== -3) { notify('error'); win.close(); } });
    win.on('closed', () => { for (const child of record.children) if (!child.isDestroyed()) child.close(); windows.delete(event.sender.id); cameraGrants.clear(); notify('closed'); });
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
    win.loadURL(url).catch(() => { notify('error'); if (!win.isDestroyed()) win.close(); });
  });
  ipcMain.handle('checkout:close', (event, id) => { assertCaller(event); const record = windows.get(event.sender.id); if (record?.id === id && !record.window.isDestroyed()) record.window.close(); });
}
