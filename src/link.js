// Connects two browsers directly (WebRTC). PeerJS's free service only introduces them; play never passes through it.
// To use another introduction server, set window.dualityPeer to PeerJS options before this loads.
import { PROTOCOL } from './duel.js';

const LIBRARY = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';
const PREFIX = 'duality-arena-', LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789', PATIENCE = 20000;
const options = () => globalThis.dualityPeer ?? {};
const NO_SERVICE = 'Could not reach the service that connects players. Check your internet connection and try again.';

let loading;
const library = () => (loading ??= new Promise((done, fail) => {
  const s = document.createElement('script');
  s.src = LIBRARY;
  s.onload = () => done(globalThis.Peer);
  s.onerror = () => { loading = null; s.remove(); fail(new Error(NO_SERVICE)); };
  document.head.append(s);
}));

/** Wraps one connection: tell() always arrives, send() is quick but may be lost. */
function wrap(conn, { onTell, onMessage, onClose }) {
  const fast = conn.peerConnection.createDataChannel('play', { negotiated: true, id: 500, ordered: false, maxRetransmits: 0 });
  let open = true;
  const close = () => { if (!open) return; open = false; conn.close(); onClose(); };
  const safely = (f) => (v) => { if (open) try { f(v); } catch (e) { console.error(e); } };
  fast.onmessage = safely((e) => onMessage(e.data));
  conn.on('data', safely(onTell));
  conn.on('close', close);
  conn.on('error', close);
  return { close, tell: (m) => open && conn.send(m), send(text) { if (open && fast.readyState === 'open' && fast.bufferedAmount < 65536) fast.send(text); } };
}

/** Open a match for one friend. onJoin(link) returns handlers for them. Resolves to { code, close }. */
export async function openRoom({ isFull, onJoin }) {
  const Peer = await library();
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (v) => LETTERS[v % LETTERS.length]).join('');
  const peer = new Peer(PREFIX + code, options());
  let over = false;
  peer.on('connection', (conn) => conn.on('open', () => {
    const refuse = conn.metadata?.protocol !== PROTOCOL ? 'version' : isFull() ? 'full' : null;
    if (refuse) { conn.send({ type: refuse }); setTimeout(() => conn.close(), 1000); return; }
    const handlers = {}, link = wrap(conn, { onTell: (m) => handlers.onTell?.(m), onMessage: (t) => handlers.onMessage?.(t), onClose: () => handlers.onClose?.() });
    Object.assign(handlers, onJoin(link));
  }));
  // Losing the service doesn't disturb a match, but new friends need it, so keep trying.
  peer.on('disconnected', () => setTimeout(() => { if (!over && !peer.destroyed) peer.reconnect(); }, 2000));
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(NO_SERVICE)), PATIENCE);
    peer.once('open', () => { clearTimeout(timer); done(); });
    peer.on('error', (e) => { console.warn(e.type); clearTimeout(timer); fail(new Error(NO_SERVICE)); });
  }).catch((e) => { over = true; peer.destroy(); throw e; });
  return { code, close() { over = true; peer.destroy(); } };
}

/** Join a friend's match. Resolves to the link once the browsers are connected. */
export async function joinRoom(code, handlers) {
  const Peer = await library(), peer = new Peer(options());
  try {
    return await new Promise((done, fail) => {
      let reached = false;
      const timer = setTimeout(() => fail(new Error(reached ? 'Found the match, but could not connect to it. One of your networks may block direct connections. Try another network, such as a phone hotspot.' : NO_SERVICE)), PATIENCE);
      peer.on('error', (e) => fail(new Error(e.type === 'peer-unavailable' ? 'This match is no longer open. Ask your friend for a new link.' : NO_SERVICE)));
      peer.on('open', () => {
        reached = true;
        const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json', metadata: { protocol: PROTOCOL } });
        conn.on('open', () => {
          clearTimeout(timer);
          done(wrap(conn, { ...handlers, onClose() { peer.destroy(); handlers.onClose(); } }));
        });
      });
    });
  } catch (e) { peer.destroy(); throw e; }
}
