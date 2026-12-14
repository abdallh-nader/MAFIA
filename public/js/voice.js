// In-game voice chat: a WebRTC audio mesh. The server only relays small signaling messages (SSE + POST);
// audio flows directly between players. Who may talk is decided from the shared game view, and enforced
// on both sides (the sender mutes its own track, receivers mute peers that may not talk right now).
import { t } from './i18n.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const peers = new Map(); // playerId -> { pc, audio, pending:[], remoteSet }
let local = null;        // MediaStream
let ctx = null;          // { code, token, toast }
let view = null;
let on = false;
const listeners = new Set();
export const onChange = (f) => listeners.add(f);
const changed = () => listeners.forEach((f) => { try { f(); } catch { /* ignore */ } });

export const supported = () => !!(navigator.mediaDevices?.getUserMedia && window.RTCPeerConnection);
export const isOn = () => on;
export const peerCount = () => [...peers.values()].filter((p) => p.pc.connectionState === 'connected').length;

/** May this player talk right now? (pure function of the view) */
export function canTalk(v, id) {
  const p = v?.players.find((x) => x.id === id);
  if (!p || !p.voice) return false;
  if (v.settings?.playMode === 'cards' && v.status === 'playing') return false; // real-life game: no in-app talk
  const g = v.game;
  if (v.status !== 'playing' || !g) return true;      // lobby / between games
  if (g.phase === 'ended') return true;
  if (g.phase === 'night' || g.phase === 'live') return false;
  if (p.organizer) return true;
  if (p.spectator || !p.alive || p.silenced) return false;
  if (g.phase === 'discussion' && g.speak) return g.speak.current === id || g.speak.floor === id;
  return true;
}

async function post(to, data) {
  try {
    await fetch(`/api/rooms/${ctx.code}/rtc`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.token}` }, body: JSON.stringify({ to, data }) });
  } catch { /* ignore: connection state will retry */ }
}

function makePeer(id) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const audio = new Audio(); audio.autoplay = true; audio.playsInline = true;
  const peer = { pc, audio, pending: [], remoteSet: false };
  peers.set(id, peer);
  for (const tr of local.getTracks()) pc.addTrack(tr, local);
  pc.onicecandidate = (e) => { if (e.candidate) post(id, { ice: e.candidate }); };
  pc.ontrack = (e) => { audio.srcObject = e.streams[0]; audio.play?.().catch(() => {}); applyMute(); };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { closePeer(id); setTimeout(sync, 1500); }
    changed();
  };
  return peer;
}
function closePeer(id) {
  const p = peers.get(id); if (!p) return;
  peers.delete(id);
  try { p.pc.onconnectionstatechange = null; p.pc.close(); } catch { /* ignore */ }
  p.audio.srcObject = null;
}
async function offerTo(id) {
  const peer = peers.get(id) || makePeer(id);
  const o = await peer.pc.createOffer();
  await peer.pc.setLocalDescription(o);
  post(id, { sdp: peer.pc.localDescription });
}

export async function onSignal({ from, data }) {
  if (!on || !data) return;
  const me = view?.me?.id;
  if (!view?.players.find((p) => p.id === from && p.voice)) return;
  try {
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        closePeer(from); // a fresh offer always replaces the old link
        const peer = makePeer(from);
        await peer.pc.setRemoteDescription(data.sdp); peer.remoteSet = true;
        const a = await peer.pc.createAnswer(); await peer.pc.setLocalDescription(a);
        post(from, { sdp: peer.pc.localDescription });
        for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
      } else if (data.sdp.type === 'answer') {
        const peer = peers.get(from); if (!peer || peer.pc.signalingState !== 'have-local-offer') return;
        await peer.pc.setRemoteDescription(data.sdp); peer.remoteSet = true;
        for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
      }
    } else if (data.ice) {
      const peer = peers.get(from);
      if (!peer) return;
      if (peer.remoteSet) await peer.pc.addIceCandidate(data.ice).catch(() => {}); else peer.pending.push(data.ice);
    }
  } catch { /* a failed negotiation is retried by sync() */ }
  void me;
}

function applyMute() {
  if (!view) return;
  const me = view.me?.id;
  if (local) for (const tr of local.getAudioTracks()) tr.enabled = canTalk(view, me);
  for (const [id, p] of peers) p.audio.muted = !canTalk(view, id);
  changed();
}

/** Called with every new view: open links to peers who joined voice, drop links to those who left. */
export function sync(v = view) {
  view = v;
  if (!on || !v?.me) return;
  const me = v.me.id;
  const want = new Set(v.players.filter((p) => p.voice && p.id !== me && p.connected).map((p) => p.id));
  for (const id of [...peers.keys()]) if (!want.has(id)) closePeer(id);
  for (const id of want) if (!peers.has(id) && me < id) offerTo(id).catch(() => closePeer(id)); // lower id initiates
  applyMute();
}

export function setSession(session, toast) { ctx = session ? { code: session.code, token: session.token, toast } : null; if (!session) stop(); }
export const setView = (v) => { view = v; if (on) sync(v); else changed(); };

export async function start(sendAction) {
  if (on) return true;
  if (!supported()) { ctx?.toast?.(t(window.isSecureContext ? 'voice.unsupported' : 'voice.needHttps'), 'error'); return false; }
  try {
    local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  } catch { ctx?.toast?.(t('voice.denied'), 'error'); return false; }
  on = true;
  applyMute();
  await sendAction('voice_set', { on: true });
  changed();
  return true;
}
export async function stop(sendAction) {
  const was = on; on = false;
  for (const id of [...peers.keys()]) closePeer(id);
  if (local) { local.getTracks().forEach((tr) => tr.stop()); local = null; }
  if (was && sendAction) await sendAction('voice_set', { on: false });
  changed();
}
