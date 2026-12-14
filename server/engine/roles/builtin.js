// The eight original roles, expressed as registry definitions.
import { registerRole, TEAM } from '../registry.js';

const mafiaCount = (n, { mafia }) => mafia;

registerRole({
  id: 'mafia_boss', team: TEAM.MAFIA, alignment: 'killing', order: 1, min: 1, max: 1,
  props: { value: { min: 0, max: 99, default: 10 }, priority: { min: 1, max: 9, default: 1 } },
  abilities: ['kill'], restrictions: ['exactlyOne'], preset: 1,
});
registerRole({
  id: 'mafia_silencer', team: TEAM.MAFIA, alignment: 'manipulative', order: 2, min: 0, max: 1, night: 'silence',
  props: { value: { min: 0, max: 99, default: 6 }, priority: { min: 1, max: 9, default: 3 } },
  abilities: ['silence'], restrictions: [], preset: (n) => (n >= 10 ? 1 : 0),
});
registerRole({
  id: 'mafia_regular', team: TEAM.MAFIA, alignment: 'killing', order: 3, min: 0, max: 10,
  props: { value: { min: 0, max: 99, default: 4 }, priority: { min: 1, max: 9, default: 2 } },
  abilities: ['suggest'], restrictions: [],
  preset: (n, ctx) => ctx.mafia - 1 - (n >= 10 ? 1 : 0),
});
registerRole({
  id: 'doctor', team: TEAM.GOOD, alignment: 'protective', order: 4, min: 1, max: 3, night: 'protect', maxByCount: [[7, 1], [12, 2], [99, 3]], // one Doctor in a 7-player game, more only in bigger games
  props: { value: { min: 0, max: 99, default: 8 } },
  abilities: ['protect'], restrictions: ['selfProtectSetting'], preset: (n) => (n >= 15 ? 2 : 1),
});
registerRole({
  id: 'good_boy', team: TEAM.GOOD, alignment: 'support', order: 5, min: 0, max: 4,
  props: { value: { min: 0, max: 99, default: 5 } },
  abilities: ['revenge'], restrictions: [], preset: 1,
});
registerRole({
  id: 'sniper', team: TEAM.GOOD, alignment: 'killing', order: 6, min: 0, max: 1,
  props: { value: { min: 0, max: 99, default: 8 }, power: { min: 1, max: 3, default: 1 } },
  abilities: ['snipe'], restrictions: ['backfire'], preset: 1,
});
registerRole({
  id: 'mayor', team: TEAM.GOOD, alignment: 'support', order: 7, min: 0, max: 1,
  props: { value: { min: 0, max: 99, default: 7 }, power: { min: 2, max: 3, default: 2, legacy: (s) => s?.mayorMultiplier } },
  abilities: ['reveal'], restrictions: ['exactlyOne'], preset: 1,
});
registerRole({
  id: 'citizen', team: TEAM.GOOD, alignment: 'vanilla', order: 99, min: 0, max: 20,
  props: {}, abilities: [], restrictions: [], preset: 'fill',
});
void mafiaCount;
