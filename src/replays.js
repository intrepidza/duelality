// Where replays are kept: a Supabase database everyone shares. The key is the public one, made to be shipped in a page.
// What visitors may do is decided by supabase/replays.sql. Every replay is first kept in this browser and leaves it only
// once the database has it, so a match played offline is saved later.
const URL_ = 'https://dlsculbrnzdonhfgcmgs.supabase.co', KEY = 'sb_publishable_Wxb9pZDklMQbAqlhfaeA7w_qVxd1VDN', TABLE = 'duelality_replays';
const COLUMNS = 'id,played_at,format,mode,type,goal,seconds,winner,players', LOCAL_MAX = 50;
export const PAGE = 30;

async function ask(path, body, patience = 10000) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(patience), headers: { apikey: KEY, 'Content-Type': 'application/json' } });
  if (!r.ok) throw Object.assign(new Error(`Replays: ${r.status}`), { status: r.status });
  return r.json();
}

// This browser's own store, for replays the database doesn't have yet. If it is refused, memory does until the page closes.
const memory = new Map();
let opening;
const store = () => (opening ??= new Promise((done) => {
  try {
    const r = indexedDB.open('duelality-replays', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('waiting', { keyPath: 'id' });
    r.onsuccess = () => done(r.result);
    r.onerror = r.onblocked = () => done(null);
  } catch { done(null); }
}));
async function local(mode, act) {
  const db = await store();
  if (!db) return null;
  return new Promise((done, fail) => { const t = db.transaction('waiting', mode), r = act(t.objectStore('waiting')); t.oncomplete = () => done(r.result); t.onerror = t.onabort = () => fail(t.error); });
}
async function waiting() {
  let kept = [];
  try { kept = (await local('readonly', (s) => s.getAll())) ?? []; } catch {}
  return [...kept, ...memory.values()].sort((a, b) => (a.played_at < b.played_at ? 1 : -1));
}
async function put(r) { try { if ((await local('readwrite', (s) => s.put(r))) !== null) return; } catch {} memory.set(r.id, r); }
async function drop(id) { memory.delete(id); try { await local('readwrite', (s) => s.delete(id)); } catch {} }

/** Keep a finished match. meta and data come from replay.js. */
export async function keep(meta, data) {
  await put({ id: crypto.randomUUID(), played_at: new Date().toISOString(), meta, data });
  for (const old of (await waiting()).slice(LOCAL_MAX)) await drop(old.id);
  if (sending) await sending; // it may have started before this one was there
  return send();
}

let sending = null, again = 0;
/** Send whatever the database doesn't have yet. Resolves to how many are still waiting. */
export const send = () => (sending ??= (async () => {
  let left = 0, soon = false;
  for (const r of (await waiting()).reverse()) {
    if (r.refused) { left++; continue; }
    if (soon) { left++; continue; } // one failure is enough: try the rest later
    try {
      const answer = await ask('rpc/duelality_save_replay', { p_id: r.id, p_played_at: r.played_at, p_meta: r.meta, p_data: r.data }, 60000);
      if (answer === 'saved') { await drop(r.id); continue; }
      if (answer === 'refused') await put({ ...r, refused: true }); else soon = true;
    } catch (e) { console.warn('Replay not saved yet.', e.message); soon = true; }
    left++;
  }
  clearTimeout(again);
  if (soon) again = setTimeout(send, 120000);
  return left;
})().finally(() => (sending = null)));

/** The newest replays, or those older than `last`. Newest first. { rows, more, failed } */
export async function newest(last) {
  const after = last ? `&or=(played_at.lt."${last.played_at}",and(played_at.eq."${last.played_at}",id.lt.${last.id}))` : '';
  const mine = last ? [] : (await waiting()).map(({ id, played_at, meta }) => ({ id, played_at, ...meta, goal: meta.limit, waiting: true }));
  try {
    const rows = await ask(`${TABLE}?select=${COLUMNS}&order=played_at.desc,id.desc&limit=${PAGE}${after.replaceAll('+', '%2B')}`);
    const has = new Set(rows.map((r) => r.id));
    return { rows: [...mine.filter((r) => !has.has(r.id)), ...rows].sort((a, b) => Date.parse(b.played_at) - Date.parse(a.played_at)), more: rows.length === PAGE, last: rows.at(-1), failed: false };
  } catch (e) { console.warn(e.message); return { rows: mine, more: false, failed: true }; }
}

/** One replay's data, still packed. */
export async function load(id) {
  const here = (await waiting()).find((r) => r.id === id);
  if (here) return here.data;
  const [row] = await ask(`${TABLE}?select=data&id=eq.${encodeURIComponent(id)}`, null, 60000);
  if (!row) throw new Error('That replay is gone.');
  return row.data;
}
