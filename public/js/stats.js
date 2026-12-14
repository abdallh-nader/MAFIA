// Match statistics dashboard. Renders ONLY server-computed stats (g.stats), so every player sees the same numbers,
// and the same renderer powers both the end-of-game screen and the later "review match" modal.
import { t, esc, fmtDuration } from './i18n.js';
import { S } from './state.js';
import { avatar } from './art.js';
import { rtag } from './components.js';
import { fmtEvent } from './format.js';

const AWARDS = [
  ['mostInfluential', '⚜', 'stats.award.influential', (v) => `${v} ${t('stats.pts')}`],
  ['mostMafiaIdentified', '🔍', 'stats.award.mafia', (v) => `${v}`],
  ['longestSurvivor', '🕯', 'stats.award.survivor', (v) => fmtDuration(v)],
  ['mostAccurateVoter', '🎯', 'stats.award.accurate', (v) => `${Math.round(v * 100)}%`],
  ['mostVotedAgainst', '🗳', 'stats.award.votedAgainst', (v) => `${v}`],
];
const TABS = ['overview', 'awards', 'players', 'timeline'];

/** Animated counter: the real value is the element's text (works without JS); main.js animates it once per key. */
const counter = (key, value, fmt = 'int', suffix = '') => `<b class="count" data-count="${value}" data-fmt="${fmt}" data-ckey="${esc(key)}">${esc(fmtVal(value, fmt))}${suffix}</b>`;
export const fmtVal = (v, fmt) => (fmt === 'dur' ? fmtDuration(v) : fmt === 'pct' ? `${v}%` : String(v));

function badgesFor(st, id) {
  const out = [];
  for (const [k, icon, label] of AWARDS) if (st.awards?.[k]?.ids?.includes(id)) out.push(`<span class="badge" title="${esc(t(label))}">${icon}</span>`);
  return out.join('');
}

function awardCards(st, only = null) {
  const by = new Map(st.players.map((p) => [p.id, p]));
  return `<div class="awards">${AWARDS.filter(([k]) => !only || only.includes(k)).map(([k, icon, label, fmt], i) => {
    const a = st.awards?.[k];
    const people = a?.ids?.map((id) => by.get(id)).filter(Boolean) || [];
    return `<div class="award ${people.length ? '' : 'none'}" style="--i:${i}" data-key="aw-${k}"><div class="ic">${icon}</div><div class="lb">${esc(t(label))}</div>
      ${people.length ? `<div class="who">${people.map((p) => `<span class="aw-p">${avatar(p.avatar, 'sm')}<b>${esc(p.name)}</b></span>`).join('')}</div>
        <div class="val">${esc(fmt(a.value))}</div>${people.length > 1 ? `<div class="small muted">${esc(t('stats.tie'))}</div>` : ''}`
      : `<div class="muted small" style="margin-top:.6rem">${esc(t('stats.noAward'))}</div>`}</div>`;
  }).join('')}</div>`;
}

function playerCards(st) {
  const rows = [...st.players].sort((a, b) => b.influence - a.influence || a.name.localeCompare(b.name));
  const mine = S.view?.me?.id;
  return `<div class="pcards">${rows.map((p, i) => `<div class="pcard ${p.team} ${p.alive ? '' : 'dead'} ${p.id === mine ? 'me' : ''}" style="--i:${i}" data-key="pc-${p.id}">
    <div class="top">${avatar(p.avatar, 'sm')}<div class="grow" style="min-width:0"><div class="nm">${esc(p.name)}${p.id === mine ? ` <span class="muted small">(${esc(t('common.you'))})</span>` : ''}</div>${rtag(p.role)}</div><div class="bd">${badgesFor(st, p.id)}</div></div>
    <div class="grid">
      <div><span>${esc(t('stats.survived'))}</span><b>${esc(fmtDuration(p.survivalMs))}</b></div>
      <div><span>${esc(t('stats.rounds'))}</span><b>${p.survivalRounds}</b></div>
      <div><span>${esc(t('stats.votesReceived'))}</span><b>${p.votesReceived}</b></div>
      <div><span>${esc(t('stats.votesCast'))}</span><b>${p.votesCast}</b></div>
      <div><span>${esc(t('stats.correct'))}</span><b class="green">${p.correctVotes}</b></div>
      <div><span>${esc(t('stats.wrong'))}</span><b class="red">${p.wrongVotes}</b></div>
      <div><span>${esc(t('stats.accuracy'))}</span><b>${p.accuracy === null ? '—' : `${Math.round(p.accuracy * 100)}%`}</b></div>
      <div><span>${esc(t('stats.mafiaIdentified'))}</span><b>${p.mafiaIdentified}</b></div>
    </div>
    <div class="small muted">${esc(p.alive ? t('win.survived') : t(`elim.reason.${p.reason}`))}${p.eliminatedRound ? ` · ${esc(t('common.round', { n: p.eliminatedRound }))}` : ''}</div></div>`).join('')}</div>`;
}

function timeline(st) {
  return `<div class="tl">${st.timeline.map((e) => { const f = fmtEvent({ k: e.k, p: e.p, vis: 'public' }); return `<div class="tl-i ${f.cls}" data-key="tl-${e.seq}"><span class="tm">${esc(fmtDuration(e.at))}</span><span class="rd">${esc(t('common.round', { n: e.round }))}</span><span>${esc(f.text)}</span></div>`; }).join('') || `<div class="muted">${esc(t('hist.empty'))}</div>`}</div>`;
}

function overview(st) {
  const acc = st.totals.ballots ? Math.round((st.totals.correctBallots / st.totals.ballots) * 100) : null;
  const tile = (key, v, fmt, label) => `<div class="stat"><span class="big">${counter(key, v, fmt)}</span>${esc(label)}</div>`;
  return `<div class="stats big">${tile('dur', st.durationMs, 'dur', t('win.duration'))}${tile('rounds', st.rounds, 'int', t('win.rounds'))}${tile('surv', st.survivors, 'int', t('win.survivors'))}
    ${tile('elim', st.totals.eliminations, 'int', t('win.eliminations'))}${tile('ballots', st.totals.ballots, 'int', t('stats.ballots'))}${acc === null ? '' : tile('acc', acc, 'pct', t('stats.ballotAccuracy'))}</div>
    <div class="reasons">${Object.entries(st.byReason).map(([r, n]) => `<span class="chip">${esc(t(`elim.reason.${r}`))} × ${n}</span>`).join('')}</div>
    ${awardCards(st, ['mostInfluential', 'mostMafiaIdentified', 'longestSurvivor'])}`;
}

/** Tabbed dashboard. */
export function statsBody(st) {
  if (!st || !st.players) return `<div class="muted">${esc(t('hist.empty'))}</div>`;
  const tab = TABS.includes(S.ui.statsTab) ? S.ui.statsTab : 'overview';
  const body = tab === 'overview' ? overview(st) : tab === 'awards' ? awardCards(st) : tab === 'players' ? playerCards(st) : timeline(st);
  return `<div class="stats-dash"><div class="tabs" role="tablist">${TABS.map((k) => `<button type="button" role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-act="stats-tab" data-tab="${k}">${esc(t(`stats.tab.${k}`))}</button>`).join('')}</div>
    <div class="tab-body" data-key="tab-${tab}">${body}</div></div>`;
}
