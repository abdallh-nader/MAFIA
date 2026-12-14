// Screen renderers. Pure functions of (S, translations) -> HTML strings; main.js patches them into the DOM.
import { t, esc, lang, fmtDuration } from './i18n.js';
import { logo, avatar, AVATAR_COUNT } from './art.js';
import { S, me, priv, playerById, nameOf, participants, alive, watchers, nowMs } from './state.js';
import { roleCard, hiddenCard, targetGrid, rolePills, rtag, av, teamOfRole, timerEl } from './components.js';
import { settingsForm, summaryHTML } from './config.js';
import { ROLE_IDS, ROLES, THEMES, ENVS } from './catalog.js';
import { statsBody } from './stats.js';
import { prefs } from './prefs.js';
import { fmtEvent } from './format.js';
import { inviteUrl } from './util.js';

const sepL = () => (lang === 'ar' ? '، ' : ', ');

// ------------------------------------------------------------ chrome
export function topbar() {
  const code = S.view?.code || (S.route.name === 'room' ? S.route.code : null);
  const sound = prefs.musicOn || prefs.sfxOn;
  return `<header class="topbar">
    <button class="brand" data-act="nav" data-to="/" aria-label="MAFIA">${logo('icon', { size: 32, id: 'tb' })}<span>${esc(t('app.name'))}</span></button>
    ${code ? `<span class="chip gold" dir="ltr">${esc(code)}</span>` : ''}
    <span class="spacer"></span>
    <button class="icon-btn" data-act="modal" data-modal="rules" aria-label="${esc(t('common.rules'))}">?</button>
    <button class="icon-btn" data-act="modal" data-modal="settings" aria-label="${esc(t('common.settings'))}">${sound ? '🔊' : '🔈'}</button>
    <button class="icon-btn lang-btn" data-act="lang" aria-label="${esc(t('common.language'))}">${lang === 'ar' ? 'EN' : 'عربي'}</button>
  </header>`;
}

function howPanels() {
  return `<div class="panel"><h3>${esc(t('how.goal.title'))}</h3><p>${esc(t('how.goal.body'))}</p></div>
    <div class="panel"><h3>${esc(t('how.flow.title'))}</h3><ul><li>${esc(t('how.flow.night'))}</li><li>${esc(t('how.flow.day'))}</li><li>${esc(t('how.flow.vote'))}</li></ul></div>
    <div class="panel"><h3>${esc(t('how.reveal.title'))}</h3><p>${esc(t('how.reveal.body'))}</p></div>
    <div class="panel"><h3>${esc(t('how.oath.title'))}</h3><p>${esc(t('how.oath.body'))}</p></div>
    <div class="panel"><h3>${esc(t('how.host.title'))}</h3><p>${esc(t('how.host.body'))}</p></div>
    <div class="panel"><h3>${esc(t('create.roles'))}</h3><div class="stack">${ROLE_IDS.map((r) => `<div><strong class="${teamOfRole(r) === 'mafia' ? 'red' : 'green'}">${esc(t(`role.${r}`))}</strong><div class="small muted">${esc(t(`role.${r}.short`))}</div></div>`).join('')}</div></div>`;
}
export const rulesBody = howPanels;

// ------------------------------------------------------------ landing
export function landing() {
  const s = S.session;
  return `<div class="screen">
    <section class="hero">
      <div class="hero-logo">${logo('full', { size: 260, id: 'hl' })}</div>
      <h1 class="sr-only">${esc(t('app.name'))}</h1>
      <div class="edition">${esc(t('app.edition'))}</div>
      <div class="tagline">${esc(t('app.tagline'))}</div>
      <p class="sub">${esc(t('landing.sub'))}</p>
      <div class="cta">
        ${s ? `<button class="btn good huge" data-act="resume">${esc(t('landing.resume', { code: s.code }))}</button>` : ''}
        <button class="btn primary huge" data-act="nav" data-to="/create">${esc(t('landing.create'))}</button>
        <button class="btn huge" data-act="nav" data-to="/join">${esc(t('landing.join'))}</button>
        <button class="btn ghost" data-act="scrollhow">${esc(t('landing.how'))}</button>
      </div>
      <div class="features"><span class="chip">🂠 ${esc(t('landing.feature1'))}</span><span class="chip">⚡ ${esc(t('landing.feature2'))}</span><span class="chip">ع / EN ${esc(t('landing.feature3'))}</span></div>
    </section>
    <section id="how"><h2 class="center gold">${esc(t('how.title'))}</h2><div class="how">${howPanels()}</div></section>
  </div>`;
}

// ------------------------------------------------------------ create
export function create() {
  const d = S.draft;
  const players = d.settings.maxPlayers;
  const sum = d.check || null;
  const errors = sum?.errors || [];
  const nameOk = d.name.trim().length >= 2;
  return `<div class="screen">
    <div class="page-title"><button class="icon-btn" data-act="nav" data-to="/" aria-label="${esc(t('common.back'))}">${lang === 'ar' ? '→' : '←'}</button><h1>${esc(t('create.title'))}</h1></div>
    <div class="two-col wide-left">
      <div class="stack">
        <div class="panel stack">
          <div class="field"><label for="c-name">${esc(t('create.yourName'))}</label><input id="c-name" class="input" maxlength="16" autocomplete="nickname" data-bind="draft.name" value="${esc(d.name)}" placeholder="${esc(t('create.namePlaceholder'))}"></div>
          <div class="field"><label>${esc(t('create.avatar'))}</label>${avatarPicker(d.avatar, 'draft')}</div>
        </div>
        <div class="panel">${settingsForm(d.settings, { hostMode: d.hostMode, players, summary: sum })}</div>
      </div>
      <div class="stack" style="align-content:start">
        <div class="panel"><h3>${esc(t('create.review'))}</h3>
          <div class="cfg-grid">
            <div><span class="k">${esc(t('create.mode'))}</span><br><strong>${esc(t(d.hostMode === 'plays' ? 'create.mode.plays' : 'create.mode.organizer'))}</strong></div>
            <div><span class="k">${esc(t('create.max'))}</span><br><strong>${players}</strong></div>
            <div>${rolePills(d.settings.roles)}</div>
            <div><span class="k">${esc(t('look.theme'))}</span> <strong>${esc(themeName(d.settings.cardTheme))}</strong> · <span class="k">${esc(t('look.env'))}</span> <strong>${esc(envName(d.settings.environment))}</strong></div>
          </div>
          <hr class="divider">
          ${errors.length ? `<div class="err-box"><ul>${errors.map((e) => `<li>${esc(errLine(e))}</li>`).join('')}</ul></div><div class="sp"></div>` : ''}
          <button class="btn primary block huge" data-act="create-submit" ${nameOk && !S.ui.busy && !errors.length ? '' : 'disabled'}>${esc(t('create.submit'))}</button>
        </div>
      </div>
    </div></div>`;
}
const themeName = (id) => { const th = THEMES.byId[id] || THEMES.byId[THEMES.default]; return th?.name?.[lang] || th?.name?.en || ''; };
const envName = (id) => { const e = ENVS.byId[id] || ENVS.byId[ENVS.default]; return e?.name?.[lang] || e?.name?.en || ''; };
function avatarPicker(selected, scope) {
  return `<div class="avatar-grid">${Array.from({ length: AVATAR_COUNT }, (_, i) => `<button type="button" class="avatar-pick ${i === selected ? 'on' : ''}" data-act="pick-avatar" data-scope="${scope}" data-i="${i}" aria-label="avatar ${i + 1}">${avatar(i)}</button>`).join('')}</div>`;
}

// ------------------------------------------------------------ join
export function join() {
  const j = S.join;
  const info = j.info;
  return `<div class="screen" style="max-width:560px">
    <div class="page-title"><button class="icon-btn" data-act="nav" data-to="/" aria-label="${esc(t('common.back'))}">${lang === 'ar' ? '→' : '←'}</button><h1>${esc(t('join.title'))}</h1></div>
    <div class="panel stack">
      <div class="field"><label for="j-code">${esc(t('join.code'))}</label>
        <input id="j-code" class="input code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" dir="ltr" data-bind="join.code" value="${esc(j.code)}" placeholder="${esc(t('join.codePlaceholder'))}"></div>
      ${j.error ? `<div class="err-box">${esc(j.error)}</div>` : ''}
      ${!info ? `<button class="btn block" data-act="join-check" ${j.code.length < 4 || j.checking ? 'disabled' : ''}>${esc(t('join.check'))}</button>` : `
        <div class="panel" style="background:rgba(9,10,15,.5)">
          <div class="row"><span class="chip gold" dir="ltr">${esc(info.code)}</span><span class="chip">${esc(t('join.seats', { seats: info.seats, max: info.max }))}</span></div>
          <div class="seat-meter" style="margin:.6rem 0"><i style="width:${Math.min(100, (info.seats / info.max) * 100)}%"></i></div>
          <div class="small muted">${esc(t(info.hostMode === 'plays' ? 'join.hostMode.plays' : 'join.hostMode.organizer'))}</div>
        </div>
        ${info.joinable ? `
          ${info.spectatable ? `<div class="banner-warn">👁 ${esc(t('join.spectatorNote'))}</div>` : ''}
          <div class="field"><label for="j-name">${esc(t('join.yourName'))}</label><input id="j-name" class="input" maxlength="16" autocomplete="nickname" data-bind="join.name" value="${esc(j.name)}" placeholder="${esc(t('create.namePlaceholder'))}"></div>
          <div class="field"><label>${esc(t('create.avatar'))}</label>${avatarPicker(j.avatar, 'join')}</div>
          <button class="btn primary block huge" data-act="join-submit" ${j.name.trim().length < 2 || S.ui.busy ? 'disabled' : ''}>${esc(t(info.spectatable ? 'join.submitSpectator' : 'join.submit'))}</button>`
          : `<div class="err-box">${esc(t(info.reason))}</div>`}`}
    </div></div>`;
}

// ------------------------------------------------------------ lobby
export function lobby() {
  const v = S.view; const m = v.me; const s = v.settings;
  const host = m.isHost;
  const link = inviteUrl(v.code);
  const parts = participants();
  const free = Math.max(0, s.maxPlayers - v.seatsUsed);
  const organizer = v.players.find((p) => p.organizer);
  const errs = v.validation?.errors || [];
  const warns = v.validation?.warnings || [];
  const connected = v.players.filter((p) => p.connected).length;
  return `<div class="screen">
    <div class="two-col wide-left">
      <div class="stack">
        <div class="panel code-box">
          <div class="label">${esc(t('lobby.code'))}</div>
          <div class="code-big" dir="ltr">${esc(v.code)}</div>
          <div class="row" style="justify-content:center;margin-top:.6rem">
            <button class="btn" data-act="copy-code">${esc(t('lobby.copyCode'))}</button>
            <button class="btn primary" data-act="share">${esc(t('lobby.share'))}</button>
          </div>
          <div class="sp"></div>
          <div class="row" style="justify-content:center;gap:1.2rem;align-items:flex-start">
            <div class="center"><img class="qr" alt="QR" src="/api/qr?text=${encodeURIComponent(link)}" width="168" height="168" data-static><div class="small muted" style="margin-top:.3rem">${esc(t('lobby.qr'))}</div></div>
            <div class="stack" style="max-width:320px;flex:1;min-width:200px"><div class="invite-link">${esc(link)}</div><button class="btn small ghost" data-act="copy-link">${esc(t('lobby.copyLink'))}</button></div>
          </div>
        </div>
        <div class="panel">
          <div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(t('lobby.players'))}</h3><span class="chip">${esc(t('lobby.connected', { n: connected }))}</span></div>
          <div class="small muted" style="margin:.3rem 0">${esc(t('lobby.joined', { joined: v.seatsUsed, max: s.maxPlayers, free }))}</div>
          <div class="seat-meter" style="margin-bottom:.7rem"><i style="width:${Math.min(100, (v.seatsUsed / s.maxPlayers) * 100)}%"></i></div>
          <div class="chip ${v.hostMode === 'plays' ? 'green' : 'gold'}" style="margin-bottom:.6rem">${esc(t(v.hostMode === 'plays' ? 'lobby.hostPlaying' : 'lobby.hostOrganizer'))}</div>
          ${organizer ? `<div class="player-list" style="margin-bottom:.5rem">${playerRow(organizer, host, true)}</div>` : ''}
          <div class="player-list">${parts.map((p) => playerRow(p, host, false)).join('')}</div>
          ${v.locked ? `<div class="banner-warn" style="margin-top:.6rem">${esc(t('lobby.locked'))}</div>` : ''}
        </div>
        <div class="panel"><h3>${esc(t('lobby.chat'))}</h3>${chatBox(v.chat)}${chatForm('lobby')}</div>
      </div>
      <div class="stack" style="align-content:start">
        <div class="panel">
          <h3>${esc(t('lobby.config'))}</h3>
          <div class="cfg-grid">
            <div><span class="k">${esc(t('lobby.cfg.roles'))}</span>${rolePills(s.roles)}</div>
            <div><span class="k">${esc(t('look.theme'))}</span> <strong>${esc(themeName(s.cardTheme))}</strong> · <span class="k">${esc(t('look.env'))}</span> <strong>${esc(envName(s.environment))}</strong> <button class="btn small ghost" data-act="modal" data-modal="look">${esc(t('look.preview'))}</button></div>
            <div><span class="k">${esc(t('lobby.cfg.timers'))}</span><br>${esc(t('create.timer.night'))} ${s.nightSec}${esc(t('common.seconds'))} · ${esc(t('create.timer.speak'))} ${s.speakSec}${esc(t('common.seconds'))} · ${esc(t('create.timer.vote'))} ${s.voteSec}${esc(t('common.seconds'))} · ${esc(t('create.timer.tiebreak'))} ${s.tiebreakSec}${esc(t('common.seconds'))}</div>
            <div><span class="k">${esc(t('lobby.cfg.rules'))}</span><br>${[
              s.discussion && t('create.opt.discussion'), s.oath && t('create.opt.oath'), s.doctorSelf !== 'none' && t('create.opt.doctorSelfMode') + ': ' + t('create.opt.doctorSelf.' + s.doctorSelf),
              `${t('create.opt.mayor')}: ${s.mayorMultiplier}`, `${t('create.opt.tie')}: ${t(s.tieBreak === 'none' ? 'create.opt.tie.none' : 'create.opt.tie.random')}`,
            ].filter(Boolean).map(esc).join(' · ')}</div>
          </div>
          ${host ? `<hr class="divider">
            ${errs.length ? `<div class="err-box"><ul>${errs.map((e) => `<li>${esc(errLine(e))}</li>`).join('')}</ul></div><div class="sp"></div>` : ''}
            ${warns.length ? `<div class="warn-box">${warns.map((e) => esc(errLine(e))).join('<br>')}</div><div class="sp"></div>` : ''}
            ${v.seatsUsed < 7 ? `<div class="small muted">${esc(t('lobby.needMore', { min: 7 }))}</div><div class="sp"></div>` : ''}
            <button class="btn primary block huge" data-act="start" ${errs.length ? 'disabled' : ''}>${esc(t('lobby.start'))}</button>
            <div class="sp"></div>
            <div class="row"><button class="btn small ghost" data-act="lock-toggle">${esc(t(v.locked ? 'lobby.unlock' : 'lobby.lock'))}</button>
              <button class="btn small ghost" data-act="modal" data-modal="roles-edit">${esc(t('lobby.editRoles'))}</button>
              <button class="btn small danger" data-act="confirm" data-what="close">${esc(t('lobby.closeRoom'))}</button></div>`
            : `<hr class="divider"><div class="center muted hint-pulse">${esc(t('lobby.waiting'))}</div><div class="sp"></div><button class="btn small ghost block" data-act="leave-lobby">${esc(t('lobby.leave'))}</button>`}
        </div>
        ${S.matches?.length ? `<div class="panel"><h3>${esc(t('lobby.pastGames'))}</h3>${S.matches.map((mt, i) => `<button class="match-row" data-act="match-open" data-i="${i}"><span>${esc(t(`team.${mt.winner}`))} · ${esc(t('common.round', { n: mt.stats?.rounds ?? '?' }))}</span><span class="muted small">${esc(t('stats.review'))} ›</span></button>`).join('')}</div>` : ''}
      </div>
    </div></div>`;
}
const errLine = (e) => { const p = { ...(e.params || {}) }; if (p.role) p.role = t(`role.${p.role}`); return t(e.code, p); };
function playerRow(p, host, isOrg) {
  const mine = p.id === S.view.me.id;
  return `<div class="player-row ${mine ? 'me' : ''}" data-key="pl-${p.id}">${av(p.avatar, 'sm') || ''}<span class="nm grow">${esc(p.name)}${mine ? ` <span class="muted small">(${esc(t('common.you'))})</span>` : ''}</span>
    ${p.isHost ? `<span class="chip gold">👑 ${esc(t('common.host'))}</span>` : ''}${isOrg ? `<span class="chip">${esc(t('lobby.organizerLabel'))}</span>` : ''}
    <span class="dot ${p.connected ? '' : 'off'}" title="${esc(t(p.connected ? 'common.online' : 'common.offline'))}"></span>
    ${host && !mine && !p.isHost ? `<button class="btn small ghost" data-act="kick" data-target="${p.id}">✕</button>` : ''}</div>`;
}
export function chatBox(list) {
  return `<div class="chat-box" data-scroll-bottom>${(list || []).map((m) => `<div class="msg" data-key="m-${m.id}"><b>${esc(m.name)}:</b> ${esc(m.text)}</div>`).join('') || '&nbsp;'}</div>`;
}
export function chatForm(channel, disabled = false, ph) {
  return `<form class="chat-form" data-form="chat" data-channel="${channel}"><input class="input" name="text" maxlength="240" autocomplete="off" placeholder="${esc(ph || t('lobby.chatPlaceholder'))}" ${disabled ? 'disabled' : ''}><button class="btn small" ${disabled ? 'disabled' : ''}>${esc(t('common.send'))}</button></form>`;
}

// ------------------------------------------------------------ role reveal
export function reveal() {
  const v = S.view; const pv = priv(); const g = v.game;
  if (!pv && v.settings.playMode === 'cards' && v.me.isHost) {
    return `<div class="screen"><div class="stack">${livePanel()}<button class="btn primary huge block" data-act="mod-start">${esc(t('mod.start'))}</button></div></div>`;
  }
  if (!pv) {
    return `${v.watching ? spectatorBanner() : ''}<div class="screen"><div class="panel big-notice"><div class="em">${esc(t('reveal.title'))}</div><p class="muted">${esc(t(v.me.spectator ? 'spec.reveal' : 'reveal.organizer'))}</p>${timerEl(g.phaseEndsAt, 25000)}</div></div>`;
  }
  const flipped = S.ui.flipped || pv.confirmed;
  const total = participants().length;
  return `<div class="screen"><div class="reveal-stage">
    <h2 class="gold">${esc(t('reveal.title'))}</h2>
    ${roleCard(pv.role, { flipped, act: 'flipcard', card: pv.card, showValues: true })}
    ${!flipped ? `<div class="hint-pulse">${esc(t('reveal.tap'))}</div><div class="small muted">${esc(t('reveal.hint'))}</div>` : `
      <div class="reveal-info">
        <span class="chip ${pv.team === 'mafia' ? 'red' : 'green'} team-tag">${esc(t(`team.${pv.team}`))}</span>
        <p>${esc(t(`role.${pv.role}.long`))}</p>
        ${pv.mafia ? `<div class="panel"><h3>${esc(t('reveal.teammates'))}</h3><div class="stack">${pv.mafia.members.map((mm) => `<div class="row" style="justify-content:center">${av(playerById(mm.id)?.avatar, 'sm')}<strong>${esc(mm.name)}</strong>${rtag(mm.role)}</div>`).join('')}</div></div>` : ''}
        ${pv.confirmed ? `<div class="muted hint-pulse">${esc(t('reveal.waiting', { done: g.confirmed, total }))}</div>` : `<button class="btn primary huge" data-act="confirm-role">${esc(t('reveal.confirm'))}</button>`}
        <div class="small muted" style="margin-top:.6rem">${timerEl(g.phaseEndsAt, 25000)}</div>
      </div>`}
  </div></div>`;
}

// ------------------------------------------------------------ in-game
const PHASE_DUR = (g, s) => ({ night: s.nightSec, voting: g.vote?.kind === 'tiebreak' ? s.tiebreakSec : s.voteSec, announce: 8, vote_result: 8, discussion: null, reveal: 25 });

export function game() {
  const v = S.view; const g = v.game; const m = v.me; const pv = priv();
  const s = v.settings;
  const phaseName = g.vote?.kind === 'tiebreak' && g.phase === 'voting' ? t('phase.tiebreak') : t(`phase.${g.phase}`);
  const dur = (PHASE_DUR(g, s)[g.phase] || 0) * 1000;
  const timer = g.frozen ? `<span class="timer">⏸</span>` : g.phaseEndsAt ? timerEl(g.phaseEndsAt, dur) : '';
  let main;
  if (v.spectatorBlocked) main = `<div class="panel big-notice"><div class="em">${esc(t('dash.spectatingBlocked'))}</div></div>`;
  else main = phasePanel();
  const guide = !v.spectatorBlocked && g.phase !== 'ended' ? guideBar() : '';
  return `<div class="screen">
    <div class="gamebar" data-key="gamebar"><div><div class="ph">${esc(phaseName)}</div><div class="small muted">${g.phase === 'live' ? '' : `${esc(t('common.round', { n: g.round }))} · `}${esc(t('dash.alive', { n: alive().length }))}</div></div>${timer}<div class="bar"><i data-bar></i></div></div>
    ${v.watching && !v.spectatorBlocked ? spectatorBanner() : ''}
    ${g.pending ? pendingBanner() : ''}
    ${guide}
    <div class="game-grid">
      <div class="stack">${main}</div>
      <div class="stack" style="align-content:start">${sidePanel()}</div>
    </div></div>`;
}

/** A one-line "what is happening / what do I do now" hint, written for the viewer's own situation. */
function guideBar() {
  const v = S.view; const g = v.game; const m = v.me; const pv = priv();
  let key = `guide.${g.phase}`;
  if (g.phase === 'live') key = m.isHost ? 'guide.live.host' : 'guide.live';
  else if (m.organizer || m.spectator || !m.alive) key = 'guide.watch';
  else if (g.phase === 'night') key = (pv?.night?.kinds || []).length ? 'guide.night.act' : 'guide.night';
  else if (g.phase === 'discussion') key = g.speak?.current === m.id ? 'guide.discussion.me' : 'guide.discussion';
  else if (g.phase === 'voting') key = pv?.vote ? 'guide.voting.done' : 'guide.voting';
  return `<div class="guide" data-key="guide" role="status">💡 ${esc(t(key))}</div>`;
}

function spectatorBanner() {
  const v = S.view; const w = watchers();
  return `<div class="spectator-bar" data-key="spec-bar"><span class="eye">👁</span><div class="grow"><strong>${esc(t('spec.title'))}</strong>
    <div class="small muted">${esc(t(v.watching.kind === 'late' ? 'spec.late' : 'spec.eliminated'))} ${esc(t('spec.rules'))}</div></div>
    <span class="chip">${esc(t('spec.watching', { n: v.watchers + (v.players.filter((p) => !p.organizer && !p.spectator && !p.alive).length) }))}</span>
    <button class="btn small ghost" data-act="leave-spectate">${esc(t('spec.leave'))}</button></div>`;
}
function pendingBanner() {
  const g = S.view.game;
  if (g.pending?.kind === 'goodboy' && g.pending.playerId !== S.view.me.id) {
    return `<div class="banner-warn" style="margin-bottom:1rem">${esc(t('ability.goodboy.waiting', { name: nameOf(g.pending.playerId) }))} ${timerEl(g.pending.endsAt, 20000)}</div>`;
  }
  return '';
}

function sidePanel() {
  const v = S.view; const pv = priv(); const m = v.me; const g = v.game;
  const myCard = pv ? `<div class="panel"><div class="mini-role">${roleCard(pv.role, { size: 'xs', isStatic: true, card: pv.card, showValues: true })}<div class="stack" style="gap:.3rem"><div class="label">${esc(t('dash.yourRole'))}</div>
      <strong>${esc(t(`role.${pv.role}`))}</strong><span class="chip ${pv.team === 'mafia' ? 'red' : 'green'}">${esc(t(`team.${pv.team}`))}</span>
      <span class="chip ${pv.alive ? 'green' : 'red'}">${esc(t(pv.alive ? 'common.alive' : 'common.eliminated'))}</span>
      <button class="btn small ghost" data-act="modal" data-modal="card">${esc(t('dash.showCard'))}</button></div></div></div>`
    : `<div class="panel"><div class="small muted">${esc(t(m.spectator ? 'spec.noCard' : 'dash.organizerInfo'))}</div></div>`;
  const evs = v.log.filter((e) => !['ev.joined', 'ev.left', 'ev.kicked', 'ev.roomCreated'].includes(e.k)).slice(-40).reverse();
  const org = v.players.find((p) => p.organizer);
  return `${myCard}
    <div class="panel"><h3>${esc(t('dash.town'))}</h3><div class="people">${participants().map((p) => person(p, g)).join('')}</div>
      ${org ? `<div class="small muted" style="margin-top:.6rem">${esc(t('lobby.organizerLabel'))}: ${esc(org.name)}</div>` : ''}
      ${watchers().length ? `<div class="small muted" style="margin-top:.6rem">👁 ${esc(t('spec.lateList'))}: ${esc(watchers().map((p) => p.name).join(sepL()))}</div>` : ''}</div>
    <div class="panel"><h3>${esc(t('dash.announcements'))}</h3><div class="log">${evs.map((e) => { const f = fmtEvent(e); return `<div class="log-item ${f.cls}" data-key="e-${e.seq}">${esc(f.text)}</div>`; }).join('') || `<div class="muted small">${esc(t('dash.noAnnouncements'))}</div>`}</div></div>`;
}
function person(p, g) {
  const cur = g.speak?.current === p.id;
  return `<div class="person ${p.alive ? '' : `dead shown ${p.team || ''}`} ${p.id === S.view.me.id ? 'me' : ''} ${cur ? 'speaking' : ''}" data-key="pp-${p.id}">
    ${p.alive ? '' : '<span class="xmark">✕</span>'}${av(p.avatar)}<span class="nm">${esc(p.name)}</span>
    <span class="tag">${p.isHost ? '👑' : ''}${p.connected ? '' : '<span class="dot off"></span>'}${p.role ? rtag(p.role) : ''}${p.silenced ? `<span class="rtag silenced">${esc(t('dash.silencedBadge'))}</span>` : ''}</span></div>`;
}

function phasePanel() {
  const v = S.view; const g = v.game; const m = v.me; const pv = priv();
  if (g.pending?.kind === 'goodboy' && pv?.pickPending) return `<div class="panel host-card big-notice"><div class="em">${esc(t('ability.goodboy.title'))}</div><p>${esc(t('ability.goodboy.pick'))}</p></div>`;
  switch (g.phase) {
    case 'live': return livePanel();
    case 'night': return nightPanel();
    case 'announce': return announcePanel();
    case 'discussion': return discussionPanel();
    case 'voting': return votingPanel();
    case 'vote_result': return resultPanel();
    default: return '';
  }
}

// ---- night: one simple card per role. Pick a player, press Confirm (the choice is then locked).
const NIGHT_UI = {
  kill: { title: 'night.kill.title', desc: 'night.kill.desc', btn: 'night.kill.confirm', icon: '🗡' },
  silence: { title: 'night.silence.title', desc: 'night.silence.desc', btn: 'night.silence.confirm', icon: '🤫' },
  protect: { title: 'night.doctor.title', desc: 'night.doctor.desc', btn: 'night.doctor.confirm', icon: '💉' },
  shoot: { title: 'night.shoot.title', desc: 'night.shoot.desc', btn: 'night.shoot.confirm', icon: '🎯' },
};
function nightPanel() {
  const v = S.view; const m = v.me; const pv = priv();
  const step = v.game.nightStep; const sk = step?.kind;
  const banner = step ? `<div class="panel step-banner" data-key="step-banner"><div class="label">${esc(t('night.stepOf', { n: step.idx + 1, total: step.total }))}</div><div class="em">${esc(t(`narr.${sk}`))}</div>${timerEl(step.endsAt, (sk === 'sleep' ? 5 : v.settings.nightSec) * 1000)}</div>` : '';
  const closed = (icon, msg) => `${banner}<div class="panel night-view eyes-closed" data-key="eyes-closed"><div class="z">${icon}</div><h2>${esc(t('night.title'))}</h2><p class="muted">${esc(msg)}</p></div>`;
  if (m.organizer || m.spectator) return closed('🌙', t(m.spectator ? 'spec.nightHidden' : 'night.sleep'));
  if (!m.alive) return closed('🕯️', t('night.dead'));
  const al = alive(); const n = pv.night || {}; const kinds = n.active || []; const done = n.done || {};
  const sel = S.ui.nightSel || {};
  const sections = [];

  if (pv.mafia && (sk === 'kill' || sk === 'silence' || sk === 'meet')) { // the Mafia only know each other's names (and who leads); nothing else is shown to them
    const mf = pv.mafia;
    sections.push(`<div class="panel mafia-names" data-key="mafia-names" style="border-color:var(--mafia)"><h3 class="red">${esc(t('night.mafia.title'))}</h3>
      <div class="label">${esc(t('night.mafia.members'))}</div>
      <div class="stack" style="margin:.4rem 0">${mf.members.map((x) => `<div class="row">${av(playerById(x.id)?.avatar, 'sm')}<strong>${esc(x.name)}</strong>${rtag(x.role)}${x.id === mf.leaderId ? `<span class="chip gold">👑 ${esc(t('night.mafia.leader'))}</span>` : ''}</div>`).join('')}</div>
      ${mf.isLeader ? '' : `<div class="small muted">${esc(t('night.mafia.follow'))}</div>`}</div>`);
  }
  if (n.collective && sk === 'kill' && kinds.includes('kill')) { // the Boss is gone: the remaining Mafia vote on one name together
    sections.push(`<div class="panel" data-key="mafia-vote" style="border-color:var(--mafia)"><h3 class="red">${esc(t('night.mafia.vote.title'))}</h3><p class="small muted">${esc(t('night.mafia.vote.body'))}</p>
      <div class="stack">${(n.mates || []).map((x) => `<div class="row">${av(playerById(x.id)?.avatar, 'sm')}<strong>${esc(nameOf(x.id))}</strong><span class="chip ${x.target ? 'gold' : ''}">${esc(x.target ? nameOf(x.target) : t('night.mafia.vote.none'))}${x.done ? ' ✔' : ''}</span></div>`).join('')}</div></div>`);
  }
  for (const kind of kinds) {
    if (kind === 'investigate') {
      const ui = ROLES[pv.role].nightUi || 'night.detective';
      const list = al.filter((p) => p.id !== m.id);
      sections.push(nightCard('investigate', { title: t(`${ui}.title`), desc: t(`${ui}.desc`), btn: t('night.guess.confirm'), icon: '🔍' }, list, n.investigate, sel.investigate, done.investigate, false));
      continue;
    }
    const ui = NIGHT_UI[kind]; if (!ui) continue;
    let list = al;
    if (kind === 'kill') { const ids = (pv.mafia?.members || []).map((x) => x.id); list = al.filter((p) => !ids.includes(p.id)); } // the Mafia are never offered as targets
    if (kind === 'protect' && !pv.doctorSelfOk) list = al.filter((p) => p.id !== m.id);
    if (kind === 'shoot') list = al.filter((p) => p.id !== m.id);
    const chosen = kind === 'kill' ? n.kill : kind === 'silence' ? n.silence : kind === 'shoot' ? n.shoot : n.protect;
    sections.push(nightCard(kind, { title: t(ui.title), desc: t(ui.desc) + (kind === 'protect' && !pv.doctorSelfOk ? ` ${t('night.doctor.noSelfNow')}` : ''), btn: t(ui.btn), icon: ui.icon }, list, chosen, sel[kind], done[kind], kind === 'silence' || kind === 'shoot'));
  }
  if (!kinds.length) return closed('🌙', pv.mafia ? t('night.closed') : t('night.citizen'));
  return `${banner}<div class="panel" style="text-align:center"><h2 style="margin:0">🌟 ${esc(t('night.yourTurn'))}</h2><div class="small muted">${esc(t('night.stepHint'))}</div></div>${sections.join('')}`;
}
/** One role's night action: choose -> Confirm. After confirming it shows the locked result. */
function nightCard(kind, ui, list, chosen, picked, isDone, canSkip) {
  const m = S.view.me;
  const pv = priv();
  const history = kind === 'investigate' && pv.investigations.length
    ? `<hr class="divider"><div class="label">${esc(t('night.investigation.history'))}</div><div class="inv-list">${pv.investigations.map((i) => `<div>🔍 ${esc(t(i.team === 'mafia' ? 'night.guess.correct' : 'night.guess.wrong', { round: i.round, name: nameOf(i.target) }))}</div>`).join('')}</div>` : '';
  if (isDone) {
    return `<div class="panel night-step done" data-key="ns-${kind}"><h3>${ui.icon} ${esc(ui.title)}</h3>
      <div class="confirmed">✓ ${esc(chosen ? t('night.confirmed', { name: nameOf(chosen) }) : t('night.skipped'))}</div>${history}</div>`;
  }
  const cur = picked ?? chosen ?? null;
  return `<div class="panel night-step" data-key="ns-${kind}"><h3>${ui.icon} ${esc(ui.title)}</h3><p class="small muted">${esc(ui.desc)}</p>
    ${targetGrid(list, { selected: cur, act: 'night-sel', data: `data-kind="${kind}"`, meId: m.id })}
    <div class="action-row sticky-actions" style="margin-top:.7rem"><button class="btn primary" data-act="night-confirm" data-kind="${kind}" ${cur ? '' : 'disabled'}>${esc(ui.btn)}</button>
      ${canSkip ? `<button class="btn ghost" data-act="night-skip" data-kind="${kind}">${esc(t('night.skip'))}</button>` : ''}</div>${history}</div>`;
}

// ---- cards-only mode: the game itself is played at the table; the app deals cards and the host keeps track
/** Public "who is in / who is out" board shown on every phone in a cards-only game. */
function inOutBoard(parts) {
  const ins = parts.filter((p) => p.alive); const outs = parts.filter((p) => !p.alive);
  return `<div class="panel inout" data-key="inout"><h3>${esc(t('live.inout'))}</h3>
    <div class="label">${esc(t('live.in'))} · ${ins.length}</div><div class="inout-grid">${ins.map((p) => `<span class="io in" data-key="io-${p.id}">${av(p.avatar, 'sm')}${esc(p.name)}</span>`).join('')}</div>
    ${outs.length ? `<div class="label" style="margin-top:.6rem">${esc(t('live.outLabel'))} · ${outs.length}</div><div class="inout-grid">${outs.map((p) => `<span class="io out" data-key="io-${p.id}">${av(p.avatar, 'sm')}${esc(p.name)} ${p.role ? rtag(p.role) : ''}</span>`).join('')}</div>` : ''}</div>`;
}

const MOD_KINDS = ['kill', 'silence', 'investigate', 'protect', 'shoot'];
const holderOf = (parts, kind) => parts.find((p) => (kind === 'kill' ? p.role === 'mafia_boss' : kind === 'silence' ? p.canSilence || p.role === 'mafia_silencer' : kind === 'shoot' ? p.role === 'sniper' : ROLES[p.role]?.night === kind));

function revengePanel(parts) {
  const g = S.view.game; const gid = g.live?.revenge?.[0]; if (!gid) return '';
  const list = parts.filter((p) => p.alive && p.id !== gid);
  return `<div class="panel host-card wiz revenge" data-key="revenge"><h3>🤝 ${esc(t('mod.revenge.title', { name: nameOf(gid) }))}</h3><p class="small muted">${esc(t('mod.revenge.desc'))}</p>
    ${targetGrid(list, { selected: null, act: 'mod-goodboy', data: '' })}</div>`;
}

function hostWizard(parts) {
  const g = S.view.game; const L = g.live; const nm = nameOf;
  if (L?.revenge?.length) return revengePanel(parts);
  if (!L || L.stage === 'intro') {
    return `<div class="panel host-card wiz" data-key="wiz"><h3>🎙 ${esc(t('mod.intro.title'))}</h3><p class="small muted">${esc(t('mod.intro.desc'))}</p>
      <button class="btn primary huge block" data-act="mod-next">🌙 ${esc(t('mod.startNight', { n: g.round + 1 }))}</button></div>`;
  }
  if (L.stage === 'night') {
    const kind = L.steps[L.idx]; const last = L.idx >= L.steps.length - 1;
    const nav = `<div class="action-row wiz-nav"><button class="btn ghost" data-act="mod-back" ${L.idx ? '' : 'disabled'}>${esc(t('mod.back'))}</button>${last ? '' : `<button class="btn primary grow" data-act="mod-next">${esc(t('mod.next'))} ›</button>`}</div>`;
    const head = `<div class="label">${esc(t('mod.stepOf', { round: g.round, n: L.idx + 1, total: L.steps.length }))}</div>
      <div class="say"><div class="small muted">${esc(t('mod.say'))}</div><div class="em">${esc(t(`narr.${kind}`))}</div><button class="btn small ghost" data-act="narrate" data-step="${kind}">${esc(t('mod.speak'))}</button></div>`;
    if (kind === 'sleep') return `<div class="panel host-card wiz" data-key="wiz">${head}${nav}</div>`;
    if (kind === 'dawn') {
      const row = (k, id) => `<div class="row sum"><span class="k">${esc(t(`mod.dawn.${k}`))}</span><strong>${id ? esc(nm(id)) : '—'}</strong></div>`;
      return `<div class="panel host-card wiz" data-key="wiz">${head}<h3 style="margin-top:.6rem">${esc(t('mod.dawn.title'))}</h3><p class="small muted">${esc(t('mod.dawn.desc'))}</p>
        ${row('kill', L.night.kill)}${L.steps.includes('silence') ? row('silence', L.night.silence) : ''}${L.steps.includes('investigate') ? row('guess', L.night.investigate) : ''}${L.steps.includes('protect') ? row('protect', L.night.protect) : ''}${L.steps.includes('shoot') ? row('shoot', L.night.shoot) : ''}
        <button class="btn primary huge block" data-act="mod-apply" style="margin-top:.7rem">☀ ${esc(t('mod.apply'))}</button>${nav}</div>`;
    }
    const holder = holderOf(parts, kind); const alivePs = parts.filter((p) => p.alive);
    let list = alivePs;
    if (kind === 'kill') list = alivePs.filter((p) => p.team !== 'mafia'); // the Mafia are never offered as targets
    if (kind === 'investigate' && holder) list = alivePs.filter((p) => p.id !== holder.id);
    const cur = L.night[kind] || null;
    return `<div class="panel host-card wiz" data-key="wiz">${head}<hr class="divider">
      <h3>${esc(t(`mod.pick.${kind}`))}</h3>${holder ? `<div class="small muted">${rtag(holder.role)} ${esc(holder.name)}${holder.alive ? '' : ' ✕'}</div>` : ''}
      ${targetGrid(list, { selected: cur, act: 'mod-set', data: `data-kind="${kind}"` })}
      <div class="action-row" style="margin-top:.5rem"><button class="btn ghost small" data-act="mod-set" data-kind="${kind}" data-target="">${esc(t('mod.pick.none'))}</button>${cur ? `<span class="chip gold">${esc(t('mod.picked', { name: nm(cur) }))}</span>` : ''}</div>${nav}</div>`;
  }
  // ---- day
  const r = L.report || {}; const alivePs = parts.filter((p) => p.alive);
  let line = t('mod.day.quiet'); if (r.killed) line = t('mod.day.killed', { name: nm(r.killed) }); else if (r.failed) line = t('mod.day.failed');
  const sil = (r.silenced || []).map(nm).join(sepL());
  const inv = r.investigation ? `<div class="banner-warn">🔍 ${esc(t(r.investigation.team === 'mafia' ? 'mod.sheikh.right' : 'mod.sheikh.wrong', { name: nm(r.investigation.target) }))}</div>` : '';
  const mayor = parts.find((p) => p.role === 'mayor' && p.alive);
  const mayorBox = mayor ? (mayor.revealed
    ? `<span class="chip gold">🏛 ${esc(t('mod.mayor.revealed', { n: S.view.settings.mayorMultiplier }))}</span>`
    : `<button class="btn small" data-act="mod-mayor" data-target="${mayor.id}">🏛 ${esc(t('mod.mayor.reveal', { name: mayor.name }))}</button>`) : '';
  const tally = L.tally || {}; const vr = g.live.voteReport;
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1]); const lead = top[0]; const tie = top.length > 1 && top[0][1] === top[1][1];
  const voting = vr ? `<div class="banner-warn">${esc(vr.eliminated ? t('mod.vote.done', { name: nm(vr.eliminated) }) : t('mod.vote.doneNobody'))}</div>
      <button class="btn primary huge block" data-act="mod-next">🌙 ${esc(t('mod.startNight', { n: g.round + 1 }))}</button>`
    : `<h3>${esc(t('mod.vote.title'))}</h3><p class="small muted">${esc(t('mod.vote.desc'))}</p>
      <div class="tally">${alivePs.map((p) => `<div class="tally-row" data-key="tr-${p.id}">${av(p.avatar, 'sm')}<strong class="grow">${esc(p.name)}</strong>
        <button class="btn small" data-act="mod-vote" data-target="${p.id}" data-n="${(tally[p.id] || 0) - 1}" ${tally[p.id] ? '' : 'disabled'}>−</button><output class="n">${tally[p.id] || 0}</output><button class="btn small" data-act="mod-vote" data-target="${p.id}" data-n="${(tally[p.id] || 0) + 1}">+</button></div>`).join('')}</div>
      ${lead ? `<div class="small" style="margin:.5rem 0">${esc(tie ? t('mod.vote.tie') : t('mod.vote.top', { name: nm(lead[0]), n: lead[1] }))}</div>` : ''}
      <div class="action-row">${lead && !tie ? `<button class="btn danger grow" data-act="mod-vote-apply" data-target="${lead[0]}">${esc(t('mod.vote.out', { name: nm(lead[0]) }))}</button>` : ''}<button class="btn ghost grow" data-act="mod-vote-apply" data-target="">${esc(t('mod.vote.nobody'))}</button></div>
      ${tie ? `<div class="small muted" style="margin-top:.4rem">${top.filter((x) => x[1] === top[0][1]).map((x) => `<button class="btn small danger" data-act="mod-vote-apply" data-target="${x[0]}">${esc(t('mod.vote.out', { name: nm(x[0]) }))}</button>`).join(' ')}</div>` : ''}`;
  return `<div class="panel host-card wiz" data-key="wiz"><h3>☀ ${esc(t('mod.day.title', { n: g.round }))}</h3>
    <div class="em">${esc(line)}</div>${sil ? `<div class="small muted">🤫 ${esc(t('mod.day.silenced', { names: sil }))}</div>` : ''}${inv}
    <div style="margin:.5rem 0">${mayorBox}</div><hr class="divider">${voting}</div>`;
}

function livePanel() {
  const v = S.view; const g = v.game; const m = v.me; const pv = priv();
  const parts = participants();
  const L = g.live;
  if (m.isHost) {
    const aliveM = parts.filter((p) => p.alive && p.team === 'mafia').length; const aliveG = parts.filter((p) => p.alive && p.team !== 'mafia').length;
    const suggest = aliveM === 0 ? 'good' : aliveM >= aliveG ? 'mafia' : null;
    const ec = S.ui.endConfirm;
    return `${hostWizard(parts)}
      <div class="panel host-card" data-key="mod"><h3>🎙 ${esc(t('mod.title'))}</h3>
      <div class="row" style="margin:.4rem 0"><span class="chip red">${esc(t('team.mafia'))} ${aliveM}</span><span class="chip green">${esc(t('team.good'))} ${aliveG}</span></div>
      ${suggest ? `<div class="banner-warn">${esc(t('mod.suggest.' + suggest))}</div>` : ''}
      <div class="mod-list">${parts.map((p) => `<div class="mod-row ${p.alive ? '' : 'dead'} ${p.team || ''}" data-key="mr-${p.id}">${av(p.avatar, 'sm')}<div class="grow" style="min-width:0"><strong>${esc(p.name)}</strong> ${rtag(p.role)}</div>
        ${p.alive ? `<button class="btn small danger" data-act="mod-eliminate" data-target="${p.id}">${esc(t('mod.remove'))}</button>` : `<button class="btn small ghost" data-act="mod-revive" data-target="${p.id}">${esc(t('mod.revive'))}</button>`}</div>`).join('')}</div>
      <hr class="divider"><div class="label">${esc(t('mod.end'))}</div>
      ${ec ? `<div class="banner-warn">${esc(t('mod.end.confirm', { team: t(ec === 'draw' ? 'win.title.draw' : `team.${ec}`) }))}</div>
        <div class="action-row"><button class="btn primary" data-act="mod-end" data-winner="${ec}">${esc(t('common.confirm'))}</button><button class="btn ghost" data-act="mod-end-cancel">${esc(t('common.cancel'))}</button></div>`
      : `<div class="action-row"><button class="btn" data-act="mod-end-ask" data-winner="mafia">${esc(t('mod.end.mafia'))}</button><button class="btn" data-act="mod-end-ask" data-winner="good">${esc(t('mod.end.good'))}</button><button class="btn ghost" data-act="mod-end-ask" data-winner="draw">${esc(t('mod.end.draw'))}</button></div>`}</div>`;
  }
  const shown = !!S.ui.cardShown;
  const stage = L?.stage || 'intro';
  return `<div class="panel live-card stage-${stage}" data-key="live-card"><h3>${esc(t('live.title'))}</h3><p class="small muted">${esc(pv?.alive ? t(`live.stage.${stage}`) : t('live.out'))}</p>
    ${pv ? `<div class="reveal-stage" style="min-height:0">${roleCard(pv.role, { flipped: shown, act: 'toggle-card', card: pv.card, showValues: true })}</div>
      <div class="center small muted">${esc(t(shown ? 'live.tapHide' : 'live.tapShow'))}</div>
      ${shown ? `<div class="center" style="margin-top:.5rem"><span class="chip ${pv.team === 'mafia' ? 'red' : 'green'}">${esc(t(`team.${pv.team}`))}</span></div><p class="small" style="margin-top:.5rem">${esc(pv.card?.desc || t(`role.${pv.role}.long`))}</p>` : ''}
      ${pv.mafia ? `<div class="label" style="margin-top:.6rem">${esc(t('live.mafiaOnly'))}</div><div class="stack">${pv.mafia.members.map((x) => `<div class="row">${av(playerById(x.id)?.avatar, 'sm')}<strong>${esc(x.name)}</strong>${rtag(x.role)}</div>`).join('')}</div>` : ''}` : ''}</div>
    ${inOutBoard(parts)}`;
}

// ---- dawn
function announcePanel() {
  const g = S.view.game; const r = g.nightReport || {};
  let line = t('day.nightResult.quiet');
  if (r.killed) line = t('day.nightResult.killed', { name: nameOf(r.killed) }); else if (r.failed) line = t('day.nightResult.failed');
  const sil = (g.silenced || []).map(nameOf).join(sepL());
  return `<div class="panel big-notice"><h2 class="gold">${esc(t('day.title'))}</h2><div class="em">${esc(line)}</div>${sil ? `<p class="muted" style="margin-top:.6rem">🤫 ${esc(t('day.silencedNotice', { names: sil }))}</p>` : ''}
    ${priv()?.silenced ? `<div class="banner-warn" style="margin-top:.6rem">${esc(t('day.youSilenced'))}</div>` : ''}<p class="small muted">${esc(t('day.continue'))}</p></div>${abilityBar()}${oathBlock()}`;
}

// ---- discussion
function discussionPanel() {
  const v = S.view; const g = v.game; const m = v.me; const pv = priv(); const sp = g.speak;
  const cur = sp?.current; const mine = cur === m.id;
  const silenced = !!pv?.silenced; const canChat = !m.organizer && m.alive && !silenced;
  return `${sp ? `<div class="panel speak-now ${mine ? 'host-card' : ''}">
      <div class="label">${esc(t('disc.speaking'))}</div><div class="who">${esc(nameOf(cur))}</div>${timerEl(sp.turnEndsAt, v.settings.speakSec * 1000)}
      ${mine ? `<div class="gold" style="margin:.4rem 0">${esc(t('disc.yourTurn'))}</div><button class="btn primary huge block" data-act="done-speaking">✔ ${esc(t('disc.done'))}</button><div class="small muted" style="margin-top:.3rem">${esc(t('disc.doneHint'))}</div>` : `<div class="small muted">${esc(t('disc.waitTurn', { name: nameOf(cur) }))}</div>`}
      ${(() => { const nx = sp.queue.slice(sp.idx + 1).find((id) => playerById(id)?.alive); return nx ? `<div class="small" style="margin-top:.4rem">${esc(t('disc.next', { name: nameOf(nx) }))}</div>` : ''; })()}
      <hr class="divider"><div class="label">${esc(t('disc.queue'))}</div>
      <div class="queue">${sp.queue.map((id, i) => `<span class="q-item ${i === sp.idx ? 'cur' : ''} ${i < sp.idx ? 'done' : ''}" data-key="q-${id}">${av(playerById(id)?.avatar, 'sm')}${esc(nameOf(id))}</span>`).join('')}</div>
      ${(g.silenced || []).length ? `<div class="small muted" style="margin-top:.5rem">🤫 ${esc(t('disc.skipped'))}: ${esc(g.silenced.map(nameOf).join(sepL()))}</div>` : ''}</div>` : ''}
    ${handBlock(sp, silenced)}
    ${silenced ? `<div class="banner-warn">🤫 ${esc(t('day.youSilenced'))}</div>` : ''}
    ${abilityBar()}${oathBlock()}
    <div class="panel"><h3>${esc(t('disc.chat'))}</h3>${chatBox(v.chat)}${chatForm('town', !canChat, silenced ? t('disc.silencedChat') : t('disc.chatPlaceholder'))}</div>
    ${m.isHost ? `<button class="btn ghost block" data-act="end-discussion">${esc(t('disc.endEarly'))}</button>` : ''}`;
}

// raise-hand: ask the host for the floor after your turn
function handBlock(sp, silenced) {
  if (!sp) return '';
  const v = S.view; const m = v.me; const hands = sp.hands || [];
  let mineHtml = '';
  if (m.alive && !m.organizer && !m.spectator && !silenced && sp.current !== m.id) {
    if (sp.floor === m.id) mineHtml = `<div class="gold">🎙️ ${esc(t('hand.granted'))}</div><button class="btn primary block" data-act="hand-lower">✔ ${esc(t('hand.finish'))}</button>`;
    else if (hands.includes(m.id)) mineHtml = `<div class="muted small">✋ ${esc(t('hand.waiting'))}</div><button class="btn ghost block" data-act="hand-lower">${esc(t('hand.cancel'))}</button>`;
    else mineHtml = `<button class="btn block" data-act="hand-raise">✋ ${esc(t('hand.raise'))}</button>`;
  }
  let hostHtml = '';
  if (m.isHost) {
    hostHtml = hands.map((id) => `<div class="row" data-key="hand-${id}">${av(playerById(id)?.avatar, 'sm')}<strong class="grow">✋ ${esc(nameOf(id))}</strong><button class="btn small primary" data-act="hand-decide" data-pid="${id}" data-allow="1">${esc(t('hand.allow'))}</button><button class="btn small ghost" data-act="hand-decide" data-pid="${id}" data-allow="0">${esc(t('hand.deny'))}</button></div>`).join('');
    if (sp.floor) hostHtml += `<div class="row" data-key="hand-floor">${av(playerById(sp.floor)?.avatar, 'sm')}<strong class="grow">🎙️ ${esc(nameOf(sp.floor))}</strong><button class="btn small ghost" data-act="hand-decide" data-pid="${sp.floor}" data-allow="0">${esc(t('hand.revoke'))}</button></div>`;
  }
  if (!mineHtml && !hostHtml) return '';
  return `<div class="panel hands"><h3>✋ ${esc(t('hand.title'))}</h3><div class="stack">${mineHtml}${hostHtml}</div></div>`;
}

// abilities available by day
function abilityBar() {
  const v = S.view; const m = v.me; const pv = priv(); const g = v.game;
  if (!pv || !m.alive) return '';
  const out = []; const btns = []; const dis = S.ui.dismiss || {};
  // The Sheikh learns the result of last night's guess during the day, and only he sees it.
  const last = pv.investigations?.filter((i) => i.round === g.round).pop();
  if (last) out.push(`<div class="panel result-card ${last.team === 'mafia' ? 'hit' : 'miss'}" data-key="sheikh-res"><div class="label">🔍 ${esc(t('night.investigation.history'))}</div><div class="em">${esc(t(last.team === 'mafia' ? 'night.guess.correct' : 'night.guess.wrong', { round: last.round, name: nameOf(last.target) }))}</div><div class="small muted">${esc(t('night.guess.private'))}</div></div>`);
  const open = (k) => !dis[`${k}-${g.round}`];
  if (pv.role === 'mayor') {
    if (pv.mayorRevealed) btns.push(`<span class="chip gold">🏛 ${esc(t('ability.mayor.done', { n: pv.card?.power ?? v.settings.mayorMultiplier }))}</span>`);
    else if (open('mayor')) out.push(`<div class="panel choice" data-key="ch-mayor"><h3>🏛 ${esc(t('ability.mayor.choice.title'))}</h3><p class="small muted">${esc(t('ability.mayor.choice.desc', { n: pv.card?.power ?? v.settings.mayorMultiplier }))}</p>
      <div class="action-row"><button class="btn primary" data-act="modal" data-modal="mayor">${esc(t('ability.mayor.reveal'))}</button><button class="btn ghost" data-act="dismiss" data-k="mayor">${esc(t('ability.mayor.keep'))}</button></div></div>`);
    else btns.push(`<button class="btn" data-act="modal" data-modal="mayor">🏛 ${esc(t('ability.mayor.reveal'))}</button>`);
  }
  if (pv.role === 'sniper') {
    if (!pv.bulletLeft) btns.push(`<span class="chip">🎯 ${esc(t('ability.sniper.empty'))}</span>`);
    else if (open('sniper')) out.push(`<div class="panel choice" data-key="ch-sniper"><h3>🎯 ${esc(t('ability.sniper.choice.title'))}</h3><p class="small muted">${esc(t('ability.sniper.choice.desc', { n: pv.bulletsLeft }))}</p>
      <div class="action-row"><button class="btn danger" data-act="modal" data-modal="sniper">${esc(t('ability.sniper.fire'))}</button><button class="btn ghost" data-act="dismiss" data-k="sniper">${esc(t('ability.sniper.hold'))}</button></div></div>`);
    else btns.push(`<button class="btn danger" data-act="modal" data-modal="sniper">🎯 ${esc(t('ability.sniper.fire'))}</button>`);
  }
  if (g.phase === 'discussion' || g.phase === 'voting') btns.unshift(`<button class="btn" data-act="modal" data-modal="accuse">☝ ${esc(t('disc.accuse'))}</button>`);
  if (v.settings.oath && m.isHost && ['discussion', 'voting'].includes(g.phase) && !g.oathPending) btns.push(`<button class="btn danger" data-act="modal" data-modal="oath">✋ ${esc(t('oath.ask'))}</button>`);
  if (btns.length) out.push(`<div class="panel"><div class="label">${esc(t('dash.abilities'))}</div><div class="action-row" style="margin-top:.4rem">${btns.join('')}</div></div>`);
  return out.join('');
}
function oathBlock() {
  const v = S.view; const o = v.game.oathPending; const pv = priv();
  if (!o) return '';
  if (v.me.isHost) return `<div class="panel host-card" data-key="oath-host"><h3>✋ ${esc(t('oath.host.title', { name: nameOf(o.playerId) }))}</h3><p class="small muted">${esc(t('oath.host.body'))}</p>
    <div class="action-row"><button class="btn danger grow" data-act="oath-decide" data-decision="expel" data-oath="${o.id}">${esc(t('oath.host.expel'))}</button><button class="btn grow" data-act="oath-decide" data-decision="keep" data-oath="${o.id}">${esc(t('oath.host.keep'))}</button></div></div>`;
  if (o.playerId === v.me.id) return `<div class="banner-warn">✋ ${esc(t('oath.asked'))}</div>`;
  return `<div class="banner-warn">✋ ${esc(t('oath.public.waiting', { name: nameOf(o.playerId) }))}</div>`;
}

// ---- voting
function votingPanel() {
  const v = S.view; const g = v.game; const m = v.me; const pv = priv();
  const tb = g.vote?.kind === 'tiebreak';
  const cands = g.vote?.candidates ? alive().filter((p) => g.vote.candidates.includes(p.id)) : alive();
  const canVote = !m.organizer && m.alive;
  const sel = S.ui.voteSel ?? pv?.vote ?? null;
  const mayorRev = participants().find((p) => p.role === 'mayor' && p.alive);
  return `<div class="panel"><h2 class="gold" style="margin-bottom:.2rem">${esc(t(tb ? 'vote.tiebreak' : 'vote.title'))}</h2>
      ${tb ? `<p class="small muted">${esc(t('vote.tiebreakInfo'))}</p>` : ''}<p class="small muted">${esc(t('vote.hint'))}</p>
      ${mayorRev ? `<p class="small gold">🏛 ${esc(t('vote.mayorWeight', { n: v.settings.mayorMultiplier }))}</p>` : ''}
      ${pv?.silenced ? `<div class="banner-warn" style="margin-bottom:.6rem">${esc(t('vote.silencedCanVote'))}</div>` : ''}
      ${canVote ? targetGrid(cands, { selected: sel, act: 'vote-sel', meId: m.id }) : `<div class="muted">${esc(m.organizer ? t('dash.organizerInfo') : t('vote.eliminatedSpectator'))}</div>${m.spectator || !m.alive ? `<div class="people" style="margin-top:.6rem">${cands.map((p) => `<div class="person">${av(p.avatar)}<span class="nm">${esc(p.name)}</span></div>`).join('')}</div>` : ''}`}
      ${canVote ? `<div class="sp"></div><div class="small">${pv.vote ? `✓ ${esc(t('vote.yours', { name: nameOf(pv.vote) }))}` : esc(t('vote.none'))}</div>
        <div class="action-row sticky-actions" style="margin-top:.6rem"><button class="btn primary" data-act="vote-send" ${sel && sel !== pv.vote ? '' : 'disabled'}>${esc(t(pv.vote ? 'vote.change' : 'vote.confirm'))}</button>
        <button class="btn ghost" data-act="vote-clear" ${pv.vote ? '' : 'disabled'}>${esc(t('vote.withdraw'))}</button></div>
        <div class="small muted" style="margin-top:.4rem">🔒 ${esc(t('vote.cast'))}</div>` : ''}</div>
    ${abilityBar()}${oathBlock()}`;
}

// ---- judgement
function resultPanel() {
  const r = S.view.game.voteReport;
  if (!r) return '';
  const rows = Object.entries(r.counts || {}).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map((x) => x[1]));
  let line = t('vote.result.none');
  if (r.outcome === 'eliminated') line = t('vote.result.eliminated', { name: nameOf(r.eliminated) });
  else if (r.outcome === 'random') line = t('vote.result.random', { name: nameOf(r.eliminated) });
  else if (r.outcome === 'tieFinal') line = t('vote.result.tieFinal');
  return `<div class="panel big-notice"><h2 class="gold">${esc(t('vote.result'))}</h2><div class="em">${esc(line)}</div>
    ${rows.length ? `<hr class="divider"><div class="label">${esc(t('vote.result.counts'))}</div><div class="tally">${rows.map(([id, n]) => `<div><div class="t-row"><span>${esc(nameOf(id))}</span><b>${esc(t('vote.votes', { n }))}</b></div><div class="t-bar"><i style="width:${(n / max) * 100}%"></i></div></div>`).join('')}</div>` : ''}</div>`;
}

// ------------------------------------------------------------ victory
export function victory() {
  const v = S.view; const g = v.game; const w = g.winner; const m = v.me; const pv = priv();
  const myTeam = pv?.team;
  const won = w !== 'draw' && myTeam === w;
  const st = g.stats;
  return `<div class="victory ${w === 'good' ? 'good' : ''}" data-key="victory"><div class="inner">
    <div class="v-logo">${logo('icon', { size: 72, id: 'vl' })}</div>
    <h1>${esc(t(`win.title.${w}`))}</h1><p class="muted">${esc(t(`win.subtitle.${w}`))}</p>
    ${pv ? `<span class="chip ${won ? 'green' : 'red'}" style="font-size:1rem">${esc(t(won ? 'win.youWon' : 'win.youLost'))}</span>` : m.spectator || v.watching ? `<span class="chip">👁 ${esc(t('spec.title'))}</span>` : ''}
    ${statsBody(st)}
    <h3 class="gold">${esc(t('win.finalRoles'))}</h3>
    <div class="final-roles">${participants().map((p) => `<div class="fr ${p.alive ? '' : 'dead'}" data-key="fr-${p.id}">${roleCard(p.role, { size: 'xs', isStatic: true })}<span>${esc(p.name)}</span><span class="small muted">${esc(p.alive ? t('win.survived') : t(`elim.reason.${p.elimination?.reason}`))}</span></div>`).join('')}</div>
    <div class="action-row" style="justify-content:center">
      ${m.isHost ? `<button class="btn primary huge" data-act="restart">🔁 ${esc(t('win.again'))}</button><div class="small muted" style="margin-top:.4rem">${esc(t('win.againHint'))}</div>` : `<div class="muted hint-pulse">${esc(t('win.waitHost'))}</div>`}
      <button class="btn" data-act="modal" data-modal="history">${esc(t('win.history'))}</button>
      <button class="btn ghost" data-act="leave-final">${esc(t('win.leave'))}</button>
    </div></div></div>`;
}
