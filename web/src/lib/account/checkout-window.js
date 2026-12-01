// Reserve the browser's payment popup synchronously in the user's click handler.
export function reservePaymentWindow(title) {
  const width = 480, height = Math.min(800, screen.availHeight);
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  const popup = window.open('about:blank', '_blank', `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
  if (!popup) return null;
  popup.opener = null;
  popup.document.title = title;
  const message = popup.document.createElement('p');
  message.textContent = title;
  popup.document.body.append(message);
  return { window: popup };
}
