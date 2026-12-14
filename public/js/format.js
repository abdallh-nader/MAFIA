// Turns structured server events into localized text. Events carry keys + params, never prose,
// so every viewer reads the same history in their own language.
import { t, lang, esc } from './i18n.js';
import { S, playerById } from './state.js';

const sep = () => (lang === 'ar' ? '، ' : ', ');
const nm = (id) => playerById(id)?.name ?? '?';
const names = (ids) => (ids || []).map(nm).join(sep());

export function fmtEvent(e) {
  const p = e.p || {};
  let text; let cls = '';
  switch (e.k) {
    case 'ev.elim':
      text = t('ev.elim', { name: p.name, role: t(`role.${p.role}`), reason: t(`elim.reason.${p.reason}`) }); cls = p.team === 'mafia' ? 'elim' : 'elim good'; break;
    case 'ev.investigate': text = t(p.team === 'mafia' ? 'ev.investigate.hit' : 'ev.investigate.miss', { name: p.name }); cls = 'private'; break;
    case 'ev.accuse': text = t(e.k, { from: nm(p.from), to: nm(p.to) }); break;
    case 'ev.sniper.shot': text = t(e.k, { target: nm(p.target) }); break;
    case 'ev.goodboy.pick': text = t(e.k, { target: nm(p.target) }); break;
    case 'ev.silenced': text = t(e.k, { names: names(p.ids) }); break;
    case 'ev.tiebreakStart': case 'ev.vote.tie': case 'ev.vote.tieFinal': case 'ev.vote.randomDraw':
      text = t(e.k, { names: names(p.ids) }); break;
    case 'ev.victory': text = t(`ev.victory.${p.winner}`); break;
    case 'ev.mafia.silencerHeir': case 'ev.mafia.newLeader': text = t(e.k, { name: nm(p.id) }); cls = 'private'; break;
    default: text = t(e.k, p);
  }
  if (e.vis === 'mafia' || e.vis === 'player') cls += ' private';
  return { text, cls };
}

/** History-only events (shown after the game ends). Returns an array of lines. */
export function fmtHist(e) {
  const p = e.p || {};
  const r = (id) => t(`role.${id}`);
  switch (e.k) {
    case 'ev.hist.roles':
      return [`${t('hist.roles')}: ` + Object.entries(p.roles).map(([id, role]) => `${nm(id)} = ${r(role)}`).join(sep())];
    case 'ev.hist.night': {
      const lines = [`${t('hist.night.line')} (${t('common.round', { n: e.round })})`];
      lines.push(`• ${t('night.mafia.target')}: ${p.kill ? nm(p.kill) : t('common.none')}${p.saved ? ` — ${t('day.nightResult.failed')}` : ''}`);
      for (const [d, tg] of Object.entries(p.protect || {})) lines.push(`• ${t('role.doctor')} ${nm(d)} → ${nm(tg)}`);
      for (const [s, tg] of Object.entries(p.silence || {})) lines.push(`• ${t('night.silence.title').split(':')[0]} ${nm(s)} → ${nm(tg)}`);
      if (p.investigate) lines.push(`• ${t('role.mafia_boss')} → ${nm(p.investigate)}`);
      return lines;
    }
    case 'ev.hist.votes': {
      const lines = [`${t('hist.votes', { kind: t(`hist.vote.${p.kind}`) })} (${t('common.round', { n: e.round })})`];
      for (const [v, tg] of Object.entries(p.votes || {})) lines.push(`• ${nm(v)} → ${nm(tg)}`);
      return lines;
    }
    case 'ev.hist.sniper': return [t('hist.sniper', { by: nm(p.by), target: nm(p.target) })];
    case 'ev.hist.oath': return [t('hist.oath', { name: nm(p.id), decision: t(`hist.decision.${p.decision}`) })];
    default: return [];
  }
}
export { esc };
