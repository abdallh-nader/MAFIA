import { t, esc, lang } from './i18n.js';
import { S, me, priv, playerById, nameOf, participants, alive } from './state.js';
import { roleCard, targetGrid, av, rtag, seg } from './components.js';
import { settingsForm, lookPicker } from './config.js';
import { rulesBody, chatBox } from './screens.js';
import { fmtEvent, fmtHist } from './format.js';
import { statsBody } from './stats.js';
import { prefs } from './prefs.js';
import * as narr from './narrator.js';

const shell = (title, body, { closable = true, wide = false } = {}) => `<div class="overlay" data-act="${closable ? 'overlay-bg' : 'noop'}"><div class="modal panel" role="dialog" aria-modal="true" style="${wide ? 'width:min(100%,760px)' : ''}">
  <div class="head"><h2>${esc(title)}</h2>${closable ? `<button class="icon-btn" data-act="modal-close" aria-label="${esc(t('common.close'))}">✕</button>` : ''}</div>${body}</div></div>`;

export function overlayHTML() {
  const v = S.view; const pv = priv();
  // 1) Elimination announcements are visible to everyone and take priority.
  if (S.elim) return elimOverlay(S.elim);
  // 2) Good Boy's last wish: the only action an eliminated player may take.
  if (v && pv?.pickPending) {
    const targets = alive();
    return shell(t('ability.goodboy.title'), `<p>${esc(t('ability.goodboy.pick'))}</p>${targetGrid(targets, { selected: S.ui.gbSel, act: 'gb-sel' })}
      <div class="sp"></div><button class="btn danger block" data-act="gb-confirm" ${S.ui.gbSel ? '' : 'disabled'}>${S.ui.gbSel ? esc(t('ability.goodboy.confirm', { name: nameOf(S.ui.gbSel) })) : esc(t('common.confirm'))}</button>
      <div class="center small muted" style="margin-top:.5rem"><span class="timer" data-end="${pv.pickEndsAt || ''}" data-dur="20000">--</span></div>`, { closable: false });
  }
  if (!S.ui.modal) return '';
  return modal(S.ui.modal);
}

function modal(m) {
  const v = S.view; const pv = priv();
  switch (m.type) {
    case 'rules': return shell(t('how.title'), `<div class="stack">${rulesBody()}</div>`, { wide: true });
    case 'settings': return shell(t('settings.title'), settingsBody());
    case 'card': return pv ? shell(t('dash.yourRole'), `<div class="center">${roleCard(pv.role, { size: 'md', isStatic: true, card: pv.card, showValues: true })}<div class="sp"></div><span class="chip ${pv.team === 'mafia' ? 'red' : 'green'}">${esc(t(`team.${pv.team}`))}</span><p style="margin-top:.6rem">${esc(pv.card?.desc || t(`role.${pv.role}.long`))}</p>
      ${pv.mafia ? `<hr class="divider"><div class="label">${esc(t('reveal.teammates'))}</div><div class="stack" style="margin-top:.4rem">${pv.mafia.members.map((x) => `<div class="row" style="justify-content:center"><strong>${esc(x.name)}</strong>${rtag(x.role)}</div>`).join('')}</div>` : ''}</div>`) : '';
    case 'accuse': return shell(t('disc.accuseTitle'), targetGrid(alive().filter((p) => p.id !== v.me.id), { act: 'accuse-pick' }));
    case 'oath': return shell(t('oath.ask.title'), `<p class="small muted">${esc(t('oath.ask.body'))}</p>${targetGrid(S.view.players.filter((p) => p.alive && !p.organizer && !p.spectator && p.id !== S.view.me.id), { act: 'oath-ask' })}<div class="sp"></div><button class="btn ghost block" data-act="modal-close">${esc(t('common.cancel'))}</button>`);
    case 'mayor': return shell(t('ability.mayor.reveal'), `<p>${esc(t('ability.mayor.confirm', { n: v.settings.mayorMultiplier }))}</p><div class="action-row"><button class="btn primary grow" data-act="mayor-confirm">${esc(t('common.confirm'))}</button><button class="btn ghost" data-act="modal-close">${esc(t('common.cancel'))}</button></div>`);
    case 'sniper':
      if (!m.target) return shell(t('ability.sniper.title'), `<p>${esc(t('ability.sniper.pick'))}</p>${targetGrid(alive().filter((p) => p.id !== v.me.id), { act: 'sniper-pick' })}`);
      return shell(t('ability.sniper.confirmTitle', { name: nameOf(m.target) }), `<div class="err-box">${esc(t('ability.sniper.confirmBody', { name: nameOf(m.target) }))}</div><div class="sp"></div>
        <div class="action-row"><button class="btn danger grow huge" data-act="sniper-fire">🎯 ${esc(t('ability.sniper.fire2'))}</button><button class="btn ghost" data-act="modal-close">${esc(t('common.cancel'))}</button></div>`);
    case 'roles-edit': return shell(t('lobby.editRoles'), settingsForm(v.settings, { hostMode: v.hostMode, players: v.seatsUsed, summary: v.validation?.summary || null, lobby: true }), { wide: true });
    case 'look': return shell(t('look.title'), lookPicker(v.settings, { editable: !!v.me.isHost && v.status === 'lobby' }), { wide: true });
    case 'match': { const mt = S.matches?.[m.idx]; return shell(t('stats.review'), mt ? statsBody(mt.stats) : '', { wide: true }); }
    case 'confirm': return shell(m.title || t('common.confirm'), `<p>${esc(m.text)}</p><div class="action-row"><button class="btn danger grow" data-act="${m.act}">${esc(t('common.confirm'))}</button><button class="btn ghost" data-act="modal-close">${esc(t('common.cancel'))}</button></div>`);
    case 'history': return shell(t('hist.title'), historyBody(), { wide: true });
    default: return '';
  }
}

function settingsBody() {
  const sw = (k, label) => `<label class="switch"><span>${esc(label)}</span><input type="checkbox" data-pref="${k}" ${prefs[k] ? 'checked' : ''}></label>`;
  const vol = (k, label) => `<div class="field"><label>${esc(label)} <b>${Math.round(prefs[k] * 100)}%</b></label><input class="range" type="range" min="0" max="1" step="0.05" value="${prefs[k]}" data-pref-num="${k}" ${prefs[k === 'musicVol' ? 'musicOn' : 'sfxOn'] ? '' : 'disabled'}></div>`;
  const pseg = (k, opts) => `<div class="seg" role="group">${opts.map(([val, label]) => `<button type="button" class="${prefs[k] === val ? 'on' : ''}" data-act="pref" data-key="${k}" data-val="${val}">${esc(label)}</button>`).join('')}</div>`;
  return `<div class="stack settings-modal">
    <div class="panel inset"><div class="label">${esc(t('settings.audio'))}</div>
      ${sw('musicOn', t('settings.music'))}${vol('musicVol', t('settings.musicVol'))}
      ${sw('sfxOn', t('settings.sfx'))}${vol('sfxVol', t('settings.sfxVol'))}
      ${narr.supported ? sw('narratorOn', t('settings.narrator')) : `<div class="small muted">${esc(t('settings.narrator.none'))}</div>`}</div>
    <div class="panel inset"><div class="label">${esc(t('settings.display'))}</div>
      <div class="field"><label>${esc(t('settings.speed'))}</label>${pseg('speed', [['slow', t('settings.speed.slow')], ['normal', t('settings.speed.normal')], ['fast', t('settings.speed.fast')]])}</div>
      <div class="field"><label>${esc(t('settings.font'))}</label>${pseg('fontSize', [['sm', t('settings.font.sm')], ['md', t('settings.font.md')], ['lg', t('settings.font.lg')]])}</div>
      ${sw('reduceMotion', t('settings.motion'))}
      <div class="row"><span class="label">${esc(t('common.language'))}</span><button class="btn small" data-act="lang">${lang === 'ar' ? 'English' : 'العربية'}</button></div></div>
    <div class="small muted">${esc(t('settings.personal'))}</div>
    <div class="action-row"><button class="btn ghost small" data-act="prefs-reset">${esc(t('settings.reset'))}</button></div></div>`;
}

function historyBody() {
  const v = S.view;
  const lines = [];
  for (const e of v.log) {
    if (e.k.startsWith('ev.hist.')) { for (const [i, l] of fmtHist(e).entries()) lines.push(`<div class="h p">${i === 0 ? `<span class="rd">${esc(t('common.round', { n: e.round }))} · </span>` : ''}${esc(l)}</div>`); }
    else if (!['ev.joined', 'ev.left', 'ev.roomCreated'].includes(e.k)) { const f = fmtEvent(e); lines.push(`<div class="h ${f.cls.includes('private') ? 'p' : ''}"><span class="rd">${esc(t('common.round', { n: e.round }))} · </span>${esc(f.text)}</div>`); }
  }
  const mc = v.mafiaChat?.length ? `<h3 class="gold" style="margin-top:1rem">${esc(t('hist.mafiaChat'))}</h3>${chatBox(v.mafiaChat).replace('data-scroll-bottom', '')}` : '';
  return `<div class="hist-list">${lines.join('') || esc(t('hist.empty'))}</div>${mc}`;
}

function elimOverlay(ev) {
  const p = ev.p;
  const player = playerById(p.id);
  const team = p.team;
  return `<div class="overlay" data-act="elim-dismiss" data-key="elim-${ev.seq}"><div class="elim-flash"></div>
    <div class="elim-stage">
      <div class="word">${esc(t('elim.title'))}</div>
      <div class="who row" style="justify-content:center">${av(player?.avatar, 'lg')}<span>${esc(p.name)}</span></div>
      <div class="why">${esc(t(`elim.reason.${p.reason}`))}</div>
      <div class="small gold">${esc(t('elim.reveal'))}</div>
      ${roleCard(p.role, { size: 'md', flipped: !!S.ui.elimFlipped })}
      <div class="chip ${team === 'mafia' ? 'red' : 'green'}">${esc(t('elim.team', { team: t(`team.${team}`) }))}</div>
      ${p.role === 'good_boy' ? `<div class="small gold">${esc(t('elim.ability.goodboy'))}</div>` : ''}
      <button class="btn" data-act="elim-dismiss">${esc(t('elim.dismiss'))}</button>
    </div></div>`;
}
