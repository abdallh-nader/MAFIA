// Generates the narrator clips listed in public/audio/narrator/manifest.json with text-to-speech (OpenAI or ElevenLabs).
// Usage: OPENAI_API_KEY=... node tools/gen-narrator.mjs [--force]   (or ELEVENLABS_API_KEY=... ELEVENLABS_VOICE_ID=... node ...)
// Every clip uses the same voice id and settings, so the narrator keeps one identity. Existing files are skipped.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'audio', 'narrator');
// Provider: OpenAI (OPENAI_API_KEY, built-in voice "cedar") or ElevenLabs (ELEVENLABS_API_KEY + ELEVENLABS_VOICE_ID).
const oai = process.env.OPENAI_API_KEY;
const key = process.env.ELEVENLABS_API_KEY, voice = process.env.ELEVENLABS_VOICE_ID;
if (!oai && (!key || !voice)) { console.error('Set OPENAI_API_KEY, or ELEVENLABS_API_KEY + ELEVENLABS_VOICE_ID, first.'); process.exit(1); }
const STYLE = 'Voice Affect: deep, calm, confident male Arabic game host. Tone: mysterious and suspenseful, never theatrical. Pacing: steady, with a natural pause at each "..." . Pronunciation: clear Modern Standard Arabic. Keep the same voice for every clip.';
const force = process.argv.includes('--force');
const { voice: cfg, clips } = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
let made = 0;
for (const [id, c] of Object.entries(clips)) {
  const out = join(root, c.file);
  if (!force && existsSync(out)) { console.log('skip', id); continue; }
  const r = oai ? await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { Authorization: `Bearer ${oai}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts', voice: process.env.OPENAI_TTS_VOICE || 'cedar', input: c.text, instructions: STYLE, response_format: 'mp3' }),
  }) : await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: c.text, model_id: cfg.model, language_code: cfg.language, voice_settings: { stability: 0.6, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true } }),
  });
  if (!r.ok) { console.error('FAILED', id, r.status, (await r.text()).slice(0, 200)); process.exitCode = 1; continue; }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, Buffer.from(await r.arrayBuffer()));
  console.log('wrote', c.file); made++;
}
console.log(`${made} clip(s) generated.`);
