// Original vector artwork: role illustrations, card back, logo mark and avatars. No external assets.
import { logo, logoParts } from './logo.js';
import { ROLES } from './catalog.js';
const defs = `
<defs>
  <linearGradient id="gGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F6E3A8"/><stop offset=".5" stop-color="#C9A45C"/><stop offset="1" stop-color="#7A5C25"/></linearGradient>
  <linearGradient id="gRed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B8263B"/><stop offset="1" stop-color="#4A0A14"/></linearGradient>
  <linearGradient id="gEm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2FA074"/><stop offset="1" stop-color="#0E3B2B"/></linearGradient>
  <linearGradient id="gNight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#262838"/><stop offset="1" stop-color="#090A0F"/></linearGradient>
  <radialGradient id="gGlow" cx=".5" cy=".4" r=".6"><stop offset="0" stop-color="#F2EDE4" stop-opacity=".35"/><stop offset="1" stop-color="#F2EDE4" stop-opacity="0"/></radialGradient>
  <radialGradient id="gMoon" cx=".4" cy=".4" r=".7"><stop offset="0" stop-color="#FFF8E0"/><stop offset="1" stop-color="#C9B98A"/></radialGradient>
</defs>`;

const bg = (tone) => `<rect width="200" height="240" fill="url(#gNight)"/><circle cx="100" cy="96" r="84" fill="${tone}" opacity=".28"/><circle cx="100" cy="96" r="84" fill="url(#gGlow)"/>
  <g fill="#F2EDE4" opacity=".5"><circle cx="24" cy="30" r="1.2"/><circle cx="168" cy="22" r="1"/><circle cx="182" cy="70" r="1.3"/><circle cx="16" cy="120" r="1"/><circle cx="150" cy="200" r="1"/></g>
  <path d="M0 240 V205 L22 190 L38 205 L60 180 L84 205 L112 176 L140 205 L166 186 L200 208 V240Z" fill="#05060A" opacity=".9"/>`;

const ART = {
  // Mafia Boss: hat-wearing silhouette with a burning crimson eye and a gold crown band
  mafia_boss: `${bg('#8E1728')}
    <path d="M52 220 C56 168 78 150 100 150 C122 150 144 168 148 220Z" fill="#0B0C12" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M86 150 L100 188 L114 150Z" fill="#F2EDE4" opacity=".9"/><path d="M96 160 L100 200 L104 160Z" fill="url(#gRed)"/>
    <ellipse cx="100" cy="116" rx="30" ry="36" fill="#14151D" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M58 88 Q100 74 142 88 L136 98 Q100 88 64 98Z" fill="#0B0C12" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M72 88 Q72 52 100 50 Q128 52 128 88Z" fill="#0B0C12" stroke="#C9A45C" stroke-width="1.5"/>
    <rect x="72" y="76" width="56" height="9" fill="url(#gRed)"/>
    <path d="M78 54 L84 38 L92 50 L100 32 L108 50 L116 38 L122 54Z" fill="url(#gGold)"/>
    <ellipse cx="88" cy="112" rx="6" ry="3" fill="#F2EDE4" opacity=".15"/>
    <circle cx="112" cy="112" r="6" fill="#E2263F"/><circle cx="112" cy="112" r="2.4" fill="#fff" opacity=".9"/><circle cx="112" cy="112" r="10" fill="#E2263F" opacity=".25"/>
    <path d="M90 134 Q100 140 110 134" stroke="#C9A45C" stroke-width="1.5" fill="none"/>`,

  // Silencer: stitched mouth, finger to lips, gold thread
  mafia_silencer: `${bg('#8E1728')}
    <path d="M44 224 C48 172 74 152 100 152 C126 152 152 172 156 224Z" fill="#0B0C12" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M58 100 Q58 44 100 44 Q142 44 142 100 L142 128 Q142 160 100 164 Q58 160 58 128Z" fill="#14151D" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M62 96 Q100 58 138 96 Q130 70 100 66 Q70 70 62 96Z" fill="#0B0C12"/>
    <ellipse cx="82" cy="104" rx="9" ry="5" fill="#F2EDE4"/><ellipse cx="118" cy="104" rx="9" ry="5" fill="#F2EDE4"/>
    <circle cx="82" cy="104" r="2.6" fill="#8E1728"/><circle cx="118" cy="104" r="2.6" fill="#8E1728"/>
    <path d="M78 132 H122" stroke="#C9A45C" stroke-width="2"/>
    <g stroke="url(#gGold)" stroke-width="2" stroke-linecap="round"><path d="M82 126 V138"/><path d="M92 126 V138"/><path d="M102 126 V138"/><path d="M112 126 V138"/><path d="M121 126 V138"/></g>
    <path d="M132 188 L132 118 Q132 110 140 110 Q148 110 148 118 L148 150" fill="#14151D" stroke="#C9A45C" stroke-width="1.5" transform="rotate(-8 140 150)"/>
    <path d="M100 176 L100 224" stroke="url(#gRed)" stroke-width="3"/>`,

  // Regular Mafia: hooded figure with a dagger
  mafia_regular: `${bg('#9B2335')}
    <path d="M40 226 C44 160 72 130 100 130 C128 130 156 160 160 226Z" fill="#0B0C12" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M58 118 Q58 42 100 40 Q142 42 142 118 Q132 150 100 156 Q68 150 58 118Z" fill="#12131A" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M74 112 Q74 76 100 74 Q126 76 126 112 Q116 134 100 136 Q84 134 74 112Z" fill="#05060A"/>
    <circle cx="90" cy="108" r="3.6" fill="#E2263F"/><circle cx="110" cy="108" r="3.6" fill="#E2263F"/>
    <circle cx="90" cy="108" r="8" fill="#E2263F" opacity=".25"/><circle cx="110" cy="108" r="8" fill="#E2263F" opacity=".25"/>
    <g transform="rotate(22 150 180)"><path d="M150 130 L156 186 L150 196 L144 186Z" fill="#E9E4DA" stroke="#9A958A"/><rect x="140" y="186" width="20" height="5" rx="2" fill="url(#gGold)"/><rect x="147" y="191" width="6" height="20" rx="2" fill="url(#gRed)"/><circle cx="150" cy="214" r="4" fill="url(#gGold)"/></g>`,

  // Doctor: beaked mask, gothic cross, hat
  doctor: `${bg('#247A59')}
    <path d="M46 224 C50 168 76 148 100 148 C124 148 150 168 154 224Z" fill="#0F1A17" stroke="#C9A45C" stroke-width="1.5"/>
    <rect x="92" y="170" width="16" height="44" fill="#F2EDE4" opacity=".9"/><rect x="78" y="184" width="44" height="16" fill="#F2EDE4" opacity=".9"/>
    <rect x="94" y="172" width="12" height="40" fill="url(#gEm)"/><rect x="80" y="186" width="40" height="12" fill="url(#gEm)"/>
    <path d="M60 96 Q60 56 100 54 Q140 56 140 96 Q140 126 116 134 L100 176 L84 134 Q60 126 60 96Z" fill="#171B1A" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M76 70 Q100 58 124 70 L128 86 Q100 78 72 86Z" fill="#0E1211" stroke="#C9A45C" stroke-width="1"/>
    <circle cx="84" cy="100" r="13" fill="#05060A" stroke="url(#gGold)" stroke-width="2.5"/><circle cx="116" cy="100" r="13" fill="#05060A" stroke="url(#gGold)" stroke-width="2.5"/>
    <circle cx="84" cy="100" r="5" fill="#35D49B"/><circle cx="116" cy="100" r="5" fill="#35D49B"/>
    <path d="M62 52 Q100 18 138 52 L132 62 Q100 44 68 62Z" fill="#0E1211" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M100 118 L92 138 L100 168 L108 138Z" fill="#242B29" stroke="#C9A45C" stroke-width="1"/>`,

  // Good Boy: youthful figure with a halo and a candle
  good_boy: `${bg('#247A59')}
    <path d="M48 226 C52 176 76 154 100 154 C124 154 148 176 152 226Z" fill="#E9E4DA" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M88 154 L100 176 L112 154" fill="none" stroke="#C9A45C" stroke-width="1.5"/>
    <ellipse cx="100" cy="104" rx="28" ry="32" fill="#F2DCC0" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M72 100 Q70 66 100 64 Q130 66 128 100 Q116 82 100 82 Q84 82 72 100Z" fill="#3B2A1C"/>
    <ellipse cx="100" cy="46" rx="34" ry="9" fill="none" stroke="url(#gGold)" stroke-width="4"/><ellipse cx="100" cy="46" rx="34" ry="9" fill="#F6E3A8" opacity=".25"/>
    <circle cx="89" cy="106" r="3" fill="#2A2018"/><circle cx="111" cy="106" r="3" fill="#2A2018"/>
    <path d="M91 120 Q100 128 109 120" stroke="#8A5A3B" stroke-width="2" fill="none" stroke-linecap="round"/>
    <rect x="132" y="168" width="12" height="36" rx="2" fill="#F2EDE4" stroke="#C9A45C"/><path d="M138 142 Q130 156 138 164 Q146 156 138 142Z" fill="#FFB347"/><path d="M138 150 Q135 157 138 162 Q141 157 138 150Z" fill="#FFF0B8"/>
    <circle cx="138" cy="156" r="22" fill="#FFB347" opacity=".18"/>`,

  // Sniper: moon, scope crosshair, rifle
  sniper: `${bg('#247A59')}
    <circle cx="100" cy="92" r="56" fill="url(#gMoon)" opacity=".9"/>
    <circle cx="82" cy="78" r="8" fill="#A99A6A" opacity=".35"/><circle cx="118" cy="108" r="11" fill="#A99A6A" opacity=".3"/><circle cx="104" cy="66" r="5" fill="#A99A6A" opacity=".3"/>
    <circle cx="100" cy="92" r="46" fill="none" stroke="#05060A" stroke-width="5"/><circle cx="100" cy="92" r="52" fill="none" stroke="url(#gGold)" stroke-width="2.5"/>
    <path d="M100 30 V154 M38 92 H162" stroke="#05060A" stroke-width="1.6"/><circle cx="100" cy="92" r="3.5" fill="#B8263B"/>
    <circle cx="100" cy="92" r="16" fill="none" stroke="#05060A" stroke-width="1.2"/>
    <path d="M30 200 L150 164 L156 176 L36 214Z" fill="#14151D" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M150 164 L186 154 L188 160 L154 172Z" fill="#14151D" stroke="#C9A45C" stroke-width="1.2"/>
    <rect x="70" y="166" width="46" height="12" rx="6" fill="#0B0C12" stroke="url(#gGold)" stroke-width="1.5" transform="rotate(-18 93 172)"/>`,

  // Mayor: top hat, sash, laurel, gavel
  mayor: `${bg('#247A59')}
    <path d="M44 226 C48 172 74 152 100 152 C126 152 152 172 156 226Z" fill="#14151D" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M62 160 L138 214 L150 200 L74 150Z" fill="url(#gEm)" stroke="#C9A45C" stroke-width="1.2"/>
    <circle cx="144" cy="208" r="7" fill="url(#gGold)"/>
    <ellipse cx="100" cy="112" rx="28" ry="32" fill="#F2DCC0" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M70 110 Q100 128 130 110 Q128 150 100 154 Q72 150 70 110Z" fill="#E9E4DA" opacity=".9"/>
    <path d="M78 92 Q100 86 122 92" stroke="#3B2A1C" stroke-width="3" fill="none"/>
    <circle cx="89" cy="106" r="3" fill="#2A2018"/><circle cx="111" cy="106" r="3" fill="#2A2018"/>
    <rect x="62" y="78" width="76" height="8" rx="3" fill="#0B0C12" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M76 80 L80 34 Q100 28 120 34 L124 80Z" fill="#0B0C12" stroke="#C9A45C" stroke-width="1.5"/>
    <rect x="77" y="62" width="46" height="9" fill="url(#gEm)"/>
    <g fill="url(#gGold)"><ellipse cx="60" cy="176" rx="4" ry="9" transform="rotate(-30 60 176)"/><ellipse cx="54" cy="192" rx="4" ry="9" transform="rotate(-10 54 192)"/><ellipse cx="56" cy="208" rx="4" ry="9" transform="rotate(12 56 208)"/></g>`,

  // Citizen: lantern light, cloaked townsperson
  citizen: `${bg('#247A59')}
    <path d="M50 226 C54 176 78 154 100 154 C122 154 146 176 150 226Z" fill="#2A2E36" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M70 168 H130" stroke="#C9A45C" stroke-width="1.5" opacity=".7"/><circle cx="100" cy="190" r="3" fill="#C9A45C"/><circle cx="100" cy="208" r="3" fill="#C9A45C"/>
    <ellipse cx="100" cy="108" rx="27" ry="31" fill="#F2DCC0" stroke="#C9A45C" stroke-width="1.5"/>
    <path d="M72 104 Q70 70 100 68 Q130 70 128 104 Q116 88 100 88 Q84 88 72 104Z" fill="#4A3524"/>
    <circle cx="90" cy="108" r="3" fill="#2A2018"/><circle cx="110" cy="108" r="3" fill="#2A2018"/>
    <path d="M92 124 H108" stroke="#8A5A3B" stroke-width="2" stroke-linecap="round"/>
    <g><rect x="142" y="150" width="22" height="30" rx="3" fill="#0B0C12" stroke="url(#gGold)" stroke-width="2"/><path d="M146 150 Q153 138 160 150" fill="none" stroke="url(#gGold)" stroke-width="2"/><ellipse cx="153" cy="166" rx="6" ry="9" fill="#FFB347"/><ellipse cx="153" cy="166" rx="3" ry="5" fill="#FFF0B8"/><circle cx="153" cy="166" r="30" fill="#FFB347" opacity=".16"/></g>`,
};

const ORN_CORNER = `<path d="M2 2 H26 M2 2 V26 M7 7 H20 M7 7 V20 M2 14 Q14 14 14 2" fill="none" stroke="url(#gGold)" stroke-width="1.4" stroke-linecap="round"/><circle cx="7" cy="7" r="1.6" fill="url(#gGold)"/>`;

/** Role illustration as an inline SVG (200x240). Extension roles supply their own artwork through the registry. */
export function roleArt(role) {
  return `<svg class="art" viewBox="0 0 200 240" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${defs}${ART[role] || ROLES[role]?.icon || ART.citizen}</svg>`;
}

/**
 * Identical card back for every role. Colours come from the active card theme (--ct-* variables) and the
 * pattern from data-pat, so one SVG serves every theme. The centre carries the MAFIA seal.
 */
export function cardBack(pattern = 'lattice') {
  return `<svg class="art back-art" data-pat="${pattern}" viewBox="0 0 200 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${logoParts.defs('cb')}
    <defs><linearGradient id="cbbg" x1="0" y1="0" x2="0" y2="1"><stop class="bbg1" offset="0"/><stop class="bbg2" offset="1"/></linearGradient></defs>
    <rect width="200" height="300" fill="url(#cbbg)"/>
    <g class="pat p-lattice" opacity=".45"><path class="bk" stroke-width=".8" d="M0 40 L200 140 M0 100 L200 200 M0 160 L200 260 M0 220 L200 320 M0 -20 L200 80 M200 40 L0 140 M200 100 L0 200 M200 160 L0 260 M200 220 L0 320 M200 -20 L0 80"/></g>
    <g class="pat p-rays" opacity=".5"><g class="bk" stroke-width=".9">${Array.from({ length: 18 }, (_, i) => { const a = (i / 18) * Math.PI * 2; return `<path d="M100 150 L${(100 + Math.cos(a) * 230).toFixed(1)} ${(150 + Math.sin(a) * 230).toFixed(1)}"/>`; }).join('')}</g></g>
    <g class="pat p-ornate" opacity=".6"><path class="bk" stroke-width=".9" d="M100 34 L166 150 L100 266 L34 150Z M100 58 L146 150 L100 242 L54 150Z"/><circle class="bk" stroke-width=".8" cx="100" cy="150" r="82"/><circle class="bk" stroke-width=".8" cx="100" cy="150" r="66"/></g>
    <g class="pat p-grid" opacity=".4"><path class="bk" stroke-width=".7" d="${Array.from({ length: 9 }, (_, i) => `M${i * 25} 0 V300`).join(' ')} ${Array.from({ length: 13 }, (_, i) => `M0 ${i * 25} H200`).join(' ')}"/></g>
    <g class="pat p-gothic" opacity=".6"><path class="bk" stroke-width="1" d="M30 270 V110 Q30 40 100 24 Q170 40 170 110 V270 M52 270 V120 Q52 62 100 46 Q148 62 148 120 V270 M100 24 V270"/><path class="bk" stroke-width=".8" d="M30 200 Q100 150 170 200 M30 150 Q100 100 170 150"/></g>
    <rect class="bframe" x="8" y="8" width="184" height="284" rx="10" stroke-width="2"/>
    <rect class="bframe2" x="16" y="16" width="168" height="268" rx="6" stroke-width=".8"/>
    <circle cx="100" cy="150" r="52" fill="#080B12" fill-opacity=".78"/>
    <g transform="translate(58 108) scale(.84)">${logoParts.icon('cb', false)}</g>
    <g transform="translate(46 222) scale(.43)">${logoParts.word('cb', false)}</g>
  </svg>`;
}

/** Brand mark (hexagonal seal with the M and the blade). */
export function logoMark(size = 84) {
  return logo('icon', { size, id: 'lm' }).replace('class="brand-logo icon"', 'class="brand-logo icon logo-mark"');
}
export { logo };

// ---- Avatars: 16 gothic glyphs (48x48) drawn in currentColor/gold ----
const AV = [
  '<path d="M30 8 A16 16 0 1 0 40 32 A13 13 0 1 1 30 8Z"/>',
  '<path d="M24 6 C13 6 8 14 9 22 C9 27 12 29 14 31 V38 H34 V31 C36 29 39 27 39 22 C40 14 35 6 24 6Z"/><circle cx="18" cy="22" r="4" fill="#090A0F"/><circle cx="30" cy="22" r="4" fill="#090A0F"/><path d="M22 30 L24 27 L26 30Z" fill="#090A0F"/>',
  '<circle cx="24" cy="20" r="11"/><circle cx="24" cy="20" r="7" fill="none" stroke="#090A0F" stroke-width="2"/><circle cx="24" cy="20" r="3" fill="#090A0F"/><path d="M24 31 V44 M24 38 Q31 34 33 36 Q28 40 24 38" stroke="currentColor" stroke-width="2" fill="none"/>',
  '<path d="M24 3 L29 28 H19Z"/><rect x="14" y="28" width="20" height="4" rx="1"/><rect x="21" y="32" width="6" height="11" rx="1"/><circle cx="24" cy="45" r="2.6"/>',
  '<circle cx="16" cy="16" r="9"/><circle cx="16" cy="16" r="4" fill="#090A0F"/><rect x="22" y="14" width="22" height="5" rx="1"/><rect x="34" y="19" width="4" height="8"/><rect x="41" y="19" width="4" height="6"/>',
  '<rect x="18" y="22" width="12" height="20" rx="2"/><path d="M24 6 C18 14 19 18 24 21 C29 18 30 14 24 6Z"/><rect x="14" y="42" width="20" height="3" rx="1"/>',
  '<path d="M8 28 C8 16 20 8 30 12 L42 8 L36 17 C40 26 32 38 20 38 L12 44 L14 34 C10 33 8 31 8 28Z"/><circle cx="29" cy="17" r="2" fill="#090A0F"/>',
  '<path d="M6 16 C14 8 34 8 42 16 C42 30 34 40 24 40 C14 40 6 30 6 16Z"/><ellipse cx="16" cy="21" rx="5" ry="3" fill="#090A0F"/><ellipse cx="32" cy="21" rx="5" ry="3" fill="#090A0F"/><path d="M20 32 Q24 35 28 32" stroke="#090A0F" stroke-width="2" fill="none"/>',
  '<path d="M6 36 L9 14 L17 24 L24 8 L31 24 L39 14 L42 36Z"/><rect x="6" y="38" width="36" height="5" rx="1"/>',
  '<path d="M3 24 C10 11 38 11 45 24 C38 37 10 37 3 24Z"/><circle cx="24" cy="24" r="8" fill="#090A0F"/><circle cx="24" cy="24" r="4"/>',
  '<path d="M24 14 L14 8 L12 22 L5 20 L14 32 L24 28 L34 32 L43 20 L36 22 L34 8Z"/><path d="M24 28 L24 38" stroke="currentColor" stroke-width="2"/>',
  '<path d="M10 6 H38 C38 18 32 22 27 25 V34 H34 V40 H14 V34 H21 V25 C16 22 10 18 10 6Z"/>',
  '<path d="M10 5 H38 V9 H10Z M10 39 H38 V43 H10Z M14 9 H34 C34 18 27 22 27 24 C27 26 34 30 34 39 H14 C14 30 21 26 21 24 C21 22 14 18 14 9Z"/>',
  '<ellipse cx="24" cy="28" rx="9" ry="11"/><circle cx="24" cy="15" r="5"/><path d="M15 24 L4 16 M15 29 L3 29 M15 33 L5 42 M33 24 L44 16 M33 29 L45 29 M33 33 L43 42" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>',
  '<path d="M24 4 C16 4 16 14 24 17 C32 14 32 4 24 4Z"/><rect x="21" y="17" width="6" height="26" rx="1"/><rect x="11" y="24" width="26" height="5" rx="1"/>',
  '<path d="M24 3 L29 17 L44 18 L32 28 L36 43 L24 35 L12 43 L16 28 L4 18 L19 17Z"/>',
];
export const AVATAR_COUNT = AV.length;
export function avatar(i, cls = '') {
  const idx = ((+i || 0) % AV.length + AV.length) % AV.length;
  return `<span class="avatar ${cls}" aria-hidden="true"><svg viewBox="0 0 48 48" fill="currentColor">${AV[idx]}</svg></span>`;
}
