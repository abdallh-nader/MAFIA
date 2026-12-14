// Host configurator: schema-driven (everything comes from the role registry catalog), shared by room creation and the lobby.
//   - role counts, availability, role-level properties, free-text descriptions
//   - per-card overrides (each card of a role can differ from its siblings)
//   - live summary + server validation messages
//   - presets (saved on this device, validated by the server whenever they are applied)
//   - card theme + environment pickers
import { t, esc, lang } from './i18n.js';
import { S } from './state.js';
import { ROLES, ROLE_IDS, THEMES, ENVS, totalOf, LIMITS, roleCap } from './catalog.js';
import { roleCard, hiddenCard, seg, rolePills } from './components.js';
import { themeOf } from './cardthemes.js';

// ------------------------------------------------------------ presets (per device)
const PKEY = 'mafia.presets';
export function loadPresets() { try { const p = JSON.parse(localStorage.getItem(PKEY) || '[]'); return Array.isArray(p) ? p.filter((x) => x && typeof x.name === 'string' && x.roles) : []; } catch { return []; } }
export function savePresets(list) { try { localStorage.setItem(PKEY, JSON.stringify(list.slice(0, 30))); } catch { /* ignore */ } }

const errMsg = (e) => { const p = { ...(e.params || {}) }; if (p.role) p.role = t(`role.${p.role}`); return t(e.code, p); };
const nm = (th) => th.name?.[lang] || th.name?.en || th.id;
const ds = (th) => th.desc?.[lang] || th.desc?.en || '';

const toggle = (key, label, on) => `<label class="switch"><span>${esc(label)}</span><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''}></label>`;
const num = (key, label, v, lo, hi) => `<div class="field"><label>${esc(label)}</label><input class="input" type="number" inputmode="numeric" min="${lo}" max="${hi}" data-set-num="${key}" value="${v}"></div>`;

function propInput(kind, role, prop, def, cur, placeholder, idx) {
  const attrs = `data-cfg="${kind}" data-role="${role}" data-prop="${prop}" ${idx !== undefined ? `data-idx="${idx}"` : ''}`;
  return `<label class="prop"><span>${esc(t(`prop.${prop}`))} <i class="muted">${def.min}–${def.max}</i></span>
    <input class="input" type="number" inputmode="numeric" min="${def.min}" max="${def.max}" step="1" ${attrs} value="${cur ?? ''}" placeholder="${esc(placeholder ?? def.default)}"></label>`;
}

function roleRow(r, s, summary) {
  const def = ROLES[r]; const count = s.roles[r] || 0;
  const cfg = s.roleCfg?.[r] || {}; const enabled = cfg.enabled !== false;
  const open = !!S.ui.cfgOpen?.[r];
  const row = summary?.rows?.find((x) => x.role === r);
  const props = Object.entries(def.props || {});
  const cards = s.cards?.[r] || [];
  const custom = row?.overridden ?? cards.filter((c, i) => c && i < count).length;
  const roleLevel = props.map(([k, d]) => propInput('role', r, k, d, cfg[k], d.default)).join('');
  const cardBlocks = count > 0 ? Array.from({ length: count }, (_, i) => {
    const c = cards[i] || {};
    const eff = (k, d) => cfg[k] ?? d.default;
    return `<div class="card-ovr ${Object.keys(c).length ? 'on' : ''}" data-key="ovr-${r}-${i}">
      <div class="row" style="justify-content:space-between"><strong>${esc(t('cfg.card.n', { n: i + 1 }))}</strong>
        <button type="button" class="btn small ghost" data-act="cfg-card-reset" data-role="${r}" data-idx="${i}" ${Object.keys(c).length ? '' : 'disabled'}>${esc(t('cfg.card.reset'))}</button></div>
      <div class="prop-grid">${props.map(([k, d]) => propInput('card', r, k, d, c[k], eff(k, d), i)).join('')}</div>
      <label class="prop wide"><span>${esc(t('cfg.desc'))}</span><textarea class="input" rows="2" maxlength="160" data-cfg="card" data-role="${r}" data-idx="${i}" data-prop="desc" placeholder="${esc(cfg.desc || t(`role.${r}.short`))}">${esc(c.desc || '')}</textarea></label>
    </div>`;
  }).join('') : `<div class="small muted">${esc(t('cfg.noCards'))}</div>`;
  return `<div class="cfg-role ${def.team} ${enabled ? '' : 'off'} ${open ? 'open' : ''}" data-key="cr-${r}">
    <div class="stepper ${def.team}">
      <div style="min-width:0"><div class="nm">${esc(t(`role.${r}`))} ${custom ? `<span class="chip gold small">${esc(t('cfg.overridden', { n: custom }))}</span>` : ''}${enabled ? '' : `<span class="chip red small">${esc(t('cfg.off'))}</span>`}</div><div class="ds">${esc(cfg.desc || t(`role.${r}.short`))}</div></div>
      <div class="step-ctl"><button type="button" data-act="role" data-role="${r}" data-d="-1" ${count <= 0 ? 'disabled' : ''} aria-label="-">−</button><b>${count}</b><button type="button" data-act="role" data-role="${r}" data-d="1" ${count >= roleCap(r, s.maxPlayers) || !enabled ? 'disabled' : ''} aria-label="+">+</button></div>
      <button type="button" class="icon-btn" data-act="cfg-open" data-role="${r}" aria-expanded="${open}" aria-label="${esc(t('cfg.role.edit'))}">${open ? '▴' : '⚙'}</button>
    </div>
    ${open ? `<div class="cfg-body">
      <label class="switch"><span>${esc(t('cfg.role.enabled'))}</span><input type="checkbox" data-cfg="enabled" data-role="${r}" ${enabled ? 'checked' : ''}></label>
      <div class="prop-grid">${roleLevel}</div>
      <label class="prop wide"><span>${esc(t('cfg.desc'))}</span><textarea class="input" rows="2" maxlength="160" data-cfg="role" data-role="${r}" data-prop="desc" placeholder="${esc(t(`role.${r}.short`))}">${esc(cfg.desc || '')}</textarea></label>
      <div class="label" style="margin-top:.6rem">${esc(t('cfg.cards'))}</div>
      <div class="stack">${cardBlocks}</div></div>` : ''}
  </div>`;
}

/** Live summary of the current configuration (server-computed counts when available, local fallback otherwise). */
export function summaryHTML(s, players, summary) {
  const total = summary?.total ?? totalOf(s.roles);
  const ok = summary ? summary.valid : total === players;
  const mafia = summary?.mafia ?? ROLE_IDS.filter((r) => ROLES[r].team === 'mafia').reduce((a, r) => a + (s.roles[r] || 0), 0);
  const errs = summary?.errors || []; const warns = summary?.warnings || [];
  return `<div class="cfg-summary ${ok ? 'ok' : 'bad'}">
    <div class="sum-nums"><div><b>${total}</b><span>${esc(t('cfg.summary.total'))} / ${players}</span></div><div class="red"><b>${mafia}</b><span>${esc(t('team.mafia'))}</span></div><div class="green"><b>${total - mafia}</b><span>${esc(t('team.good'))}</span></div></div>
    ${rolePills(s.roles)}
    ${errs.length ? `<div class="err-box"><strong>${esc(t('create.errors'))}</strong><ul>${errs.map((e) => `<li>${esc(errMsg(e))}</li>`).join('')}</ul></div>` : ''}
    ${warns.length ? `<div class="warn-box">${warns.map((e) => esc(errMsg(e))).join('<br>')}</div>` : ''}
  </div>`;
}

function presetBar() {
  const list = loadPresets();
  return `<div class="presets">
    <div class="label">${esc(t('cfg.presets'))}</div>
    <div class="row" style="margin:.4rem 0"><input class="input" maxlength="24" data-bind="preset.name" value="${esc(S.ui.presetName || '')}" placeholder="${esc(t('cfg.preset.name'))}" style="flex:1;min-width:8rem">
      <button type="button" class="btn small" data-act="preset-save" ${(S.ui.presetName || '').trim() ? '' : 'disabled'}>${esc(t('cfg.preset.save'))}</button></div>
    ${list.length ? `<div class="preset-list">${list.map((p, i) => `<div class="preset-item" data-key="ps-${i}"><div class="grow" style="min-width:0"><strong>${esc(p.name)}</strong><div class="small muted">${totalOf(p.roles)} · ${ROLE_IDS.filter((r) => p.roles[r] > 0).map((r) => `${esc(t(`role.${r}`))}×${p.roles[r]}`).join(' ')}</div></div>
      <button type="button" class="btn small primary" data-act="preset-apply" data-i="${i}">${esc(t('cfg.preset.apply'))}</button>
      <button type="button" class="btn small ghost" data-act="preset-update" data-i="${i}" title="${esc(t('cfg.preset.update.tip'))}">${esc(t('cfg.preset.update'))}</button>
      <button type="button" class="btn small ghost" data-act="preset-rename" data-i="${i}" ${(S.ui.presetName || '').trim() ? '' : 'disabled'} title="${esc(t('cfg.preset.rename.tip'))}">${esc(t('cfg.preset.rename'))}</button>
      <button type="button" class="btn small danger" data-act="preset-delete" data-i="${i}" aria-label="${esc(t('cfg.preset.delete'))}">✕</button></div>`).join('')}</div>` : `<div class="small muted">${esc(t('cfg.preset.none'))}</div>`}
  </div>`;
}

/** The full configurator. `summary` = latest server validation summary (or null while loading). */
export function settingsForm(s, { hostMode, players, summary, lobby = false }) {
  const roles = ROLE_IDS.map((r) => roleRow(r, s, summary)).join('');
  const cards = s.playMode === 'cards';
  return `<div class="stack">
    <div class="field"><label>${esc(t('mode.title'))}</label>
      <div class="stack">
        <button type="button" class="opt-card ${cards ? '' : 'on'}" data-act="set" data-key="playMode" data-val="online"><strong>${esc(t('mode.online'))}</strong><span class="small muted">${esc(t('mode.online.desc'))}</span></button>
        <button type="button" class="opt-card ${cards ? 'on' : ''}" data-act="set" data-key="playMode" data-val="cards"><strong>${esc(t('mode.cards'))}</strong><span class="small muted">${esc(t('mode.cards.desc'))}</span></button>
      </div></div>
    ${cards ? `<div class="small muted">${esc(t('mode.cards.host'))}</div>` : `<div class="field"><label>${esc(t('create.mode'))}</label>
      <div class="stack">
        <button type="button" class="opt-card ${hostMode === 'plays' ? 'on' : ''}" data-act="set-host-mode" data-val="plays"><strong>${esc(t('create.mode.plays'))}</strong><span class="small muted">${esc(t('create.mode.plays.desc'))}</span></button>
        <button type="button" class="opt-card ${hostMode === 'organizer' ? 'on' : ''}" data-act="set-host-mode" data-val="organizer"><strong>${esc(t('create.mode.organizer'))}</strong><span class="small muted">${esc(t('create.mode.organizer.desc'))}</span></button>
      </div></div>`}
    <div class="field"><label>${esc(t('create.max'))}</label>
      <div class="count-step"><button type="button" class="btn" data-act="players-step" data-d="-1" aria-label="-" ${s.maxPlayers <= LIMITS.min ? 'disabled' : ''}>−</button><output class="n">${s.maxPlayers}</output><button type="button" class="btn" data-act="players-step" data-d="1" aria-label="+" ${s.maxPlayers >= LIMITS.max ? 'disabled' : ''}>+</button></div></div>
    <div><div class="label">${esc(t('create.roles'))}</div>
      ${summaryHTML(s, players, summary)}
      <div class="row" style="margin:.5rem 0"><button type="button" class="btn small ghost" data-act="balance">${esc(t('create.roles.auto'))}</button><button type="button" class="btn small ghost" data-act="preset">${esc(t('cfg.restore'))}</button></div>
      <div class="stepper-list">${roles}</div></div>
    ${presetBar()}
    ${cards ? '' : `    <div><div class="label">${esc(t('create.timers'))}</div><div class="num-grid">
      ${num('nightSec', t('create.timer.night'), s.nightSec, 15, 180)}${num('speakSec', t('create.timer.speak'), s.speakSec, 10, 180)}
      ${num('voteSec', t('create.timer.vote'), s.voteSec, 10, 180)}${num('tiebreakSec', t('create.timer.tiebreak'), s.tiebreakSec, 10, 180)}</div></div>
    <div><div class="label">${esc(t('create.options'))}</div>
      ${toggle('discussion', t('create.opt.discussion'), s.discussion)}${toggle('oath', t('create.opt.oath'), s.oath)}${toggle('quietFirstNight', t('create.opt.quiet'), s.quietFirstNight)}
      ${toggle('spectators', t('create.opt.spectators'), s.spectators)}
      ${toggle('avatars', t('create.opt.avatars'), s.avatars)}
      <div class="switch" style="cursor:default"><span>${esc(t('create.opt.doctorSelfMode'))}</span>${seg('doctorSelf', [['none', t('create.opt.doctorSelf.none')], ['once', t('create.opt.doctorSelf.once')], ['always', t('create.opt.doctorSelf.always')]], s.doctorSelf)}</div>
      <div class="switch" style="cursor:default"><span>${esc(t('create.opt.sniper'))}</span>${seg('sniperMode', [['game', t('create.opt.sniper.game')], ['round', t('create.opt.sniper.round')]], s.sniperMode)}</div>
      <div class="switch" style="cursor:default"><span>${esc(t('create.opt.mayor'))}</span>${seg('mayorMultiplier', [[2, t('create.opt.mayor2')], [3, t('create.opt.mayor3')]], s.mayorMultiplier)}</div>
      <div class="switch" style="cursor:default"><span>${esc(t('create.opt.tie'))}</span>${seg('tieBreak', [['none', t('create.opt.tie.none')], ['random', t('create.opt.tie.random')]], s.tieBreak)}</div>
    </div>`}
    ${lookPicker(s, { editable: true })}
  </div>`;
}

// ------------------------------------------------------------ look: card themes + environments
const SAMPLES = ['mafia_boss', 'doctor', 'detective', 'citizen'];
/** Preview/selection UI. Selecting changes ONLY the visuals; the preview flips sample cards in the chosen theme. */
export function lookPicker(s, { editable }) {
  const sel = S.ui.previewTheme || s.cardTheme || THEMES.default;
  const th = themeOf(sel);
  const flipped = S.ui.previewFlip !== false;
  const samples = SAMPLES.filter((r) => ROLES[r]).concat(ROLES.detective ? [] : []);
  const applied = s.cardTheme || THEMES.default;
  const env = s.environment || ENVS.default;
  return `<div class="look" data-key="look"><div class="label">${esc(t('look.theme'))}</div>
    <div class="theme-list" role="listbox">${THEMES.list.map((x) => `<button type="button" role="option" aria-selected="${x.id === sel}" class="theme-chip ${x.id === sel ? 'on' : ''} ${x.id === applied ? 'applied' : ''}" data-act="theme-preview" data-id="${x.id}"><i style="background:${esc(x.swatch)}"></i><span>${esc(nm(x))}</span></button>`).join('')}</div>
    <div class="theme-preview" data-ct-preview="${th.id}">
      <div class="small muted" style="margin-bottom:.4rem">${esc(ds(th))}</div>
      <div class="sample-cards">${samples.map((r) => roleCard(r, { size: 'sm', flipped, isStatic: true, theme: th.id })).join('')}${hiddenCard('sm', '', { theme: th.id })}</div>
      <div class="row" style="justify-content:center;margin-top:.6rem">
        <button type="button" class="btn small ghost" data-act="theme-flip">${esc(t('look.flip'))}</button>
        ${editable ? `<button type="button" class="btn small primary" data-act="theme-apply" data-id="${th.id}" ${th.id === applied ? 'disabled' : ''}>${esc(t(th.id === applied ? 'look.applied' : 'look.apply'))}</button>
        <button type="button" class="btn small ghost" data-act="theme-apply" data-id="${THEMES.default}" ${applied === THEMES.default ? 'disabled' : ''}>${esc(t('look.reset'))}</button>` : ''}
      </div>
      ${editable ? '' : `<div class="small muted center" style="margin-top:.4rem">${esc(t('look.hostOnly'))}</div>`}
    </div>
    <div class="label" style="margin-top:.9rem">${esc(t('look.env'))}</div>
    <div class="env-list">${ENVS.list.map((e) => `<button type="button" class="env-card ${e.id === env ? 'on' : ''}" ${editable ? '' : 'disabled'} data-act="env-apply" data-id="${e.id}" style="background:radial-gradient(120% 90% at 50% 0%, ${esc(e.vars['--atm-a'])}, ${esc(e.vars['--atm-b'])} 60%, ${esc(e.vars['--atm-c'])})"><strong>${esc(nm(e))}</strong><span>${esc(ds(e))}</span></button>`).join('')}</div>
  </div>`;
}
