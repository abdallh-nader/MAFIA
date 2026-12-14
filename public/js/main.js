// Application controller: routing, API, realtime connection, event handling and rendering.
import { loadLocales, initialLang, setLang, t, lang, onLang, esc } from './i18n.js';
import { patch } from './morph.js';
import { startParticles } from './fx.js';
import * as audio from './audio.js';
import { S, saveSession, clearSession, nowMs, me, priv, nameOf } from './state.js';
import { loadCatalog, presetFor, ROLE_IDS, ROLES, THEMES, ENVS, LIMITS, totalOf, autoBalance, roleCap } from './catalog.js';
import { installThemeCss } from './cardthemes.js';
import { installEnvCss, applyEnv, activeEnvId } from './env.js';
import { prefs, setPref, resetPrefs, apply as applyPrefs, motionReduced, speedFactor } from './prefs.js';
import { loadPresets, savePresets } from './config.js';
import { fmtVal } from './stats.js';
import { copyText, errText, toast, inviteUrl, vibrate } from './util.js';
import { topbar, landing, create, join, lobby, reveal, game, victory } from './screens.js';
import { statsBody } from './stats.js';
import { overlayHTML } from './overlays.js';
import * as narr from './narrator.js';
import * as voice from './voice.js';
import { AVATAR_COUNT } from './art.js';

const app = document.getElementById('app');
const overlayRoot = document.getElementById('overlay-root');
let es = null;

// ------------------------------------------------------------ API
async function api(method, path, body, token) {
  try {
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data = null; try { data = await res.json(); } catch { /* empty */ }
    return { ok: res.ok, status: res.status, data };
  } catch { return { ok: false, status: 0, data: { error: 'err.network' } }; }
}
async function send(type, payload = {}) {
  const s = S.session; if (!s) return { ok: false };
  const r = await api('POST', `/api/rooms/${s.code}/action`, { type, payload }, s.token);
  if (!r.ok) { toast(errText(r.data?.error, r.data?.params), 'error'); vibrate([20, 40, 20]); }
  return r;
}

// ------------------------------------------------------------ routing
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
function parseRoute(path) {
  let m;
  if ((m = path.match(/^\/join\/([A-Za-z0-9]{3,12})\/?$/))) return { name: 'join', code: normCode(m[1]) };
  if (path.startsWith('/join')) return { name: 'join', code: '' };
  if (path === '/create') return { name: 'create' };
  if ((m = path.match(/^\/room\/([A-Za-z0-9]{3,12})\/?$/))) return { name: 'room', code: normCode(m[1]) };
  return { name: 'landing' };
}
function navigate(to, replace = false) {
  if (location.pathname !== to) history[replace ? 'replaceState' : 'pushState']({}, '', to);
  applyRoute();
}
window.addEventListener('popstate', applyRoute);

function newDraft() {
  let name = ''; try { name = localStorage.getItem('mafia.name') || ''; } catch { /* ignore */ }
  return { name, avatar: Math.floor(Math.random() * AVATAR_COUNT), hostMode: 'plays', check: null, settings: {
    maxPlayers: 7, roles: presetFor(7), roleCfg: {}, cards: {}, cardTheme: THEMES.default, environment: ENVS.default,
    nightSec: 30, speakSec: 30, voteSec: 30, tiebreakSec: 30, discussion: true, oath: true, quietFirstNight: true,
    doctorSelf: 'once', sniperMode: 'game', mayorMultiplier: 2, tieBreak: 'none', spectators: true, avatars: true, sfx: true } };
}
/** Debounced server-side validation of the create-room draft (same code path the server applies at creation). */
let vTimer = 0; let vSeq = 0;
function revalidate() {
  clearTimeout(vTimer);
  vTimer = setTimeout(async () => {
    const d = S.draft; if (!d) return; const seq = ++vSeq;
    const r = await api('POST', '/api/validate', { players: d.settings.maxPlayers, settings: d.settings });
    if (seq === vSeq && S.draft === d && r.ok) { d.check = r.data; render(); }
  }, 120);
}

function applyRoute() {
  S.route = parseRoute(location.pathname);
  S.ui.modal = null; S.ui.previewTheme = null;
  const r = S.route;
  if (r.name === 'create' && !S.draft) S.draft = newDraft();
  if (r.name === 'create') revalidate();
  if (r.name === 'join') {
    if (S.session && r.code && S.session.code === r.code) return navigate(`/room/${r.code}`, true);
    if (S.join.code !== r.code) { S.join = { ...S.join, code: r.code, info: null, error: null }; }
    if (r.code && !S.join.info) checkCode();
    if (!S.join.name) { try { S.join.name = localStorage.getItem('mafia.name') || ''; } catch { /* ignore */ } S.join.avatar = Math.floor(Math.random() * AVATAR_COUNT); }
  }
  if (r.name === 'room') {
    if (!S.session || S.session.code !== r.code) return navigate(`/join/${r.code}`, true);
    if (!es) connect();
  }
  render();
}

// ------------------------------------------------------------ realtime
function connect() {
  const s = S.session; if (!s) return;
  closeStream();
  es = new EventSource(`/api/events?code=${encodeURIComponent(s.code)}&token=${encodeURIComponent(s.token)}`);
  es.addEventListener('state', (ev) => { S.conn = 'open'; onState(JSON.parse(ev.data)); });
  es.addEventListener('closed', (ev) => { let r = 'closed'; try { r = JSON.parse(ev.data).reason; } catch { /* ignore */ } dropSession(r === 'expired' ? 'toast.roomExpired' : 'toast.roomClosed'); });
  es.addEventListener('kicked', () => dropSession('toast.kicked'));
  es.addEventListener('rtc', (ev) => { try { voice.onSignal(JSON.parse(ev.data)); } catch { /* ignore */ } });
  voice.setSession(s, toast);
  es.onopen = () => { if (S.conn === 'lost') toast(t('toast.connectionBack')); S.conn = 'open'; };
  es.onerror = () => {
    if (!es) return;
    if (es.readyState === 2) { dropSession('toast.roomClosed'); return; } // server refused (room/session gone)
    if (S.conn !== 'lost') { S.conn = 'lost'; toast(t('toast.connectionLost'), 'error'); }
  };
}
function closeStream() { if (es) { es.onerror = null; es.close(); es = null; } }
function dropSession(msgKey) {
  voice.stop(); voice.setSession(null); closeStream(); clearSession(); S.session = null; S.view = null; S.lastSeq = null; S.elim = null; S.elimQueue = []; S.matches = null; S.lastPhaseKey = null;
  if (msgKey) toast(t(msgKey));
  audio.setMood('menu');
  if (S.route.name === 'room') navigate('/', true); else render();
}

function onState(view) {
  S.offset = view.serverNow - Date.now();
  const prev = S.view; S.view = view;
  voice.setView(view);
  handleEvents(view, prev);
  handlePhase(view, prev);
  render();
}

function handleEvents(view, prev) {
  const maxSeq = view.log.reduce((a, e) => Math.max(a, e.seq), 0);
  if (S.lastSeq === null) { S.lastSeq = maxSeq; return; }
  const fresh = view.log.filter((e) => e.seq > S.lastSeq).sort((a, b) => a.seq - b.seq);
  S.lastSeq = Math.max(S.lastSeq, maxSeq);
  for (const e of fresh) {
    switch (e.k) {
      case 'ev.elim': S.elimQueue.push(e); break;
      case 'ev.sniper.shot': audio.play('shot'); break;
      case 'ev.oath.swore': audio.play('whisper'); break;
      case 'ev.hostChanged': if (view.me?.isHost && !prev?.me?.isHost) toast(t('toast.hostNow')); break;
      default: break;
    }
  }
  if (!S.elim) showNextElim();
}

let elimTimer = 0;
function showNextElim() {
  if (S.elim || !S.elimQueue.length) return;
  S.elim = S.elimQueue.shift(); S.ui.elimFlipped = false;
  audio.play('impact'); vibrate([60, 40, 120]);
  setTimeout(() => { S.ui.elimFlipped = true; audio.play('reveal'); render(); }, 900);
  clearTimeout(elimTimer); elimTimer = setTimeout(dismissElim, 9500);
}
function dismissElim() { clearTimeout(elimTimer); S.elim = null; S.ui.elimFlipped = false; showNextElim(); render(); }

function handlePhase(view, prev) {
  const g = view.game;
  const key = `${view.status}|${g?.round}|${g?.phase}|${g?.vote?.kind || ''}`;
  if (key !== S.lastPhaseKey) {
    const first = S.lastPhaseKey === null;
    S.lastPhaseKey = key;
    S.ui.voteSel = null; S.ui.gbSel = null; S.ui.expelConfirm = false; S.ui.nightSel = {}; S.ui.endConfirm = null;
    if (S.ui.modal && !['rules', 'settings', 'history', 'card'].includes(S.ui.modal.type)) S.ui.modal = null;
    const ph = g?.phase;
    audio.setMood(view.status === 'ended' ? 'final' : view.status === 'playing' ? (ph === 'night' ? 'night' : ph === 'voting' ? 'vote' : ph === 'reveal' ? 'menu' : 'day') : 'menu');
    if (!first && ph === 'night') audio.play('night_fall');
    else if (!first && ph === 'voting') audio.play('vote_start');
    else if (!first && ph === 'announce') audio.play('bell');
    if (prev?.status === 'ended' && view.status === 'lobby') { S.ui.flipped = false; S.ui.victoryFor = null; fetchMatches(); }
    if (view.status === 'lobby') { S.ui.flipped = false; S.ui.cardShown = false; S.ui.dismiss = {}; }
  }
  if (view.status === 'ended' && S.ui.victoryFor !== g.startedAt) {
    S.ui.victoryFor = g.startedAt;
    const mine = view.private?.team;
    const won = g.winner !== 'draw' && mine === g.winner;
    audio.play(won || !mine ? 'win' : 'lose');
    confetti(g.winner);
  }
  // The narrator reads each night step once (online) or each host script step (cards mode, host phone only).
  const stepKey = g?.phase === 'night' && g.nightStep ? `n|${g.round}|${g.nightStep.kind}`
    : g?.phase === 'live' && g.live?.step && view.me?.isHost ? `l|${g.round}|${g.live.step}` : null;
  if (stepKey && stepKey !== S.lastStepKey) audio.play('wake');
  if (stepKey && stepKey !== S.lastStepKey) narr.say(t(`narr.${stepKey.split('|')[2]}`), { id: stepKey.split('|')[2] });
  else if (!stepKey && S.lastStepKey?.startsWith('n|') && g?.phase === 'announce') narr.say(t('narr.dawn'), { id: 'dawn' });
  S.lastStepKey = stepKey;
  if (view.private?.silenced && !prev?.private?.silenced) toast(t('toast.silenced'));
  if (g?.speak?.current === view.me?.id && prev?.game?.speak?.current !== view.me?.id) { toast(t('toast.yourTurn')); vibrate(80); }
}

async function fetchMatches() {
  const s = S.session; if (!s) return;
  const r = await api('GET', `/api/rooms/${s.code}/matches`, null, s.token);
  if (r.ok) { S.matches = r.data.matches; render(); }
}
function confetti(winner) {
  if (document.documentElement.classList.contains('reduce-motion')) return;
  const colors = winner === 'good' ? ['#247A59', '#C9A45C', '#F2EDE4'] : ['#8E1728', '#C9A45C', '#d9534f'];
  const box = document.createElement('div'); box.className = 'confetti';
  for (let i = 0; i < 42; i++) {
    const el = document.createElement('i');
    el.style.cssText = `left:${Math.random() * 100}vw;background:${colors[i % colors.length]};animation-duration:${3 + Math.random() * 3}s;animation-delay:${Math.random() * 1.5}s`;
    box.appendChild(el);
  }
  document.body.appendChild(box); setTimeout(() => box.remove(), 8000);
}

// ------------------------------------------------------------ rendering
let raf = 0;
const voiceRoot = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'voiceRoot' }));
voice.onChange(() => render());
function voiceHTML() {
  const v = S.view;
  if (S.route.name !== 'room' || !v || !v.me || v.me.spectator && v.status === 'playing' && !voice.isOn()) return '';
  if (v.settings?.playMode === 'cards' && v.status === 'playing') return '';
  const on = voice.isOn(); const talk = on && voice.canTalk(v, v.me.id);
  const n = v.players.filter((p) => p.voice).length;
  const cls = !on ? 'off' : talk ? 'live' : 'muted';
  const label = !on ? t('voice.join') : talk ? t('voice.live') : t('voice.listen');
  return `<button class="voice-fab ${cls}" data-act="voice-toggle" aria-label="${esc(t('voice.title'))}"><span class="ico">${talk ? '🎙️' : on ? '🔇' : '🎤'}</span><span class="lbl">${esc(label)}</span>${n ? `<span class="cnt">${n}</span>` : ''}</button>`;
}
function render() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; doRender(); }); }
function doRender() {
  const r = S.route; const v = S.view;
  let html;
  if (r.name === 'landing') html = landing();
  else if (r.name === 'create') html = create();
  else if (r.name === 'join') html = join();
  else if (!v) html = `<div class="loading"><div class="spinner"></div><div class="muted">${t('app.loading')}</div></div>`;
  else if (v.status === 'lobby') html = lobby();
  else if (v.status === 'playing' && v.game.phase === 'reveal') html = reveal();
  else html = game() + (v.status === 'ended' ? victory() : '');
  patch(app, topbar() + html);
  patch(voiceRoot, voiceHTML());
  patch(overlayRoot, r.name === 'room' && v ? overlayHTML() : (S.ui.modal ? overlayHTML() : ''));
  const ph = r.name === 'room' && v?.game ? v.game.phase : null;
  document.body.classList.toggle('phase-night', ph === 'night');
  document.body.classList.toggle('phase-day', ['announce', 'discussion', 'voting', 'vote_result'].includes(ph));
  document.title = `${t('app.name')} · ${t('app.tagline')}`;
  applyEnv(activeEnvId());
  animateCounters();
  document.querySelectorAll('[data-scroll-bottom]').forEach((el) => { el.scrollTop = el.scrollHeight; });
  tickTimers();
}
onLang(() => { render(); if (S.session) send('set_lang', { lang }); });

// stat counters count up once per match view (never again on re-render); reduced motion skips straight to the value
const counted = new Set();
function animateCounters() {
  document.querySelectorAll('[data-count]').forEach((el) => {
    const key = `${el.dataset.ckey}|${S.view?.game?.startedAt || ''}|${S.ui.modal?.type || ''}|${S.ui.modal?.idx ?? ''}`;
    if (counted.has(key)) return; counted.add(key);
    const to = +el.dataset.count; const fmt = el.dataset.fmt;
    if (!to || motionReduced()) return;
    const dur = 1100 * speedFactor(); const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur); const e = 1 - (1 - k) ** 3;
      el.textContent = fmtVal(Math.round(to * e), fmt);
      if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = fmtVal(to, fmt);
    };
    el.textContent = fmtVal(0, fmt); requestAnimationFrame(step);
  });
}

// countdowns follow the server clock
let lastTickSec = -1;
function fmtT(ms) { const s = Math.ceil(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s); }
function tickTimers() {
  const now = nowMs();
  document.querySelectorAll('[data-end]').forEach((el) => {
    const end = +el.dataset.end; if (!end) { el.textContent = '--'; return; }
    const ms = Math.max(0, end - now);
    const txt = fmtT(ms); if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('low', ms > 0 && ms <= 5000);
  });
  const main = document.querySelector('.gamebar .timer[data-end]');
  const bar = document.querySelector('.gamebar [data-bar]');
  if (main && bar && +main.dataset.dur) bar.style.width = `${Math.max(0, Math.min(100, ((+main.dataset.end - now) / +main.dataset.dur) * 100))}%`;
  else if (bar) bar.style.width = '100%';
  if (main && S.view?.me?.alive && ['night', 'voting'].includes(S.view.game?.phase)) {
    const ms = +main.dataset.end - now; const sec = Math.ceil(ms / 1000);
    if (ms > 0 && sec <= 5 && sec !== lastTickSec) { lastTickSec = sec; audio.play('tick'); }
  }
}
setInterval(tickTimers, 250);

// ------------------------------------------------------------ settings helpers
const inCreate = () => S.route.name === 'create';
const curSettings = () => (inCreate() ? S.draft.settings : S.view?.settings);
function setSetting(key, val) {
  if (inCreate()) {
    const s = S.draft.settings;
    if (key === 'maxPlayers') { val = Math.max(LIMITS.min, Math.min(LIMITS.max, Math.round(+val) || 7)); s.maxPlayers = val; s.roles = presetFor(val); s.cards = {}; }
    else s[key] = val;
    if (key === 'playMode' && val === 'cards') S.draft.hostMode = 'organizer'; // a cards-only game is moderated by the host
    revalidate(); render();
  } else send('configure', { settings: { [key]: val } });
}
/** Commit a patch of config fields ({roles, roleCfg, cards, cardTheme, environment...}) to the draft or the room. */
function commitCfg(patch) {
  if (inCreate()) { Object.assign(S.draft.settings, patch); revalidate(); render(); } else send('configure', { settings: patch });
}
const clone = (o) => JSON.parse(JSON.stringify(o || {}));
function cfgEdit(el) {
  const kind = el.dataset.cfg; const r = el.dataset.role;
  const base = curSettings(); const roleCfg = clone(base.roleCfg); const cards = clone(base.cards);
  const parse = (prop, raw) => (prop === 'desc' ? raw.trim() : raw.trim() === '' ? undefined : Number(raw));
  if (kind === 'enabled') {
    roleCfg[r] = roleCfg[r] || {};
    if (el.checked) delete roleCfg[r].enabled; else roleCfg[r].enabled = false;
  } else if (kind === 'role') {
    roleCfg[r] = roleCfg[r] || {}; const v = parse(el.dataset.prop, el.value);
    if (v === undefined || v === '') delete roleCfg[r][el.dataset.prop]; else roleCfg[r][el.dataset.prop] = v;
  } else if (kind === 'card') {
    const i = +el.dataset.idx; const list = cards[r] || [];
    while (list.length <= i) list.push(null);
    const c = list[i] || {}; const v = parse(el.dataset.prop, el.value);
    if (v === undefined || v === '') delete c[el.dataset.prop]; else c[el.dataset.prop] = v;
    list[i] = Object.keys(c).length ? c : null; cards[r] = list;
  }
  for (const k of Object.keys(roleCfg)) if (!Object.keys(roleCfg[k]).length) delete roleCfg[k];
  for (const k of Object.keys(cards)) { while (cards[k].length && !cards[k][cards[k].length - 1]) cards[k].pop(); if (!cards[k].length) delete cards[k]; }
  commitCfg({ roleCfg, cards });
}
const snapshot = () => { const s = curSettings(); return { roles: { ...s.roles }, roleCfg: clone(s.roleCfg), cards: clone(s.cards) }; };
function applyPreset(p) {
  const patch = { roles: { ...p.roles }, roleCfg: clone(p.roleCfg), cards: clone(p.cards) };
  if (inCreate()) patch.maxPlayers = Math.max(LIMITS.min, Math.min(LIMITS.max, totalOf(p.roles) || S.draft.settings.maxPlayers));
  commitCfg(patch);
}

// ------------------------------------------------------------ events
const NIGHT_KEY = { mafia_kill: 'kill', mafia_suggest: 'suggestion', silence: 'silence', protect: 'protect', investigate: 'investigate' };
const H = {
  noop() {},
  nav(el) { navigate(el.dataset.to); },
  lang() { setLang(lang === 'ar' ? 'en' : 'ar'); },
  scrollhow() { document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' }); },
  resume() { if (S.session) navigate(`/room/${S.session.code}`); },
  modal(el) { S.ui.modal = { type: el.dataset.modal }; render(); },
  'modal-close'() { S.ui.modal = null; render(); },
  'overlay-bg'(el, e) { if (e.target === el) { S.ui.modal = null; render(); } },
  confirm(el) { if (el.dataset.what === 'close') { S.ui.modal = { type: 'confirm', text: t('lobby.closeConfirm'), act: 'close-room' }; render(); } },
  'pick-avatar'(el) { const i = +el.dataset.i; if (el.dataset.scope === 'draft') S.draft.avatar = i; else S.join.avatar = i; render(); },
  'players-step'(el) { setSetting('maxPlayers', curSettings().maxPlayers + +el.dataset.d); },
  set(el) { const v = el.dataset.val; setSetting(el.dataset.key, /^\d+$/.test(v) ? +v : v); },
  'set-host-mode'(el) { if (S.route.name === 'create') { S.draft.hostMode = el.dataset.val; render(); } else send('configure', { hostMode: el.dataset.val, settings: {} }); },
  role(el) {
    const roles = { ...curSettings().roles }; const r = el.dataset.role;
    roles[r] = Math.max(0, Math.min(roleCap(r, curSettings().maxPlayers), (roles[r] || 0) + +el.dataset.d));
    commitCfg({ roles });
  },
  balance() {
    if (inCreate()) { S.draft.settings.roles = autoBalance(S.draft.settings.roles, S.draft.settings.maxPlayers); revalidate(); render(); } else send('balance', { preset: false });
  },
  preset() { // restore defaults: preset role counts + every card/role override cleared
    if (inCreate()) { const s = S.draft.settings; s.roles = presetFor(s.maxPlayers); s.roleCfg = {}; s.cards = {}; revalidate(); render(); } else send('balance', { preset: true });
  },
  // ---- night: choose a player, then Confirm (locked). The Silencer may skip.
  'night-sel'(el) { (S.ui.nightSel ||= {})[el.dataset.kind] = el.dataset.target; audio.play('click'); render(); },
  async 'night-confirm'(el) {
    const kind = el.dataset.kind; const target = S.ui.nightSel?.[kind] ?? priv()?.night?.[{ kill: 'kill', silence: 'silence', protect: 'protect', investigate: 'investigate', shoot: 'shoot' }[kind]] ?? null;
    if (!target) return;
    const r = await send('night_confirm', { kind, target });
    if (r?.ok) { audio.play('whisper'); if (S.ui.nightSel) delete S.ui.nightSel[kind]; }
  },
  async 'night-skip'(el) { const r = await send('night_confirm', { kind: el.dataset.kind, target: null }); if (r?.ok && S.ui.nightSel) delete S.ui.nightSel[el.dataset.kind]; },
  dismiss(el) { (S.ui.dismiss ||= {})[`${el.dataset.k}-${S.view.game.round}`] = true; render(); },
  // ---- cards-only mode (host moderates a real-life game)
  'toggle-card'() { S.ui.cardShown = !S.ui.cardShown; audio.play('flip'); render(); },
  'mod-start'() { send('mod_start'); },
  'mod-next'() { send('mod_next'); },
  'mod-back'() { send('mod_back'); },
  'mod-set'(el) { send('mod_night_set', { kind: el.dataset.kind, target: el.dataset.target || null }); },
  'mod-goodboy'(el) { send('mod_goodboy', { target: el.dataset.target }); },
  'mod-apply'() { send('mod_night_apply'); },
  'mod-mayor'(el) { send('mod_mayor', { target: el.dataset.target }); },
  'mod-vote'(el) { send('mod_vote_set', { target: el.dataset.target, count: +el.dataset.n }); },
  'mod-vote-apply'(el) { send('mod_vote_apply', { target: el.dataset.target || null }); },
  narrate(el) { narr.say(t(`narr.${el.dataset.step}`), { force: true, id: el.dataset.step }); },
  'mod-eliminate'(el) { send('mod_eliminate', { target: el.dataset.target }); },
  'mod-revive'(el) { send('mod_revive', { target: el.dataset.target }); },
  'mod-end-ask'(el) { S.ui.endConfirm = el.dataset.winner; render(); },
  'mod-end-cancel'() { S.ui.endConfirm = null; render(); },
  async 'mod-end'(el) { S.ui.endConfirm = null; await send('mod_end', { winner: el.dataset.winner }); },
  'cfg-open'(el) { const o = (S.ui.cfgOpen = S.ui.cfgOpen || {}); o[el.dataset.role] = !o[el.dataset.role]; render(); },
  'cfg-card-reset'(el) {
    const cards = clone(curSettings().cards); const r = el.dataset.role; const i = +el.dataset.idx;
    if (cards[r]) { cards[r][i] = null; while (cards[r].length && !cards[r][cards[r].length - 1]) cards[r].pop(); if (!cards[r].length) delete cards[r]; }
    commitCfg({ cards });
  },
  'preset-save'() {
    const name = (S.ui.presetName || '').trim(); if (!name) return;
    const list = loadPresets().filter((p) => p.name !== name);
    list.unshift({ name, ...snapshot() }); savePresets(list); S.ui.presetName = ''; toast(t('cfg.preset.saved')); render();
  },
  'preset-apply'(el) { const p = loadPresets()[+el.dataset.i]; if (p) { applyPreset(p); toast(t('cfg.preset.applied', { name: p.name })); } },
  'preset-update'(el) { const list = loadPresets(); const p = list[+el.dataset.i]; if (p) { list[+el.dataset.i] = { name: p.name, ...snapshot() }; savePresets(list); toast(t('cfg.preset.saved')); render(); } },
  'preset-rename'(el) { const list = loadPresets(); const p = list[+el.dataset.i]; const name = (S.ui.presetName || '').trim(); if (p && name) { p.name = name; savePresets(list); S.ui.presetName = ''; render(); } },
  'preset-delete'(el) { const list = loadPresets(); list.splice(+el.dataset.i, 1); savePresets(list); toast(t('cfg.preset.deleted')); render(); },
  'theme-preview'(el) { S.ui.previewTheme = el.dataset.id; render(); },
  'theme-flip'() { S.ui.previewFlip = S.ui.previewFlip === false; audio.play('flip'); render(); },
  'theme-apply'(el) { S.ui.previewTheme = el.dataset.id; commitCfg({ cardTheme: el.dataset.id }); },
  'env-apply'(el) { commitCfg({ environment: el.dataset.id }); },
  'stats-tab'(el) { S.ui.statsTab = el.dataset.tab; render(); },
  'match-open'(el) { S.ui.modal = { type: 'match', idx: +el.dataset.i }; S.ui.statsTab = 'overview'; render(); },
  pref(el) { setPref({ [el.dataset.key]: el.dataset.val }); render(); },
  'prefs-reset'() { resetPrefs(); render(); },
  async 'leave-spectate'() { if (S.view?.me?.spectator) await send('leave'); dropSession(null); },
  async 'create-submit'() {
    const d = S.draft; S.ui.busy = true; render();
    const r = await api('POST', '/api/rooms', { name: d.name, avatar: d.avatar, hostMode: d.hostMode, settings: d.settings, lang });
    S.ui.busy = false;
    if (!r.ok) { toast(errText(r.data?.error, r.data?.params), 'error'); render(); return; }
    try { localStorage.setItem('mafia.name', d.name.trim()); } catch { /* ignore */ }
    S.session = { code: r.data.code, playerId: r.data.playerId, token: r.data.token }; saveSession(S.session);
    S.view = null; S.lastSeq = null; S.lastPhaseKey = null; S.draft = null;
    navigate(`/room/${r.data.code}`);
  },
  'join-check': () => checkCode(),
  async 'join-submit'() {
    const j = S.join; S.ui.busy = true; render();
    const r = await api('POST', `/api/rooms/${j.code}/join`, { name: j.name, avatar: j.avatar, lang });
    S.ui.busy = false;
    if (!r.ok) { j.error = errText(r.data?.error, r.data?.params); if (r.status === 404 || r.status === 409) j.info = null; render(); return; }
    try { localStorage.setItem('mafia.name', j.name.trim()); } catch { /* ignore */ }
    S.session = { code: r.data.code, playerId: r.data.playerId, token: r.data.token }; saveSession(S.session);
    S.view = null; S.lastSeq = null; S.lastPhaseKey = null; S.join = { code: '', info: null, name: '', avatar: 0, error: null, checking: false };
    navigate(`/room/${r.data.code}`);
  },
  async 'copy-code'() { toast(t((await copyText(S.view.code)) ? 'toast.copied' : 'err.server')); },
  async 'copy-link'() { toast(t((await copyText(inviteUrl(S.view.code))) ? 'toast.copied' : 'err.server')); },
  async share() {
    const url = inviteUrl(S.view.code); const text = t('lobby.shareText', { code: S.view.code });
    if (navigator.share) { try { await navigator.share({ title: 'MAFIA', text, url }); return; } catch { return; } }
    toast(t((await copyText(`${text}\n${url}`)) ? 'toast.copied' : 'err.server'));
  },
  start() { send('start'); },
  'lock-toggle'() { send('lock', { locked: !S.view.locked }); },
  kick(el) { send('kick', { target: el.dataset.target }); },
  async 'close-room'() { S.ui.modal = null; const r = await send('close_room'); if (r.ok) dropSession('toast.roomClosed'); },
  async 'leave-lobby'() { await send('leave'); dropSession(null); },
  'leave-final'() { dropSession(null); },
  restart() { send('restart'); },
  flipcard() { if (!S.ui.flipped) { S.ui.flipped = true; audio.play('flip'); render(); } },
  'confirm-role'() { send('confirm_role'); },
  night(el) {
    const type = el.dataset.type; const target = el.dataset.target;
    const cur = priv()?.night?.[NIGHT_KEY[type]];
    send(type, { target: cur === target ? null : target });
  },
  'vote-sel'(el) { S.ui.voteSel = el.dataset.target; render(); },
  async 'vote-send'() { if (S.ui.voteSel) { const r = await send('vote', { target: S.ui.voteSel }); if (r.ok) S.ui.voteSel = null; render(); } },
  async 'vote-clear'() { S.ui.voteSel = null; await send('vote', { target: null }); render(); },
  'done-speaking'() { send('done_speaking'); },
  'end-discussion'() { send('end_discussion'); },
  'accuse-pick'(el) { S.ui.modal = null; render(); send('accuse', { target: el.dataset.target }); },
  async 'hand-raise'() { await send('hand_raise'); },
  async 'hand-lower'() { await send('hand_lower'); },
  async 'hand-decide'(el) { await send('hand_decide', { playerId: el.dataset.pid, allow: el.dataset.allow === '1' }); },
  async 'voice-toggle'() { if (voice.isOn()) await voice.stop(send); else await voice.start(send); render(); },
  async 'oath-ask'(el) { S.ui.modal = null; render(); await send('oath_request', { target: el.dataset.target }); },
  async 'mayor-confirm'() { S.ui.modal = null; render(); await send('mayor_reveal'); },
  'sniper-pick'(el) { S.ui.modal = { type: 'sniper', target: el.dataset.target }; render(); },
  async 'sniper-fire'() { const tg = S.ui.modal?.target; S.ui.modal = null; render(); if (tg) await send('snipe', { target: tg, confirm: true }); },
  'gb-sel'(el) { S.ui.gbSel = el.dataset.target; render(); },
  async 'gb-confirm'() { if (S.ui.gbSel) { await send('goodboy_pick', { target: S.ui.gbSel }); S.ui.gbSel = null; } },
  'expel-ask'() { S.ui.expelConfirm = true; render(); },
  'expel-cancel'() { S.ui.expelConfirm = false; render(); },
  async 'oath-decide'(el) { await send('oath_decide', { decision: el.dataset.decision, oathId: +el.dataset.oath }); },
  'elim-dismiss'(el, e) { if (el.classList.contains('overlay') && e.target.closest('.elim-stage') && !e.target.closest('.btn')) { /* clicks on the card keep it open */ } dismissElim(); },
};

async function checkCode() {
  const j = S.join; j.checking = true; j.error = null; render();
  const r = await api('GET', `/api/rooms/${encodeURIComponent(j.code)}`);
  j.checking = false;
  if (r.ok) j.info = r.data; else { j.info = null; j.error = r.status === 404 ? t('join.invalid') : errText(r.data?.error); }
  render();
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = H[el.dataset.act]; if (!fn) return;
  if (el.dataset.act !== 'noop') audio.play('click');
  fn(el, e);
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-act="flipcard"]')) { e.preventDefault(); H.flipcard(); }
  if (e.key === 'Enter' && e.target.id === 'j-code') { e.preventDefault(); if (S.join.code.length >= 4) checkCode(); }
  if (e.key === 'Escape' && S.ui.modal) { S.ui.modal = null; render(); }
});
document.addEventListener('pointerdown', () => audio.unlock());
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.bind) {
    if (el.dataset.bind === 'join.code') { const c = normCode(el.value); el.value = c; if (c !== S.join.code) { S.join.code = c; S.join.info = null; S.join.error = null; } }
    else if (el.dataset.bind === 'join.name') S.join.name = el.value;
    else if (el.dataset.bind === 'draft.name') S.draft.name = el.value;
    else if (el.dataset.bind === 'preset.name') S.ui.presetName = el.value;
    render();
  }
  if (el.dataset.prefNum) { setPref({ [el.dataset.prefNum]: +el.value }); render(); }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.set) setSetting(el.dataset.set, el.checked);
  else if (el.dataset.setNum) setSetting(el.dataset.setNum, +el.value);
  else if (el.dataset.pref) { setPref({ [el.dataset.pref]: el.checked }); if (el.dataset.pref === 'musicOn' || el.dataset.pref === 'sfxOn') audio.unlock(); render(); }
  else if (el.dataset.cfg) cfgEdit(el);
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-form="chat"]'); if (!f) return;
  e.preventDefault();
  const input = f.querySelector('input[name="text"]'); const text = input.value.trim(); if (!text) return;
  input.value = '';
  const channel = f.dataset.channel === 'mafia' ? 'mafia' : 'town';
  if (channel === 'mafia') audio.play('whisper');
  await send('chat', { text, channel });
});

// ------------------------------------------------------------ boot
(async function boot() {
  await loadLocales();
  setLang(initialLang());
  try { await loadCatalog(); } catch { toast(t('err.network'), 'error'); }
  installThemeCss(); installEnvCss(); applyPrefs();
  applyEnv(activeEnvId(), { instant: true });
  startParticles(document.getElementById('particles'));
  if (S.session) connect();
  applyRoute();
  window.__mafia = { S, H, voice, send, navigate, setPref, render: doRender }; // handy for debugging and browser tests
})();
