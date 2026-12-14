// Example of an extension role: registered with ONE call, no change to the engine core.
// The Sheikh (good seer): each night guesses one player and is told privately whether the guess is right (Mafia) or wrong.
import { registerRole, TEAM } from '../registry.js';

registerRole({
  id: 'detective', team: TEAM.GOOD, alignment: 'investigative', order: 4.5, min: 0, max: 1, night: 'investigate', nightUi: 'night.detective',
  props: { value: { min: 0, max: 99, default: 8 } },
  abilities: ['investigate'], restrictions: [], preset: (n) => (n >= 9 ? 1 : 0),
  icon: `<rect width="200" height="240" fill="url(#gNight)"/><circle cx="100" cy="96" r="84" fill="#2C5AA0" opacity=".28"/><circle cx="100" cy="96" r="84" fill="url(#gGlow)"/>
    <path d="M44 226 C48 172 74 152 100 152 C126 152 152 172 156 226Z" fill="#161A24" stroke="#C5CBD5" stroke-width="1.5"/>
    <path d="M84 154 L100 190 L116 154Z" fill="#E9E4DA" opacity=".9"/>
    <ellipse cx="100" cy="112" rx="27" ry="31" fill="#F2DCC0" stroke="#C5CBD5" stroke-width="1.5"/>
    <path d="M56 88 Q100 74 144 88 L138 98 Q100 90 62 98Z" fill="#0B0C12" stroke="#C5CBD5" stroke-width="1.5"/>
    <path d="M72 88 Q72 48 100 46 Q128 48 128 88Z" fill="#0B0C12" stroke="#C5CBD5" stroke-width="1.5"/>
    <rect x="72" y="74" width="56" height="8" fill="#2C5AA0"/>
    <circle cx="90" cy="110" r="3" fill="#2A2018"/>
    <circle cx="140" cy="150" r="26" fill="#0B0C12" fill-opacity=".35" stroke="url(#gGold)" stroke-width="5"/>
    <circle cx="140" cy="150" r="20" fill="#9BC3FF" opacity=".18"/><path d="M158 170 L184 204" stroke="url(#gGold)" stroke-width="8" stroke-linecap="round"/>`,
  i18n: {
    en: {
      'role.detective': 'Sheikh',
      'role.detective.short': 'Guesses who is Mafia each night; learns the result during the day.',
      'role.detective.long': 'Each night you secretly pick one living player you suspect is Mafia. At dawn you privately learn whether your guess was right (they are Mafia) or wrong (they are not). Use that knowledge carefully: if the Mafia find you, you will not live long.',
      'night.detective.title': 'Guess a Mafia member',
      'night.detective.desc': 'Choose the player you think is Mafia, then confirm. During the day you will privately learn if you were right or wrong.',
    },
    ar: {
      'role.detective': 'الشيخ',
      'role.detective.short': 'يتوقع من هو المافيا كل ليلة ويعرف النتيجة في النهار.',
      'role.detective.long': 'كل ليلة تختار سرًا لاعبًا حيًا تظن أنه من المافيا. عند الفجر تعرف سرًا هل توقعك صحيح (هو مافيا) أم خاطئ (ليس مافيا). استعمل ما تعرفه بحذر: إذا اكتشفتك المافيا فلن تعيش طويلًا.',
      'night.detective.title': 'توقّع من هو المافيا',
      'night.detective.desc': 'اختر اللاعب الذي تظنه مافيا ثم أكّد. في النهار ستعرف سرًا هل كنت محقًا أم مخطئًا.',
    },
  },
});
