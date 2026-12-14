import { t, esc, lang } from './i18n.js';
import { roleArt, cardBack, avatar } from './art.js';
import { ROLE_IDS, ROLES, totalOf } from './rules.js';
import { S } from './state.js';
import { themeOf, activeThemeId, ornamentLayer } from './cardthemes.js';

export const av = (idx, cls = '') => (S.view && S.view.settings.avatars === false ? '' : avatar(idx, cls));
export const teamOfRole = (r) => ROLES[r]?.team || 'good';
export const rtag = (role) => `<span class="rtag ${teamOfRole(role)}">${esc(t(`role.${role}`))}</span>`;

/**
 * The ONE card component. Visuals come from the active card theme (data-ct on the wrapper -> --ct-* variables);
 * the markup is identical for every theme. States: face-down, flipped (revealed), selected, disabled, static.
 *  card = resolved card properties ({ value, power, priority, desc }) to show custom description / values.
 */
export function roleCard(role, { size = '', flipped = true, isStatic = false, act = '', theme = null, selected = false, disabled = false, card = null, showValues = false } = {}) {
  const team = teamOfRole(role);
  const th = themeOf(theme || activeThemeId());
  const desc = card?.desc || t(`role.${role}.short`);
  const vals = showValues && card ? ['value', 'power', 'priority'].filter((k) => card[k] !== undefined && ROLES[role]?.props?.[k]).map((k) => `<span class="cv" title="${esc(t(`prop.${k}`))}">${esc(t(`prop.${k}.abbr`))} ${card[k]}</span>`).join('') : '';
  return `<div class="rcard-wrap ${size} ${flipped ? 'is-flipped' : ''} ${isStatic ? 'static' : ''} ${act ? 'interactive' : ''} ${selected ? 'selected' : ''} ${disabled ? 'disabled' : ''}" data-ct="${th.id}" data-hover="${th.hover}" data-reveal="${th.reveal}" data-key="card-${role}-${size}-${th.id}">
    <div class="flip-inner" ${act ? `data-act="${act}" role="button" tabindex="0"` : ''} aria-label="${esc(t(`role.${role}`))}">
      <div class="face back">${cardBack(th.back.pattern)}</div>
      <div class="face front"><div class="rcard ${team}">
        <div class="banner"><span>${esc(t(`team.${team}`))}</span><span>✦</span></div>
        <div class="artbox">${roleArt(role)}</div>
        <div class="nm">${esc(t(`role.${role}`))}</div>
        <div class="ds">${esc(desc)}</div>
        ${vals ? `<div class="cvals">${vals}</div>` : ''}
        ${ornamentLayer(th.ornament)}
      </div></div>
    </div></div>`;
}

/** A face-down card in the active (or given) theme. */
export function hiddenCard(size = '', act = '', { theme = null, selected = false, disabled = false } = {}) {
  const th = themeOf(theme || activeThemeId());
  return `<div class="rcard-wrap ${size} ${act ? 'interactive' : ''} ${selected ? 'selected' : ''} ${disabled ? 'disabled' : ''}" data-ct="${th.id}" data-hover="${th.hover}" data-reveal="${th.reveal}" data-key="card-hidden-${th.id}"><div class="flip-inner" ${act ? `data-act="${act}" role="button" tabindex="0"` : ''}><div class="face back">${cardBack(th.back.pattern)}</div><div class="face front"></div></div></div>`;
}

/** Grid of selectable players. */
export function targetGrid(list, { selected = null, act, data = '', disabled = [], meId = null } = {}) {
  return `<div class="people">${list.map((p) => `<button class="person ${p.id === selected ? 'sel' : ''} ${p.id === meId ? 'me' : ''}" data-act="${act}" data-target="${p.id}" ${data} ${disabled.includes(p.id) ? 'disabled' : ''}>
    ${av(p.avatar)}<span class="nm">${esc(p.name)}</span>${p.id === meId ? `<span class="tag">${esc(t('vote.self'))}</span>` : ''}</button>`).join('')}</div>`;
}

export function seg(key, options, value) {
  return `<div class="seg" role="group">${options.map(([v, label]) => `<button type="button" class="${String(value) === String(v) ? 'on' : ''}" data-act="set" data-key="${key}" data-val="${v}">${esc(label)}</button>`).join('')}</div>`;
}

export function rolePills(roles) {
  return `<div class="role-pills">${ROLE_IDS.filter((r) => roles[r] > 0).map((r) => `<span class="pill ${ROLES[r].team}">${esc(t(`role.${r}`))} × ${roles[r]}</span>`).join('')}</div>`;
}
export const timerEl = (endsAt, durMs, cls = '') => `<span class="timer ${cls}" data-end="${endsAt || ''}" data-dur="${durMs || ''}">--</span>`;
