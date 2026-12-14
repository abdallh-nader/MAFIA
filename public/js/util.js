import { t } from './i18n.js';

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Translate a server error key, resolving role params to role names. */
export function errText(key, params) {
  const p = { ...(params || {}) };
  if (p.role) p.role = t(`role.${p.role}`);
  return t(key || 'err.server', p);
}

export function toast(msg, kind = '') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${kind}`; el.textContent = msg; el.setAttribute('role', 'status');
  root.appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 450); }, 3200);
}
export const inviteUrl = (code) => `${location.origin}/join/${code}`;
export function vibrate(p = 30) { try { navigator.vibrate?.(p); } catch { /* ignore */ } }
