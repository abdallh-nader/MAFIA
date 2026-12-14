// Card theme engine (visual only). Themes are plain data (/data/card-themes.json); this module turns them into CSS
// variables scoped to a card wrapper, so ONE card component renders every theme. A theme can never touch
// abilities, hidden identities, quantities or balance: it only supplies colours, type, ornaments and motion.
import { THEMES } from './catalog.js';
import { S } from './state.js';

export const themeOf = (id) => THEMES.byId[id] || THEMES.byId[THEMES.default] || THEMES.list[0];
/** The theme every client should currently use: the room's (synced), else the draft/preview, else the default. */
export function activeThemeId() {
  const fromRoom = S.view?.settings?.cardTheme;
  if (fromRoom && THEMES.byId[fromRoom]) return fromRoom;
  const draft = S.draft?.settings?.cardTheme;
  return draft && THEMES.byId[draft] ? draft : THEMES.default;
}

export function installThemeCss() {
  let el = document.getElementById('card-theme-css');
  if (!el) { el = document.createElement('style'); el.id = 'card-theme-css'; document.head.appendChild(el); }
  el.textContent = THEMES.list.map((th) => `.rcard-wrap[data-ct="${th.id}"]{${Object.entries(th.vars).map(([k, v]) => `${k}:${v}`).join(';')}}`).join('\n');
}

const ORN = {
  none: '',
  thin: '<rect x="3" y="3" width="194" height="294" rx="8" stroke-opacity=".6"/>',
  corners: '<path d="M6 30 V6 H30 M170 6 H194 V30 M194 270 V294 H170 M30 294 H6 V270"/><path d="M12 24 V12 H24 M176 12 H188 V24 M188 276 V288 H176 M24 288 H12 V276" stroke-opacity=".5"/>',
  flourish: '<path d="M6 34 Q6 6 34 6 M166 6 Q194 6 194 34 M194 266 Q194 294 166 294 M34 294 Q6 294 6 266"/><path d="M70 294 Q100 282 130 294" stroke-opacity=".7"/><circle cx="100" cy="289" r="2" fill="currentColor"/>',
  rune: '<path d="M14 14 L22 22 L14 30 L6 22Z M186 14 L194 22 L186 30 L178 22Z M14 286 L22 278 L14 270 L6 278Z M186 286 L194 278 L186 270 L178 278Z"/><path d="M30 8 L100 2 L170 8" stroke-opacity=".6"/>',
};
export const ornamentLayer = (kind) => (ORN[kind] ? `<svg class="orn-layer" viewBox="0 0 200 300" preserveAspectRatio="none" aria-hidden="true">${ORN[kind]}</svg>` : '');
