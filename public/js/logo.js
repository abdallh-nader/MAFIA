// MAFIA brand mark. Original vector artwork: a hexagonal seal containing a geometric "M" whose inner notch is
// pierced by a red blade, plus a hand-built wordmark (stroke letters, A's crossbar in red) that needs no webfont.
// Pure functions returning SVG strings so the very same artwork feeds the UI and the files in /img (tools/build-logos.mjs).
export const BRAND = {
  void: '#080B12', panel: '#151A24', redDeep: '#B91C1C', red: '#DC2626', silver: '#C5CBD5', white: '#F8FAFC',
};

const defs = (id) => `<defs>
  <linearGradient id="${id}-s" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100"><stop offset="0" stop-color="${BRAND.white}"/><stop offset=".55" stop-color="${BRAND.silver}"/><stop offset="1" stop-color="#8B94A5"/></linearGradient>
  <linearGradient id="${id}-r" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="88"><stop offset="0" stop-color="${BRAND.red}"/><stop offset="1" stop-color="${BRAND.redDeep}"/></linearGradient>
  <linearGradient id="${id}-w" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60"><stop offset="0" stop-color="${BRAND.white}"/><stop offset=".6" stop-color="${BRAND.silver}"/><stop offset="1" stop-color="#8B94A5"/></linearGradient>
  <radialGradient id="${id}-g" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${BRAND.red}" stop-opacity=".35"/><stop offset="1" stop-color="${BRAND.red}" stop-opacity="0"/></radialGradient>
</defs>`;

/** The seal + M + blade, drawn in a 100x100 box. mono => everything in currentColor. */
function iconShapes(id, mono) {
  const S = mono ? 'currentColor' : `url(#${id}-s)`; const R = mono ? 'currentColor' : `url(#${id}-r)`;
  return `${mono ? '' : `<circle cx="50" cy="52" r="44" fill="url(#${id}-g)"/>`}
  <polygon points="50,4 91,27 91,73 50,96 9,73 9,27" fill="${mono ? 'none' : BRAND.panel}" stroke="${S}" stroke-width="3" stroke-linejoin="round"/>
  <polygon points="50,12 84,31 84,69 50,88 16,69 16,31" fill="${mono ? 'none' : BRAND.void}" stroke="${mono ? 'currentColor' : BRAND.red}" stroke-opacity="${mono ? '.5' : '.7'}" stroke-width="1" stroke-linejoin="round"/>
  <polygon points="28,70 28,32 37,32 50,52 63,32 72,32 72,70 63,70 63,47 53,63 47,63 37,47 37,70" fill="${S}"/>
  <polygon points="50,62 54.2,70 50,86 45.8,70" fill="${R}"/>`;
}

/** Wordmark in a 254x60 box (letters 4..56 tall). */
function wordShapes(id, mono) {
  const S = mono ? 'currentColor' : `url(#${id}-w)`; const R = mono ? 'currentColor' : BRAND.red;
  const st = `fill="none" stroke="${S}" stroke-width="6" stroke-linecap="square" stroke-linejoin="miter"`;
  const bar = `fill="none" stroke="${R}" stroke-width="5" stroke-linecap="butt"`;
  const A = (x) => `<g transform="translate(${x} 0)"><path d="M2 56 L22 4 L42 56" ${st}/><path d="M12 41 H32" ${bar}/></g>`;
  return `<g transform="translate(0 0)"><path d="M3 56 V4 L22 36 L41 4 V56" ${st}/></g>
  ${A(58)}
  <g transform="translate(116 0)"><path d="M3 56 V4 H40 M3 29 H31" ${st}/></g>
  <g transform="translate(172 0)"><path d="M12 4 V56" ${st}/></g>
  ${A(210)}`;
}

const wrap = (w, h, inner, { cls = 'brand-logo', label = 'MAFIA', size, style = '' } = {}) =>
  `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" ${size ? `width="${size}"` : ''} ${style ? `style="${style}"` : ''} role="img" aria-label="${label}">${inner}</svg>`;

/** variant: 'icon' | 'full' | 'compact' | 'mono' (mono = icon + wordmark in currentColor). */
export function logo(variant = 'icon', { size = null, id = 'mf' } = {}) {
  switch (variant) {
    case 'full':
      return wrap(300, 214, `${defs(id)}<g transform="translate(100 0)">${iconShapes(id, false)}</g>
        <g transform="translate(23 124)">${wordShapes(id, false)}</g>
        <text x="150" y="206" text-anchor="middle" font-family="Cinzel, 'Times New Roman', serif" font-size="13" letter-spacing="7" fill="${BRAND.silver}" fill-opacity=".75">TRUST NO ONE</text>`, { cls: 'brand-logo full', size });
    case 'compact':
      return wrap(332, 90, `${defs(id)}<g transform="translate(0 5) scale(.8)">${iconShapes(id, false)}</g>
        <g transform="translate(98 19) scale(.9)">${wordShapes(id, false)}</g>`, { cls: 'brand-logo compact', size });
    case 'mono':
      return wrap(332, 90, `<g transform="translate(0 5) scale(.8)">${iconShapes(id, true)}</g><g transform="translate(98 19) scale(.9)">${wordShapes(id, true)}</g>`, { cls: 'brand-logo mono', size, style: 'color:currentColor' });
    default:
      return wrap(100, 100, `${defs(id)}${iconShapes(id, false)}`, { cls: 'brand-logo icon', size });
  }
}
export const logoParts = { defs, icon: iconShapes, word: wordShapes };
export const logoIconMono = (size) => wrap(100, 100, iconShapes('mf', true), { cls: 'brand-logo icon mono', size, style: 'color:currentColor' });
export const wordmark = (size) => wrap(254, 60, `${defs('mw')}${wordShapes('mw', false)}`, { cls: 'brand-logo word', size });
