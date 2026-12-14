// Visual catalogs (card themes, environments) live in public/data/*.json so the client and the server
// read the very same definitions. The server only needs the ids (to validate the host's choice).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'data');
function load(name, key) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    return { default: j.default, ids: new Set(j[key].map((x) => x.id)), list: j[key] };
  } catch { return { default: null, ids: new Set(), list: [] }; }
}
export const CARD_THEMES = load('card-themes.json', 'themes');
export const ENVIRONMENTS = load('environments.json', 'environments');
export const DEFAULT_CARD_THEME = CARD_THEMES.default || 'classic';
export const DEFAULT_ENVIRONMENT = ENVIRONMENTS.default || 'midnight';
export const isCardTheme = (id) => typeof id === 'string' && (CARD_THEMES.ids.size === 0 ? id === DEFAULT_CARD_THEME : CARD_THEMES.ids.has(id));
export const isEnvironment = (id) => typeof id === 'string' && (ENVIRONMENTS.ids.size === 0 ? id === DEFAULT_ENVIRONMENT : ENVIRONMENTS.ids.has(id));
