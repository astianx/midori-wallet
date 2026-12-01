import { isIP } from 'node:net';

export function canonicalIp(value = '') {
  const ip = value.replace(/^::ffff:/i, '');
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) === 6) return new URL(`http://[${ip}]`).hostname.slice(1, -1);
  return '';
}
export function rampClientIp(request, config) {
  const ip = canonicalIp(request.ip || request.socket?.remoteAddress);
  const peer = canonicalIp(request.socket?.remoteAddress);
  const loopback = value => value === '127.0.0.1' || value === '::1';
  return config.localRampPublicIp && loopback(ip) && loopback(peer) ? config.localRampPublicIp : ip;
}
