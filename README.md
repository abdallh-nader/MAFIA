# MAFIA — Midnight Gothic Edition · مافيا
**TRUST NO ONE.** Real-time multiplayer Mafia for 7–20 players, each on their own phone. The server is the Game Master: it deals the cards, runs every timer, resolves the night, counts the votes and decides the winner. Full Arabic (RTL) and English (LTR), switchable per player at any time.

## Run it
Requires **Node.js ≥ 22.13**. No npm dependencies (zero installs): HTTP, Server-Sent Events, SQLite (`node:sqlite`) and the QR encoder are all built in.

```bash
cp .env.example .env     # optional
npm start                # http://localhost:3000
npm test                 # engine, API/security, localization and full simulated games
```
Open the site, **Create Game**, share the room code / link / QR, and have players join from their phones.

## What is implemented
- Rooms with unique 6-character codes (no look-alike characters), invitation links, server-rendered QR codes, copy/share buttons, lock/close room, capacity checks, invalid-code errors.
- Host Plays or Host Only (organizer). The organizer has no card, no seat and never receives secret data.
- All eight roles (Boss, Silencer, Regular Mafia, Doctor, Good Boy, Sniper, Mayor, Citizen) with succession rules for leadership and the Silencer power; modular role table in `server/engine/roles.js`.
- Phases: reveal → night → dawn → discussion (speaking queue) → voting → tie-break → elimination → victory check. All timers are server-side; refresh/reconnect restores role, phase and remaining time.
- Oath: explicit button + confirmation; only the host decides (remain / expel) without seeing the card; timeout means "remain"; expulsion reveals the card to everyone.
- Universal reveal: every elimination path goes through one function (`engine/elimination.js`) that publishes the role card.
- Private votes (last vote counts, withdraw, Mayor multiplier 2/3, tie-break, configurable second-tie rule), Sniper confirmation, Good Boy revenge resolved before the win check.
- Match history (SQLite) with complete private details shown only after the game ends; running rooms survive a server restart.
- Gothic UI: original SVG role cards and avatars, 3D flip, fog/moon/particles, synthesized sound (off until enabled), reduced-motion support, mobile-first layout.

## Upgrade: configurator, themes, spectators, stats, settings

- **Role registry** (`server/engine/registry.js`, `server/engine/roles/`): every role is a data definition (team, night ability, icon, i18n, per-card property schema). Add a file under `roles/` and register it: the engine, validation, configurator UI and card art pick it up with no engine change (see `roles/detective.js`).
- **Host configurator**: per-role counts, availability, value/power/priority and description, per-card overrides, live summary, server-side validation (`POST /api/validate`, same code that runs at create/configure), device-local presets (save / apply / overwrite / rename / delete / restore defaults).
- **Card themes** (`public/data/card-themes.json`): Classic, Crimson, Luxury Gold, Midnight, Gothic, Minimal. Visual only; the theme id is part of the room config, synced to everyone (including late spectators) and locked once the game starts. Add a theme by adding a JSON entry.
- **Environments** (`public/data/environments.json`): data-driven atmosphere (colours, particles, moon, ambience pitch) with a crossfade.
- **Spectators**: eliminated players and late joiners (if enabled) get a public-only view enforced in `viewFor`; they cannot vote, act or chat, and can leave at any time.
- **Match statistics** (`server/engine/stats.js`): computed once from the event log at game end; awards share ties; reviewable from the lobby afterwards.
- **Personal settings**: music/effects on-off and volume, animation speed, font size, reduced motion; stored per device, applied instantly.
- **Brand**: original SVG logo (`public/js/logo.js`, `public/img/logo-*.svg`, favicon).

## Test alone with computer players

**Quickest:** `npm run solo`. It starts the server, creates a room with 6 bots and prints a link; open it, join, and the game starts 6 seconds later. (Manual steps below if you prefer.)

1. `npm start`, open http://localhost:3000 and create a room (you are the host). Set "max players" to the total you want (you + bots, minimum 7).
2. In a second terminal: `npm run bots -- ROOMCODE 6` (replace ROOMCODE with the 4–6 letter code; 6 = number of bots, so 7 players in total).
3. The bots appear in the lobby. Press Start in your browser and play; the bots vote, chat and use night abilities from their own private view only.
4. Ctrl+C stops the bots. To test spectating, let a bot-filled game start, then open the join link in a second browser tab.

- The client only sends intents; `server/engine/view.js` is the **only** place that decides what each player may see. Living players' roles are never serialized to anyone but their owner (and Mafia teammates).
- Session tokens are random, stored as SHA-256 hashes, compared in constant time. Rate limits on every endpoint, strict body size, same-origin check on POST, CSP and other security headers, path-traversal-safe static server, input sanitising.
- Per-action authorization (phase, alive, role, host) for every action; duplicate/dead/out-of-phase actions are rejected.

## Layout
```
server/engine/   roles, room, game (phase machine), night, voting, elimination, win, view (privacy projection)
server/          app (HTTP+SSE), hub, lobby, qr, ratelimit, db/ (SQLite + migrations)
public/          index.html, css/, js/ (ES modules), locales/{en,ar}.json
test/            engine, api/security, locales parity, bot simulations over HTTP/SSE (7/10/15/20 players)
```

## Deployment
Docker: `docker build -t mafia . && docker run -p 3000:3000 -v mafia-data:/data mafia`.
Behind HTTPS (recommended so phones can use clipboard/share): proxy to port 3000, disable response buffering for `/api/events` (SSE), set `TRUST_PROXY=1`. Run one instance per database (game state lives in memory and is snapshotted to SQLite). Fonts load from Google Fonts with system fallbacks.

## Notes / limits
- To raise the player cap set `MAX_PLAYERS`; the engine has no hard 20-player assumption.
- Horizontal scaling would need sticky routing by room code (state is per-process).

## Narrated night, new options and the cards-only host wizard (v5)

- **Narrated night.** The night now runs as a script: everyone sleeps → Mafia Boss assassinates → Silencer silences (or not) → Doctor heals → Sheikh guesses → dawn. Only the role whose turn it is gets a card; everyone else sees a dark "eyes closed" screen. A step whose role-holder is dead still lasts the same time, so timing reveals nothing. The browser's built-in speech voices read each step aloud (Settings → narrator voice; no audio files).
- **Host options.** Sniper: bullets per game *or* one shot every day. Doctor self-protection: never / once / always. Player count uses a +/− stepper and defaults to 7.
- **Mafia can never assassinate Mafia** (rejected by the server, not offered in the UI), but can be voted out in the day.
- **Cards-only mode** is a host-driven wizard for a real-life game: the host reads the script, records the assassination, silence, heal, Sheikh guess, Mayor reveal and vote counts; the night is applied through the same resolver as the online game. Every phone shows who is in/out; the Mafia see each other's names on their cards.

## v6: Oath, quiet first night, Arabic default

- **Oath is host-only.** Players have no oath button. The host picks one player and asks him to swear; only that player gets the request. Accept reveals his card to everyone permanently; refuse (or no answer in time) applies the host's setting: nothing happens, or he is expelled.
- **Quiet first night** (host option, on by default): night 1 only lets the Mafia meet; the Doctor and Sheikh still act, nobody is assassinated. From night 2 the full sequence runs.
- Arabic is the default language (English stays available).
- Fixed: night step changes are now broadcast to every client immediately, and the test client now fails on any privacy-invariant violation instead of silently stopping.

## v7: roles, oath, rematch

- **Mafia Boss is mandatory** (exactly one in every game). When he is gone, the remaining Mafia vote together for the assassination (plurality wins, a tie is settled at random). Mafia can never target Mafia.
- **Silencer card** exists once. If the Silencer dies the card moves to a random regular Mafia. Role caps: one Silencer, Sheikh, Sniper, Mayor; Doctors grow with the table (1 for 7 players, 2 up to 12, 3 above); regular Mafia and Citizens are unlimited.
- **Oath** is "tell a player to swear by God": the host picks the player, the player swears at the table, the host decides expel or keep. Cards are never revealed by it.
- **Rematch**: "Play again with the same players" returns everybody to the lobby, where the host can add/remove players and edit roles and cards.

## Voice chat (remote play)
Every player can tap the 🎤 button to open their mic and talk through the game (WebRTC audio mesh; the server only relays signaling).
- Phones need **HTTPS** for the mic (`localhost` is fine). Put the server behind an HTTPS reverse proxy / tunnel when playing remotely.
- Public STUN only — a few strict networks may need a TURN server (not bundled).
- Best for up to ~15–20 players (peer-to-peer mesh).
- Rules: everyone talks in the lobby and at the end; at night mics are closed; in discussion only the current speaker talks (or all living players when there's no queue); dead players, spectators and silenced players listen only; the organizer may talk by day. Cards-only games have no in-app voice.

## Recorded narrator voice
The night narration plays recordings from `public/audio/narrator/` (listed in `manifest.json`). No recordings ship in this build: generate them with your own ElevenLabs account —
`OPENAI_API_KEY=... node tools/gen-narrator.mjs` (OpenAI voice "cedar"), or `ELEVENLABS_API_KEY=... ELEVENLABS_VOICE_ID=... node tools/gen-narrator.mjs` — then restart. The voice is AI-generated. Until a clip exists the game falls back to the browser's built-in voice.

## Sound effects and music
`public/audio/effects/*.mp3` (15 effects) and `public/audio/music/*/*.mp3` (lobby, night, day, voting, final loops) are **synthesized procedurally** (numpy + ffmpeg, not AI-generated) by `python3 tools/gen-audio.py`; the game falls back to live Web Audio synthesis if a file is missing. Music follows the phase with a 2.5 s crossfade.

## Night order
Every night (from night 2; night 1 is quiet) runs in this fixed order, each role opening its eyes only in its own step: Mafia Boss (assassination) → Silencer (optional) → Sheikh (guess) → Doctor (heal) → Good Sniper (fire or keep the bullet; a wrong target costs his life). The Mayor only reveals in the morning. Cards-only games use the same script, and when a Good Boy falls the host records the player he takes with him.
#   M A F I A  
 #   p o w e r - g y m  
 