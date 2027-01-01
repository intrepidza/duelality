import { createView, blend, ZOOM, TEAM } from './view.js';
import { portraits } from './portraits.js';
import { LOOKS } from './looks.js';
import { createInput } from './input.js';
import { createSound } from './sound.js';
import { createMusic, TRACKS } from './music.js';
import { createBot } from './bot.js';
import { buildNav } from './nav.js';
import { createMatch, stepMatch, goalText, cleanName, MATCH, LIMITS } from './match.js';
import { createGame, dress, isMissile, CLUSTER, stepGame, WEAPONS, WEAPON_KEYS, CHARACTERS } from './game.js';
import { look, eye, surfaceOf, TICK, DEFAULTS } from './sim.js';
import { MAP, MAPS, DEFAULT_MAP, setMap, normal, NORTH, EAST } from './arena.js';
import { add, mul, dot, cross, len } from './vec.js';
import { createHost, createGuest } from './duel.js';
import { openRoom, joinRoom } from './link.js';
import { createRecorder, openReplay, pack, unpack } from './replay.js';
import * as replays from './replays.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view'), clock = () => performance.now() / 1000;
// key, label, min, max, step, unit, shown as
const SLIDERS = [
  ['speed', 'Run speed', 5, 20, 0.5, ' m/s'], ['wallBoost', 'Wall-run boost', 0, 1, 0.05, '%', (v) => Math.round(v * 100)],
  ['jump', 'Jump strength', 4, 14, 0.2, ' m/s'], ['gravity', 'Gravity', 10, 50, 1, ' m/s²'],
  ['hopEarly', 'Hop timing window', 0.03, 0.3, 0.01, ' ms', (v) => Math.round(v * 1000)],
  ['padSpeed', 'Pad speed', 12, 60, 1, ' m/s'], ['sens', 'Look sensitivity', 0.2, 4, 0.1, ''], ['fov', 'Field of view', 60, 100, 1, '°'], ['behind', 'Third-person distance', 1.5, 10, 0.5, ' m'],
  ['split', 'Rockets split after', 10, 60, 5, ' m'], ['size', 'Character size', 1, 2, 0.1, '×'],
];
const BASE = { ...DEFAULTS, sens: 1, fov: 90, behind: 3, bot: 'normal', map: DEFAULT_MAP, ...MATCH };
const GUN_KEYS = { Digit2: 'machine', KeyE: 'rocket', KeyR: 'sniper', KeyQ: 'grenade', KeyX: 'shotgun', KeyC: 'plasma', KeyZ: 'gate' };
const SAVE = 3; // saves from before 2 lose their camera distance, which the wheel used to leave wherever it stopped, and from before 3 their map, now hidden
const tune = { ...BASE };
try {
  const saved = JSON.parse(localStorage.getItem('duality-tuning') || '{}');
  if ('accel' in saved) { // older saves kept every value, even the old defaults
    if (saved.speed === 10) delete saved.speed;
    if (saved.fov === 75) delete saved.fov;
  }
  if (!(saved.save >= 2)) delete saved.behind;
  if (!(saved.save >= 3)) delete saved.map;
  Object.assign(tune, saved);
  if (!Object.hasOwn(MAPS, tune.map)) tune.map = DEFAULT_MAP;
} catch {}
/** Only what differs from the defaults is kept, so new defaults reach everyone. */
const save = () => { try { localStorage.setItem('duality-tuning', JSON.stringify({ ...Object.fromEntries(Object.entries(tune).filter(([k, v]) => v !== BASE[k])), save: SAVE })); } catch {} };

const sound = createSound(), routes = {};
/** The bots' routes over the map being played. */
const nav = () => (routes[MAP] ??= buildNav());
// Online: net.duel runs the match. The host is player 0, as in a match against the bot, and the guest is player 1.
let ME = 0, net = null, connecting = false, room = null, matches = 0;
let film = null, held = null, rolling = false, pace = 1; // the replay being watched, the match it interrupted, and whether and how fast it plays
let listing = false; // is the list of replays open?
let w, bot, prev, entering = true, pick = null, playing = false, third = false, locked = false, bank = 0;
const snap = (p) => ({ eye: eye(p.s), up: p.s.up, fwd: p.s.fwd, pitch: p.s.pitch });
const me = () => w.players[ME];
// Your name, kept in this browser and sent only to a friend you play.
let myName = '';
try { myName = cleanName(localStorage.getItem('duality-name')); } catch {}
// The character you chose, or '' for a random one. Kept in this browser too, and sent to a friend you play.
let myLook = '';
try { const k = localStorage.getItem('duality-character'); if (CHARACTERS.includes(k)) myLook = k; } catch {}
const theirName = () => film ? w.players[1 - ME].name : net?.name || (net ? 'Friend' : 'Bot');
const them = (starts = true) => net?.name || (net ? (starts ? 'Your friend' : 'your friend') : starts ? 'The bot' : 'the bot');
/** Write both names into the match, and on the screen. */
function nameAll() {
  if (film) return;
  w.players[ME].name = myName || 'Player';
  if (w.players[1 - ME]) w.players[1 - ME].name = net ? net.name || 'Player' : 'Bot';
  $('myLabel').textContent = myName || 'You';
  $('themLabel').textContent = theirName();
}
const rules = () => net?.rules ?? tune;
function newMatch() {
  if (net?.role === 'guest') return;
  const alone = !net && tune.bot === 'off';
  setMap(tune.map);
  w = createGame(alone ? ['You'] : ['You', 'Rival'], 1 + Math.floor(Math.random() * 1e6), [myLook, net?.look]);
  bot = alone || net ? null : createBot(nav(), tune.bot);
  if (!alone) w.match = createMatch();
  if (bot) w.players[1].bot = true;
  if (net) { net.duel = createHost(w, ++matches, net.link.send); net.duel.heard = clock(); }
  begin();
}
function begin() {
  nameAll();
  prev = w.players.map(snap);
  bank = 0;
  pick = null;
  entering = true;
}
newMatch();
const view = createView(canvas, w);

// How the arena looks. Yours alone: a friend online picks their own. The looks before Industrial show only with the extras.
const LOOK = 'industrial';
$('looks').innerHTML = Object.entries(LOOKS).map(([k, l]) => `<label for="l-${k}"${k === LOOK ? '' : ' class="extra"'}><input type="radio" name="look" id="l-${k}" value="${k}"><i style="background:linear-gradient(90deg,${l.floor} 33%,${l.wall} 33% 67%,${l.roof} 67%)"></i>${l.name}</label>`).join('');
function setLook(k) { if (!Object.hasOwn(LOOKS, k)) k = LOOK; $('l-' + k).checked = true; view.setLook(k); LOOKS[k].dial.forEach((c, i) => $(i ? 'dial-roof' : 'dial-floor').setAttribute('stroke', c)); }
let savedLook = LOOK;
try { savedLook = localStorage.getItem('duality-arena') ?? savedLook; } catch {}
setLook(savedLook);
$('looks').addEventListener('change', (e) => { setLook(e.target.value); try { localStorage.setItem('duality-arena', e.target.value); } catch {} });
function setBright(v) { v = Math.max(40, Math.min(180, +v || 100)); $('bright').value = v; $('brightness').textContent = v + '%'; view.setBright(v / 100); }
let savedBright = 100;
try { savedBright = localStorage.getItem('duality-lighting') ?? savedBright; } catch {}
setBright(savedBright);
$('bright').addEventListener('input', (e) => { setBright(e.target.value); try { localStorage.setItem('duality-lighting', e.target.value); } catch {} });

// Music volume, 0 to 1, and track. Yours alone, like the look.
let loud = 0.9;
try { const v = parseFloat(localStorage.getItem('duality-music')); if (v >= 0 && v <= 1) loud = v; } catch {}
let track = 'metal';
try { const k = localStorage.getItem('duality-track'); if (Object.hasOwn(TRACKS, k)) track = k; } catch {}
const music = createMusic(loud, track);
$('track-pick').innerHTML = Object.entries(TRACKS).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
$('track-pick').value = track;
$('track-pick').addEventListener('change', (e) => { music.setTrack(e.target.value); startAudio(); try { localStorage.setItem('duality-track', e.target.value); } catch {} });
function startAudio() { try { music.start(sound.start()); } catch {} }
function showMusic() { $('music').value = loud; $('o-music').textContent = loud ? Math.round(loud * 100) + '%' : 'Off'; }
$('music').addEventListener('input', (e) => { loud = +e.target.value; music.setVolume(loud); showMusic(); try { localStorage.setItem('duality-music', loud); } catch {} });
$('music').addEventListener('change', startAudio); // so you hear the level you pick, even before the first match
showMusic();

function pause() {
  playing = false;
  input.clear();
  $('start').textContent = 'Resume';
  document.body.classList.remove('playing');
  if (document.pointerLockElement) document.exitPointerLock();
}
function play(e) {
  playing = true;
  document.body.classList.add('playing');
  $('start').blur();
  if (listing) showReplays(false);
  startAudio();
  if (e.pointerType === 'touch') { document.body.classList.add('touch'); return; }
  lock();
}

// Playing a friend
const inviteCode = new URLSearchParams(location.search).get('join');
let joining = inviteCode; // code of the match the main button joins, if any
const LOST_AFTER = 6; // seconds of silence
function status(text) { $('netline').textContent = text; }
function showNet() {
  document.body.classList.toggle('guest', net?.role === 'guest');
  document.body.classList.toggle('online', !!net);
  nameAll();
  if (listing) list();
  $('invite').hidden = !!room || !!net || !!joining;
  $('room').hidden = !room || !!net;
  $('leave').hidden = !room && !net;
  $('leave').textContent = net ? 'Leave this match' : 'Cancel the invite';
  if (!playing) $('start').textContent = joining ? 'Join your friend' : net ? 'Resume' : 'Play';
}
async function invite() {
  $('invite').disabled = true;
  status('Creating your match…');
  try {
    room = await openRoom({ isFull: () => !!net && clock() - net.duel.heard < 2, onJoin: hosting });
    $('link').value = `${location.origin}${location.pathname}?join=${room.code}`;
    status('Your friend can join any time. You can play the bot while you wait.');
  } catch (e) { status(e.message); }
  $('invite').disabled = false;
  showNet();
}
function hosting(link) {
  closeFilm();
  if (net) dropped(''); // the same friend, back after reloading
  const mine = (net = { role: 'host', link });
  newMatch();
  link.tell({ type: 'welcome', rules: { ...tune }, name: myName });
  status('Your friend is in the match.');
  say('Your friend joined', 3);
  showNet();
  const onTell = (m) => {
    if (m.type === 'name' && net === mine) { mine.name = cleanName(m.name); nameAll(); }
    if (m.type === 'character' && net === mine) { mine.look = m.look; dress(mine.duel.w, [myLook, mine.look]); }
  };
  return { onTell, onMessage: (t) => { if (net === mine) mine.duel.receive(t, clock()); }, onClose: () => { if (net === mine) dropped('Your friend left. The same link still works if they want to come back.'); } };
}
async function join() {
  const code = joining;
  status('Connecting to your friend…');
  say('Connecting to your friend', 25);
  $('start').disabled = connecting = true;
  let mine = null;
  const refused = { full: 'Your friend is already playing someone else.', version: 'You and your friend have different versions of the game. Both of you need to reload the page.' };
  try {
    const link = await joinRoom(code, {
      onTell(m) {
        if (refused[m.type]) { status(refused[m.type]); link.close(); }
        if (m.type === 'rules') mine.rules = { ...DEFAULTS, ...m.rules };
        if (m.type === 'name' && mine) { mine.name = cleanName(m.name); nameAll(); }
        if (m.type !== 'welcome') return;
        closeFilm();
        net = mine = { role: 'guest', link, duel: createGuest(link.send), rules: { ...DEFAULTS, ...m.rules }, name: cleanName(m.name) };
        link.tell({ type: 'name', name: myName });
        link.tell({ type: 'character', look: myLook });
        net.duel.heard = clock();
        joining = null;
        ME = 1;
        w = net.duel.w;
        bot = null;
        begin();
        status('You are in your friend’s match.');
        showNet();
      },
      onMessage(text) {
        if (!mine || net !== mine) return;
        for (const e of mine.duel.receive(text, clock(), mine.rules)) react(e);
        if (mine.duel.moved) prev[ME] = { ...prev[ME], eye: add(prev[ME].eye, mine.duel.moved) };
        else prev[ME] = snap(me());
      },
      onClose() {
        if (net === mine && mine) dropped('The connection to your friend ended.');
        else if (!mine) pause();
        showNet();
      },
    });
  } catch (e) { status(e.message); say('', 0); pause(); }
  $('start').disabled = connecting = false;
  showNet();
}
/** The other player is gone. The host goes back to the bot; the guest can try to join again. */
function dropped(text) {
  const was = net;
  net = null;
  was.link.close();
  if (was.role === 'guest') { joining = inviteCode; ME = 0; pause(); }
  newMatch();
  status(text);
  if (text) say(text.split('.')[0], 3);
  showNet();
}
function leave() {
  joining = null;
  room?.close();
  room = null;
  if (net) dropped('');
  joining = null;
  if (inviteCode) history.replaceState(null, '', location.pathname);
  status('');
  showNet();
}
$('invite').addEventListener('click', invite);
$('leave').addEventListener('click', leave);
$('link').addEventListener('focus', (e) => e.target.select());
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('link').value); $('copy').textContent = 'Copied'; } catch { $('link').focus(); $('copy').textContent = 'Press Ctrl+C'; }
  setTimeout(() => ($('copy').textContent = 'Copy link'), 2000);
});
addEventListener('pagehide', () => net?.link.close());
async function lock() {
  try { await canvas.requestPointerLock(); } catch { lockRefused(); }
}
function lockRefused() { if (playing) $('hint').textContent = 'Click the arena to capture the mouse, or hold and drag to look. P pauses.'; }
document.addEventListener('pointerlockerror', lockRefused);
canvas.addEventListener('click', (e) => { if (playing && !locked && e.pointerType !== 'touch') lock(); });
document.addEventListener('pointerlockchange', () => {
  const now = document.pointerLockElement === canvas;
  if (locked && !now && playing) pause();
  locked = now;
  if (now) $('hint').textContent = '';
});

const zooming = () => input.zoom() && me().weapon !== 'gate' && !me().dead;
/** Mouse wheel: in to first person, out to third and further back. */
function dolly(by) {
  const [near, far] = [1.5, 10];
  if (!third) { if (by > 0) { third = true; tune.behind = near; } }
  else if (by < 0 && tune.behind <= near) third = false;
  else tune.behind = Math.max(near, Math.min(far, Math.round(tune.behind * (by > 0 ? 1.25 : 0.8) * 2) / 2));
  save();
  showTuning();
}
let readied = false; // pressed ready since the last tick?
let nextGate = 0; // touch has one fire button, so there it places the two portals in turn
const input = createInput(canvas, { jump: $('jump'), fire: $('fire') }, {
  active: () => playing,
  onLook(dx, dy) {
    if (me().dead) return;
    const k = 0.0022 * tune.sens / (zooming() ? ZOOM : 1);
    look(me().s, -dx * k, -dy * k);
    look(prev[ME], -dx * k, -dy * k); // turn both snapshots so looking never waits for a tick
  },
  onWheel: dolly,
  onKey(code) {
    if (code === 'KeyV') third = !third;
    if (GUN_KEYS[code]) pick = GUN_KEYS[code];
    if (code === 'F1') readied = true;
    if (code === 'KeyP' || code === 'Escape') pause();
  },
});
// Full screen. Where the browser allows it, Esc is kept for the menu instead of also leaving full screen.
const root = document.documentElement;
async function toggleFull() {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    await root.requestFullscreen({ navigationUI: 'hide' });
    await navigator.keyboard?.lock?.(['Escape']);
  } catch (e) { console.warn('Full screen refused', e.message); }
}
document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
$('full').hidden = !document.fullscreenEnabled;
$('full').addEventListener('click', (e) => { e.currentTarget.blur(); toggleFull(); });
const go = (e) => { play(e); if (joining) join(); };
$('start').addEventListener('click', go);
$('pause').addEventListener('click', pause);
$('ready').addEventListener('click', () => (readied = true));
$('restart').addEventListener('click', () => { newMatch(); if (!net) $('start').textContent = 'Play'; });

// The ` key shows the extra settings in the menu, and hides them again. Some keyboards have that sign on another key.
addEventListener('keydown', (e) => {
  if (e.code !== 'Backquote' && !['`', '~'].includes(e.key)) return;
  if (e.repeat || playing || intro || film || listing || e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('#name, #link')) return;
  e.preventDefault();
  if (document.body.classList.toggle('extras')) $('look').scrollIntoView({ block: 'start' });
});

// Tuning
$('map').innerHTML = Object.entries(MAPS).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join('');
$('tuning').innerHTML = SLIDERS.map(([k, label, min, max, st]) => `<label for="t-${k}"${k in DEFAULTS ? ' class="rule"' : ''}>${label}<output id="o-${k}"></output><input type="range" id="t-${k}" min="${min}" max="${max}" step="${st}"></label>`).join('');
function showTuning() {
  for (const [k, , , , , unit, as = (v) => v] of SLIDERS) { $('t-' + k).value = tune[k]; $('o-' + k).textContent = as(tune[k]) + unit; }
  $('anywhere').checked = tune.jumpAnywhere;
  $('skill').value = tune.bot;
  $('map').value = tune.map;
  $('match-type').value = tune.match;
  const k = tune.match === 'time' ? 'minutes' : 'kills', [min, max] = LIMITS[k];
  Object.assign($('goal'), { min, max, value: tune[k] });
  $('goal-label').textContent = k === 'kills' ? 'Kills to win' : 'Match length';
  $('o-goal').textContent = k === 'kills' ? tune.kills : `${tune.minutes} min`;
}
function changed() { save(); showTuning(); if (net?.role === 'host') net.link.tell({ type: 'rules', rules: { ...tune } }); }
for (const [k] of SLIDERS) $('t-' + k).addEventListener('input', (e) => { tune[k] = +e.target.value; changed(); });
/** [ and ] try another split distance while you play. A guest plays by the host's. */
addEventListener('keydown', (e) => {
  const by = { BracketLeft: -1, BracketRight: 1 }[e.code];
  if (!by || !playing || film || e.ctrlKey || e.metaKey || e.altKey) return;
  if (net?.role === 'guest') { say('Your friend sets where rockets split', 2); return; }
  const [, , min, max, by5] = SLIDERS.find(([k]) => k === 'split');
  tune.split = Math.max(min, Math.min(max, tune.split + by * by5));
  changed();
  say(`Rockets split after ${tune.split} m, ${Math.round((tune.split / 75) * 100)}% of the arena’s length`, 2);
});
$('anywhere').addEventListener('change', (e) => { tune.jumpAnywhere = e.target.checked; changed(); });
$('skill').addEventListener('change', (e) => { tune.bot = e.target.value; changed(); newMatch(); });
$('name').value = myName;
$('name').addEventListener('input', (e) => {
  myName = cleanName(e.target.value);
  try { localStorage.setItem('duality-name', myName); } catch {}
  nameAll();
  net?.link.tell({ type: 'name', name: myName });
});
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
// Your character. The pictures wait for a quiet moment, so the game itself is ready first.
$('cast').innerHTML = [...CHARACTERS, ''].map((k) => `<label for="c-${k || 'random'}"><input type="radio" name="character" id="c-${k || 'random'}" value="${k}"${k === myLook ? ' checked' : ''}>${k ? '<img alt="" width="76" height="118">' : ''}<span>${k ? k[0].toUpperCase() + k.slice(1) : 'Random'}</span></label>`).join('');
$('cast').addEventListener('change', (e) => {
  myLook = e.target.value;
  try { localStorage.setItem('duality-character', myLook); } catch {}
  if (net?.role === 'guest') net.link.tell({ type: 'character', look: myLook }); // the host dresses everyone
  else dress(w, [myLook, net?.look]);
});
(window.requestIdleCallback ?? setTimeout)(() => {
  try { const shots = portraits(CHARACTERS, TEAM[0], 76, 118); document.querySelectorAll('#cast img').forEach((el, i) => (el.src = shots[i])); } catch (e) { console.warn('No character pictures', e); }
});
$('map').addEventListener('change', (e) => { tune.map = e.target.value; changed(); newMatch(); });
$('match-type').addEventListener('change', (e) => { tune.match = e.target.value; changed(); });
$('goal').addEventListener('input', (e) => { tune[tune.match === 'time' ? 'minutes' : 'kills'] = +e.target.value; changed(); });
$('reset').addEventListener('click', () => { const { bot, map, match, kills, minutes } = tune; Object.assign(tune, BASE, { bot, map, match, kills, minutes }); changed(); });
showTuning();
if (self !== top) $('friends').hidden = true; // pages shown inside another site can't make direct connections
showNet();

// HUD
$('guns').innerHTML = WEAPON_KEYS.map((k) => `<button class="gun" id="g-${k}" aria-label="${WEAPONS[k].name}"><kbd>${Object.keys(GUN_KEYS).find((c) => GUN_KEYS[c] === k).at(-1)}</kbd><span>${WEAPONS[k].name}</span><b></b></button>`).join('');
for (const k of WEAPON_KEYS) $('g-' + k).addEventListener('pointerdown', () => (pick = k));
// Compass: a strip of world directions, placed by where they lie from the way you face. Turned over on the roof,
// east really is to your left when you look north, and the strip shows that.
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], TICKS = Array.from({ length: 24 }, (_, i) => i * 15);
const bearing = (deg) => add(mul(NORTH, Math.cos((deg * Math.PI) / 180)), EAST, Math.sin((deg * Math.PI) / 180));
const headingOf = (d) => ((Math.atan2(dot(d, EAST), dot(d, NORTH)) * 180) / Math.PI + 360) % 360;
const pointOf = (deg, names = POINTS) => names[Math.round((deg / 360) * names.length) % names.length];
$('tape').innerHTML = TICKS.map((d) => `<i class="${d % 90 ? (d % 45 ? '' : 'half') : 'main'}">${d % 45 ? '' : POINTS[d / 45]}</i>`).join('');
const tape = [...$('tape').children];
function compass(s) {
  const right = cross(s.fwd, s.up), VIEW = 95;
  tape.forEach((el, i) => {
    const d = bearing(TICKS[i]), x = dot(d, right), y = dot(d, s.fwd), off = (Math.atan2(x, y) * 180) / Math.PI;
    const shown = Math.hypot(x, y) > 0.75 && Math.abs(off) < VIEW;
    el.style.opacity = shown ? 1 - (Math.abs(off) / VIEW) ** 6 : 0;
    el.style.transform = `translateX(${(off / VIEW) * 150}px) translateX(-50%)`;
  });
  const deg = Math.round(headingOf(s.fwd)) % 360;
  $('heading').textContent = Math.hypot(s.fwd[0], s.fwd[2]) < 0.35 ? (s.fwd[1] > 0 ? 'Facing up' : 'Facing down') : `${pointOf(deg)} ${deg}°`;
}
/** Which wall this is, by the side of the room it stands on: you face it by looking against its normal. */
const wallName = (n, [x, , z]) => Math.abs(x) < 7 && Math.abs(z) < 15 ? 'Center wall' : Math.hypot(Math.abs(x) - 24, z) < 8 ? 'Pillar' : `${pointOf(headingOf(mul(n, -1)), ['North', 'East', 'South', 'West'])} wall`;

// Each character has a voice of its own, by pitch.
const VOICE = { gridiron: 0.88, pugil: 0.95, cannonball: 0.82, slipstream: 1.04, centurion: 0.91 };
const cried = [];
/** Cry out by how much health is left. Rapid fire gets one cry in a while, unless it has just got worse. */
function cryOut(q, at, ear) {
  if (q.dead) return; // the death shout covers it
  const level = q.health >= 60 ? 0 : q.health >= CRITICAL ? 1 : 2, last = cried[q.id], now = clock();
  if (last && now - last.at < 0.7 && level <= last.level) return;
  cried[q.id] = { at: now, level };
  sound.voice(q.id, ['grunt', 'pain', 'cry'][level], at, ear, VOICE[q.look]);
}

const CRITICAL = 25; // below this much health, a red border shows
/** The shotgun's reload is heard after its latest shot, and snaps shut just as the gun is ready. */
const reloads = [];
function reloadSoon(who) {
  clearTimeout(reloads[who]);
  const match = w;
  reloads[who] = setTimeout(() => {
    const p = w.players[who], ear = me()?.s;
    if (w === match && p && ear && !p.dead && p.weapon === 'shotgun') sound.play('reload', who === ME ? null : eye(p.s), { eye: eye(ear), up: ear.up, fwd: ear.fwd });
  }, (WEAPONS.shotgun.reload - 0.54) * 1000);
}
let markFor = 0, redness = 0, burn = 0, newsFor = 0, warp = 0;
const say = (text, seconds = 2) => { $('news').textContent = text; newsFor = seconds; };

/** The announcer speaks, over quieter music. The music stays down from one number of the countdown to the next. */
const announce = (word) => { const length = sound.announce(word); if (length) music.duck(length + 0.5); };

function react(e) {
  const ear = { eye: eye(me().s), up: me().s.up, fwd: me().s.fwd }, mine = e.who === ME;
  const at = e.pos ?? (mine || e.who === undefined ? null : eye(w.players[e.who].s));
  if (e.type === 'start') { begin(); view.clear(); say('Warm up', 1.5); return; }
  if (e.type === 'go') { view.clear(); pick = null; announce('fight'); say('Fight!', 1.5); return; }
  if (e.type === 'sudden') { sound.play('sudden', null, ear); say('Level! Next kill wins', 3); return; }
  if (e.type === 'over') { announce(e.winner === ME ? 'win' : 'lose'); say('', 0); return; }
  if (e.type === 'spawn' || e.type === 'portal' || e.type === 'travel') prev[e.who] = snap(w.players[e.who]);
  view.show(e, w, { me: ME, third });
  const deep = e.ball ? 1.25 - e.ball * 0.14 : 1; // bigger plasma balls sound deeper and louder
  if (e.weapon === 'gate' && e.type === 'shot') {
    sound.play(e.ok ? 'gate' : 'dud', at, ear, 1, e.gate ? 0.9 : 1.08);
    if (mine && e.ok) nextGate = 1 - e.gate;
    if (mine && !e.ok) say('No room for a portal there', 1);
  } else if (e.type === 'shot') {
    sound.play(e.weapon, at, ear, e.ball ? 0.7 + e.ball * 0.15 : 1, deep);
    if (mine && e.ball === WEAPONS.plasma.balls.length) sound.play('recharge', null, ear);
    if (e.weapon === 'shotgun') reloadSoon(e.who);
  } else if (e.type === 'explode' && e.ball) sound.play('fizz', at, ear, 0.4 + e.ball * 0.2, deep);
  else if (e.type === 'split') sound.play('explode', at, ear, 0.45, 1.7);
  else if (e.type === 'explode' && isMissile(e)) sound.play('explode', at, ear, 0.3, 1.5);
  else if (e.type === 'bounce') sound.play('bounce', at, ear, Math.min(1, e.speed / 9));
  else if (e.type === 'warp') { for (const p of [e.from, e.pos]) sound.play('warp', p, ear); }
  else if (e.type === 'pickup') {
    sound.play(e.kind === 'health' ? 'health' : 'gun', at, ear);
    if (mine) say(e.kind === 'health' ? '+25 health' : WEAPONS[e.kind].name, 1.2);
  } else if (e.type === 'hurt') {
    cryOut(w.players[e.who], at, ear);
    if (mine) { redness = Math.min(1, redness + 0.25 + e.damage / 100); sound.play('hurt', null, ear); }
    else if (e.by === ME) { markFor = e.head ? 0.3 : 0.2; sound.play(e.head ? 'head' : 'hit', null, ear); }
  } else if (e.type === 'kill') {
    sound.play(mine ? 'death' : 'kill', null, ear);
    sound.voice(e.who, 'shout', mine ? null : at, ear, VOICE[w.players[e.who].look]);
    if (film) say(e.who === e.by ? `${w.players[e.who].name} blew themselves up` : `${w.players[e.by].name} fragged ${w.players[e.who].name}${e.head ? ' with a headshot' : ''}`);
    else say(e.who === e.by ? (mine ? 'You blew yourself up' : `${them()} went up in smoke`) : mine ? `${them()} fragged you` : `${e.head ? 'Headshot! ' : ''}You fragged ${them(false)}`);
  } else if (e.type === 'spawn') { if (mine) pick = null; sound.play('spawn', at, ear); }
  else if (e.type === 'portal' || e.type === 'travel') { if (mine) warp = 1; sound.play('portal', at, ear); }
  else if (e.type === 'land') sound.play('land', at, ear, mine ? 0.44 : 1, 0.8); // deeper than its recording, so it is heavier than a step
  else { if (mine && e.type === 'double') burn = 1; sound.play(e.type, at, ear); }
}

const safe = (t) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // names come from other people
/** The scoreboard, shown while Tab is held. Best score first. */
function board() {
  $('board').hidden = !input.scores();
  if (!input.scores()) return;
  const ping = net?.duel.ping;
  $('lag').hidden = !ping;
  $('board').caption.textContent = w.match ? goalText(w.match) : 'Scores';
  const rows = [...w.players].sort((a, b) => b.frags - a.frags || a.deaths - b.deaths);
  $('board').tBodies[0].innerHTML = rows.map((q) => `<tr${q.id === ME ? ' class="me"' : ''}><td>${safe(q.id === ME ? myName || 'You' : theirName())}</td><td>${q.frags}</td><td>${q.deaths}</td>${ping ? `<td>${q.id === ME ? '' : `${ping} ms`}</td>` : ''}</tr>`).join('');
}

const NUMBERS = [null, 'one', 'two', 'three', 'four', 'five'];
let counted = 0;
/** Where the match stands: who is ready, the countdown, the clock and the result. */
function matchHud() {
  const m = w.match, p = me(), foe = w.players[1 - ME], phase = m?.phase, touch = document.body.classList.contains('touch');
  const press = touch ? 'Tap Ready' : 'Press F1', waiting = phase === 'warmup' || phase === 'over', count = phase === 'countdown' ? Math.ceil(m.left) : 0;
  $('clock').textContent = phase !== 'live' ? '' : m.type === 'kills' ? `First to ${m.kills}` : m.sudden ? 'Next kill wins' : `${Math.floor(Math.ceil(m.left) / 60)}:${String(Math.ceil(m.left) % 60).padStart(2, '0')}`;
  $('clock').classList.toggle('late', phase === 'live' && m.type === 'time' && m.left <= 10);
  $('me-ready').hidden = !(m && phase !== 'live' && p.ready);
  $('foe-ready').hidden = !(m && phase !== 'live' && foe?.ready);
  $('ready').hidden = !m || phase === 'live';
  $('ready').textContent = p.ready ? 'Not ready' : 'Ready';
  $('match').hidden = !waiting;
  $('match').classList.toggle('done', phase === 'over' && m.left > 0); // then out of the way, in the corner
  if (waiting) {
    $('match-title').textContent = phase === 'warmup' ? 'Warm-up' : m.winner === ME ? 'You won' : `${them()} won`;
    $('match-score').textContent = phase === 'over' ? `${p.frags} – ${foe?.frags ?? 0}` : '';
    $('match-goal').textContent = `${phase === 'over' ? 'Next: ' : ''}${goalText(m)}`;
    $('match-ask').textContent = p.ready ? `You’re ready. Waiting for ${them(false)}` : phase === 'over' ? `${press} for a rematch` : `${press} when you’re ready`;
  }
  $('count').hidden = !count;
  $('count-n').textContent = count || '';
  $('count-ask').textContent = `${press} again to stop`;
  if (count && count !== counted) announce(NUMBERS[count]);
  if (counted && !count && phase !== 'live') sound.hush(); // somebody stopped the countdown
  counted = count;
  $('friend-goal').textContent = net?.role === 'guest' && m ? `Match type, set by your friend: ${goalText(m)}` : '';
  $('goal-when').textContent = net?.role !== 'guest' && phase === 'live' ? 'Changes count from the next match.' : '';
}

function hud(dt, cross) {
  matchHud();
  const p = me(), n = normal(p.s.pos);
  $('speed').textContent = len(p.s.vel).toFixed(1);
  $('surface').textContent = p.s.mode === 'flip' ? 'Flipping' : surfaceOf(n) === 'Wall' ? wallName(n, p.s.pos) : surfaceOf(n);
  compass(p.s);
  // Cross-section dial: the dot climbs from floor (bottom) round the wall to the roof (top).
  $('dot').setAttribute('transform', `translate(${Math.max(-21, Math.min(21, Math.hypot(n[0], n[2]) * 30))} ${n[1] * 13})`);
  $('health').textContent = p.health;
  $('bar').style.width = p.health + '%';
  $('vitals').classList.toggle('low', p.health < CRITICAL);
  $('edge').hidden = p.dead > 0 || p.health >= CRITICAL;
  for (const k of WEAPON_KEYS) {
    const el = $('g-' + k);
    el.className = `gun${p.owned[k] ? '' : ' none'}${p.owned[k] && !p.ammo[k] ? ' empty' : ''}${p.weapon === k ? ' on' : ''}`;
    el.lastChild.textContent = p.owned[k] ? (WEAPONS[k].endless ? '∞' : p.ammo[k]) : '–';
  }
  $('score').hidden = w.players.length < 2;
  board();
  $('mine').textContent = p.frags;
  $('theirs').textContent = w.players[1 - ME]?.frags ?? 0;
  const silent = net ? clock() - net.duel.heard : 0;
  if (silent > 1) say("Waiting for your friend’s connection", 0.2);
  $('ping').textContent = net?.duel.ping ? `${net.duel.ping} ms` : '';
  markFor -= dt; newsFor -= dt; redness = Math.max(0, redness - dt * 1.6); warp = Math.max(0, warp - dt * 3.5);
  burn = Math.max(0, burn - dt * 3.2);
  $('jet').style.opacity = third ? 0 : burn * (0.8 + Math.random() * 0.2);
  $('warp').style.opacity = warp;
  if (newsFor <= 0) $('news').textContent = p.dead ? 'Respawning' : '';
  $('mark').style.opacity = markFor > 0 ? 1 : 0;
  $('red').style.opacity = p.dead ? 0.8 : redness;
  $('balls').style.visibility = p.weapon === 'plasma' && !p.dead ? 'visible' : 'hidden';
  // Balls left to fire. While recharging, they fill up one by one.
  const { balls, recharge } = WEAPONS.plasma, spent = p.balls >= balls.length ? Math.ceil((p.rest / recharge) * balls.length) : p.balls;
  balls.forEach((_, i) => $('balls').children[i].classList.toggle('used', p.balls >= balls.length ? i >= balls.length - spent : i < spent));
  $('balls').classList.toggle('wait', p.balls >= balls.length);
  $('shells').style.visibility = p.weapon === 'shotgun' && !p.dead ? 'visible' : 'hidden';
  [...$('shells').children].forEach((el, i) => el.classList.toggle('used', i < p.barrels));
  $('gates').style.visibility = p.weapon === 'gate' && !p.dead ? 'visible' : 'hidden';
  p.gates.forEach((g, i) => $('gates').children[i].classList.toggle('set', !!g));
  $('cross').style.transform = `translate(${cross[0]}px, ${cross[1]}px)`;
  $('cross').style.visibility = p.dead ? 'hidden' : '';
}

// Every match that reaches its result is saved, by the computer that decides it, so a 1v1 is saved once.
let recorder = null;
function record(events) {
  if (events.some((e) => e.type === 'go')) {
    const { type, kills, minutes } = w.match;
    recorder = { w, rec: createRecorder(w, { mode: net ? 'duel' : 'bot', type, limit: type === 'kills' ? kills : minutes }) };
    return;
  }
  if (recorder?.w !== w) return;
  recorder.rec.tick(events);
  const over = events.find((e) => e.type === 'over');
  if (!over) return;
  const { meta, text } = recorder.rec.finish(over.winner);
  recorder = null;
  pack(text).then((data) => replays.keep(meta, data)).then(() => listing && list()).catch((e) => console.warn('Replay not kept', e));
}

function advance(dt) {
  bank = Math.min(bank + dt, 0.1);
  if (net && clock() - net.duel.heard > LOST_AFTER) dropped(net.role === 'host' ? 'Lost the connection to your friend. The same link still works if they want to come back.' : 'Lost the connection to your friend.');
  const guest = net?.role === 'guest' ? net.duel : null;
  guest?.pass(dt);
  if (entering) { entering = false; react({ type: 'spawn', who: ME }); }
  while (bank >= TICK) {
    prev = w.players.map(snap);
    const mine = { ...input.command(), alt: input.zoom(), weapon: pick, ready: readied };
    readied = false;
    if (mine.fire && nextGate && document.body.classList.contains('touch')) mine.alt = true;
    if (pick === me().weapon || !me().ammo[pick]) pick = null;
    const events = guest ? guest.step(mine, clock(), rules()) : net ? net.duel.step(mine, tune) : stepMatch(w, w.players.map((p) => (p.id === ME ? mine : bot(w, p, TICK))), TICK, tune);
    for (const e of events) react(e);
    if (!guest) record(events);
    bank -= TICK;
  }
  guest?.flush();
}
// Watching a replay. It takes the place of your match, which waits; during a 1v1 it is not offered.
const minutes = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function putOn(f) {
  held = { w, prev, ME, bank, entering, third };
  film = f;
  w = f.w; setMap(w.map); ME = 0; third = true; rolling = true; entering = false;
  fromHere();
  watchPlayer(0);
}
function openFilm(f, title) {
  putOn(f);
  document.body.classList.add('playing', 'watching');
  $('film-title').textContent = title;
  $('film-seek').max = f.length;
  startAudio();
  $('film-play').focus();
}
/** Forget what was still showing from the moment before. */
function fromHere() { view.clear(); prev = w.players.map(snap); redness = warp = burn = markFor = newsFor = 0; cried.length = 0; }
function watchPlayer(id) {
  ME = id;
  view.clear();
  $('myLabel').textContent = w.players[ME].name;
  $('themLabel').textContent = theirName();
  $('film-who').textContent = `Watching ${w.players[ME].name}`;
}
function closeFilm() {
  if (!film) return;
  film = null;
  ({ w, prev, ME, bank, entering, third } = held);
  setMap(w.map);
  held = null;
  document.body.classList.remove('playing', 'watching');
  view.clear();
  redness = warp = burn = newsFor = 0;
  nameAll();
  if (listing) $('replays-back').focus();
}
function seekFilm(t) { film.seek(t); fromHere(); }
function toggleFilm() { if (film.over) { seekFilm(0); rolling = true; } else rolling = !rolling; }
function filmBar() {
  if (document.activeElement !== $('film-seek') || rolling) $('film-seek').value = film.time;
  $('film-time').textContent = `${minutes(film.time)} / ${minutes(film.length)}`;
  $('film-play').textContent = film.over ? 'Play again' : rolling ? 'Pause' : 'Play';
  $('film-view').textContent = third ? 'First person' : 'Third person';
}
$('film-play').addEventListener('click', toggleFilm);
$('film-seek').addEventListener('input', (e) => seekFilm(+e.target.value));
$('film-pace').addEventListener('change', (e) => { pace = +e.target.value; e.target.blur(); });
$('film-who').addEventListener('click', () => watchPlayer((ME + 1) % w.players.length));
$('film-view').addEventListener('click', () => (third = !third));
$('film-close').addEventListener('click', closeFilm);
$('film').addEventListener('click', (e) => { if (film && e.detail && e.target.tagName === 'BUTTON') $('film-play').focus(); }); // so Space plays and pauses after a click
addEventListener('keydown', (e) => {
  if (!film || intro || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'SELECT' || (e.code === 'Space' && e.target.tagName === 'BUTTON')) return;
  const act = { Space: toggleFilm, ArrowLeft: () => seekFilm(film.time - 5), ArrowRight: () => seekFilm(film.time + 5), KeyV: () => (third = !third), KeyC: () => watchPlayer((ME + 1) % w.players.length), Escape: closeFilm }[e.code];
  if (!act) return;
  e.preventDefault();
  if (!e.repeat || e.code.startsWith('Arrow')) act();
});

// The list of replays, newest first.
let rows = [], run = 0;
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function rowFor(r) {
  const el = document.createElement('button'), line = (tag, text) => { const x = document.createElement(tag); x.textContent = text; el.append(x); return x; };
  const [a, b] = r.players, goal = goalText({ type: r.type, kills: r.goal, minutes: r.goal });
  line('strong', `${a.name} ${a.frags} – ${b.frags} ${b.name}`);
  line('span', `${goal}. Lasted ${minutes(r.seconds)}`);
  line('small', `${when.format(new Date(r.played_at))}${r.waiting ? '. Only in this browser so far' : ''}`);
  el.disabled = !!net;
  el.addEventListener('click', async () => {
    if (net || film) return;
    const mine = run;
    note('Loading the replay…');
    try {
      const f = openReplay(await unpack(await replays.load(r.id)));
      if (mine !== run || !listing || net || film) return;
      note('');
      openFilm(f, `${a.name} v ${b.name}`);
    } catch (e) { console.warn(e); if (mine === run) note(e.message.includes('another version') ? 'That replay was made by another version of the game. Reload the page and try again.' : 'That replay could not be played.'); }
  });
  const item = document.createElement('li');
  item.append(el);
  return item;
}
const note = (text) => { $('replays-note').textContent = text; };
/** Show the newest, or with `older` add the next ones. */
async function list(older = false) {
  const mine = ++run;
  if (!rows.length) note('Loading replays…');
  $('replays-more').disabled = true;
  const got = await replays.newest(older ? list.last : undefined);
  if (mine !== run) return;
  $('replays-more').disabled = false;
  if (!(older && got.failed)) {
    rows = older ? [...rows, ...got.rows.filter((r) => !rows.some((q) => q.id === r.id))].sort((a, b) => Date.parse(b.played_at) - Date.parse(a.played_at)) : got.rows;
    list.last = got.last;
    $('replays-list').replaceChildren(...rows.map(rowFor));
    $('replays-more').hidden = !got.more;
  }
  note(net ? 'You can watch replays once you leave your match.' : got.failed ? 'Could not reach the saved replays. Try again in a moment.' : rows.length ? '' : 'No replays yet. Every match you finish is saved here.');
}
function showReplays(on) {
  listing = on;
  document.body.classList.toggle('listing', on);
  if (!on) { run++; $('replays-open').focus(); return; }
  $('replays-back').focus();
  replays.send().then((left) => { if (listing && rows.some((r) => r.waiting) && !left) list(); });
  list();
}
$('replays-open').addEventListener('click', () => showReplays(true));
$('replays-back').addEventListener('click', () => showReplays(false));
$('replays-more').addEventListener('click', () => list(true));
replays.send(); // any left from last time

// The title screen: the latest replay plays over and over behind the logo, seen from the side of the arena, until a click brings up the menu.
const testing = new URLSearchParams(location.search).get('test');
let intro = testing === null || testing === 'title';
const REST = 2; // seconds on the last moment before starting over
let ended = 0;
/** Two bots fighting for as long as anyone watches, shown when there is no replay. Has what the title needs of a replay. */
function botShow() {
  const show = createGame(['Bot', 'Bot'], 1 + Math.floor(Math.random() * 1e6)), minds = show.players.map(() => createBot(nav(), 'hard'));
  return {
    w: show, length: 0, time: 0, over: false,
    advance(dt, tell) {
      const n = Math.ceil(dt / TICK);
      for (let i = 0; i < n; i++) for (const e of stepGame(show, show.players.map((p, k) => minds[k](show, p, dt / n)), dt / n)) tell(e);
    },
  };
}
function showIntro(f, title = '') {
  closeFilm();
  putOn(f);
  ended = 0;
  $('title-film').textContent = title;
  document.body.classList.add('rolling');
}
async function startIntro() {
  const slow = setTimeout(() => { if (intro && !film) showIntro(botShow()); }, 4000);
  const { rows: found } = await replays.newest();
  for (const r of found.slice(0, 5)) { // one made by another version can't be played, so try the next
    if (!intro) break;
    try {
      const f = openReplay(await unpack(await replays.load(r.id)));
      if (intro) showIntro(f, `Replay: ${f.w.players.map((p) => p.name).join(' v ')}`);
      break;
    } catch (e) { console.warn('Replay not shown', e); }
  }
  clearTimeout(slow);
  if (intro && !film) showIntro(botShow());
}
function runIntro(dt) {
  if (film.over) { if ((ended += dt) > REST) { ended = 0; seekFilm(0); } return; }
  film.advance(dt, react);
}
function endIntro() {
  intro = false;
  closeFilm();
  document.body.classList.remove('title', 'rolling');
}
function toMenu() {
  endIntro();
  startAudio(); // the first click, so the music may start
  $('start').focus();
}
$('title-play').addEventListener('click', (e) => { e.stopPropagation(); if (joining) { endIntro(); go(e); } else toMenu(); });
$('title-menu').addEventListener('click', (e) => { e.stopPropagation(); toMenu(); });
$('title').addEventListener('click', () => { if (!joining && !$('title-play').disabled) toMenu(); }); // anywhere will do, unless there is a choice
addEventListener('keydown', (e) => {
  if (!intro || e.repeat || !['Enter', 'Space'].includes(e.code) || e.target.tagName === 'BUTTON') return;
  e.preventDefault();
  $('title-play').click();
});
if (intro) startIntro(); else endIntro();

// An online match never stops for one player's menu.
const running = () => !film && (!!net || (playing && !connecting));
/** Heard as each foot comes down. Your own are quiet, so you can hear somebody coming. */
function footsteps(poses) { for (const id of view.steps) sound.play('step', id === ME ? null : poses[id].eye, poses[ME], id === ME ? 0.3 : 1); }
/** Which shots have a motor to hear: rockets, and one missile of each cluster. */
const roars = (r) => !r.ball && r.id < 2 * CLUSTER.ids;
let time = 0;
function draw(dt) {
  time += dt;
  if (film) {
    const poses = w.players.map(snap), moving = rolling || film.over ? dt * (film.over ? 1 : pace) : 0;
    sound.rockets(rolling && !film.over ? w.rockets.filter(roars) : [], poses[ME]);
    hud(moving, view.render(w, poses, time, moving, { me: ME, third, behind: tune.behind, fov: tune.fov, aside: intro }));
    footsteps(poses);
    filmBar();
    return;
  }
  const alpha = bank / TICK, poses = w.players.map((p, i) => blend(prev[i], snap(p), alpha));
  if (net?.role === 'guest') {
    poses[1 - ME] = snap(w.players[1 - ME]); // already smoothed
    poses[ME].eye = add(poses[ME].eye, net.duel.slip);
  }
  const mine = poses[ME];
  sound.rockets(running() ? w.rockets.filter(roars) : [], mine);
  hud(dt, view.render(w, poses, time, running() ? dt : 0, { me: ME, alpha, third, behind: tune.behind, fov: tune.fov, zoom: zooming(), split: rules().split }));
  footsteps(poses);
}
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (film && intro) runIntro(dt); else if (film) { if (rolling) film.advance(dt * pace, react); } else if (running()) advance(dt);
  if (!document.hidden) draw(dt);
}
function loop(now) { frame(now); requestAnimationFrame(loop); }
// Browsers stop drawing hidden tabs. A worker's timer keeps an online match going for the other player.
const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 16)'], { type: 'text/javascript' })));
ticker.onmessage = () => { if (document.hidden && net) frame(performance.now()); };
$('start').disabled = false;
$('start').textContent = joining ? 'Join your friend' : 'Play';
$('title-play').disabled = false;
$('title-play').textContent = joining ? 'Join your friend' : 'Click to play';
$('title-menu').hidden = !joining;
if (testing !== null) window.game = { react, get film() { return film; }, get w() { return w; }, get net() { return net; }, get ME() { return ME; }, sound, music, tick(n) { for (let i = 0; i < n; i++) advance(TICK); }, draw, sync() { prev = w.players.map(snap); }, set third(v) { third = v; }, get playing() { return playing; }, get intro() { return intro; } };
if (testing === null || testing === 'live' || testing === 'title') requestAnimationFrame(loop);
