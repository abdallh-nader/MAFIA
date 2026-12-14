// Game environments ("maps"): data-driven atmospheres (/data/environments.json). Switching crossfades the whole backdrop
// and retunes particles and ambient sound. Purely visual/audio: environments never touch game rules.
import { ENVS } from './catalog.js';
import { S } from './state.js';
import { setEnvSound } from './audio.js';
import { setParticleStyle } from './fx.js';

let current = null;
export const envOf = (id) => ENVS.byId[id] || ENVS.byId[ENVS.default] || ENVS.list[0];
export const activeEnvId = () => {
  const r = S.view?.settings?.environment; if (r && ENVS.byId[r]) return r;
  const d = S.draft?.settings?.environment; return d && ENVS.byId[d] ? d : ENVS.default;
};
export function installEnvCss() {
  let el = document.getElementById('env-css');
  if (!el) { el = document.createElement('style'); el.id = 'env-css'; document.head.appendChild(el); }
  el.textContent = ENVS.list.map((e) => `:root[data-env="${e.id}"]{${Object.entries(e.vars).map(([k, v]) => `${k}:${v}`).join(';')}}`).join('\n');
}
const grad = (e) => `radial-gradient(120% 80% at 50% 0%, ${e.vars['--atm-a']} 0%, ${e.vars['--atm-b']} 55%, ${e.vars['--atm-c']} 100%)`;

/** Apply an environment, crossfading from the previous one. Safe to call every render (no-op when unchanged). */
export function applyEnv(id, { instant = false } = {}) {
  const e = envOf(id);
  if (!e || current === e.id) return;
  const prev = current && ENVS.byId[current];
  current = e.id;
  const atm = document.querySelector('.atmosphere');
  if (prev && atm && !instant && !document.documentElement.classList.contains('reduce-motion')) {
    const fade = document.createElement('div');
    fade.className = 'env-fade'; fade.style.background = grad(prev);
    atm.appendChild(fade);
    requestAnimationFrame(() => requestAnimationFrame(() => fade.classList.add('out')));
    setTimeout(() => fade.remove(), 1400);
  }
  document.documentElement.dataset.env = e.id;
  document.body.classList.toggle('has-moon', !!e.moon);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', e.vars['--obsidian']);
  setParticleStyle(e.particles);
  setEnvSound(e.sound || 1);
}
