// The match around the fighting: warm-up, everyone ready, countdown, the match itself and its result. No rendering or
// input. Runs on the computer that decides (the host, or yours against the bot); a guest is sent w.match.
import { stepGame, freshStart } from './game.js';

export const TYPES = { kills: 'First to a number of kills', time: 'Most kills in a set time' };
/** What a new player starts with, and how far each can be set. */
export const MATCH = { match: 'kills', kills: 10, minutes: 5 };
export const LIMITS = { kills: [1, 50], minutes: [1, 30] };
/** A typed or received name, made safe to show: one line, no invisible characters, at most 20 long. */
export const cleanName = (v) => [...String(v ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 20).join('').trim();
const COUNTDOWN = 5, SHOW_RESULT = 4; // seconds. Everyone stands still while the result shows

export const goalText = (m) => (m.type === 'kills' ? `First to ${m.kills} ${m.kills === 1 ? 'kill' : 'kills'}` : `Most kills in ${m.minutes} ${m.minutes === 1 ? 'minute' : 'minutes'}`);

/**
 * phase: warmup (nothing counts) | countdown | live | over. left: seconds to the end of the countdown, the match on
 * time, or the pause on the result. winner: a player's id. sudden: time ran out level, so the next kill wins.
 */
export const createMatch = () => ({ phase: 'warmup', left: 0, type: MATCH.match, kills: MATCH.kills, minutes: MATCH.minutes, sudden: false, winner: null, final: null });

/** The one player ahead of all others, if there is one. */
function leader(players) {
  const [a, b] = [...players].sort((x, y) => y.frags - x.frags);
  return b && a.frags === b.frags ? null : a;
}

/** Advance one tick. A command with `ready` set switches that player between ready and not. */
export function stepMatch(w, cmds, dt, tune) {
  const m = w.match;
  if (!m) return stepGame(w, cmds, dt, tune);
  const events = stepGame(w, cmds, dt, tune), playing = m.phase === 'live';
  if (!playing) {
    // Warm-up kills don't count, and a finished match keeps its score.
    w.players.forEach((p, i) => { [p.frags, p.deaths] = m.final?.[i] ?? [0, 0]; });
    if (m.phase !== 'countdown') Object.assign(m, { type: tune.match ?? MATCH.match, kills: tune.kills ?? MATCH.kills, minutes: tune.minutes ?? MATCH.minutes });
    for (const p of w.players) {
      if (p.bot) p.ready = true;
      else for (const c of [cmds[p.id] ?? []].flat()) if (c.ready) p.ready = !p.ready;
    }
    const all = w.players.every((p) => p.ready);
    if (m.phase === 'over') m.left = Math.max(0, m.left - dt);
    if (m.phase === 'countdown') {
      m.left -= dt;
      if (!all) Object.assign(m, { phase: m.final ? 'over' : 'warmup', left: 0 });
      else if (m.left <= 0) {
        Object.assign(m, { phase: 'live', left: m.type === 'time' ? m.minutes * 60 : 0, sudden: false, winner: null, final: null });
        events.push({ type: 'go' });
        freshStart(w);
        for (const p of w.players) p.ready = false;
      }
    } else if (all && !m.left) Object.assign(m, { phase: 'countdown', left: COUNTDOWN });
    return events;
  }
  const first = leader(w.players);
  let won = null;
  if (m.type === 'kills') { if (first?.frags >= m.kills) won = first; }
  else {
    m.left = Math.max(0, m.left - dt);
    if (!m.left) { if (first) won = first; else if (!m.sudden) { m.sudden = true; events.push({ type: 'sudden' }); } }
  }
  if (won) {
    Object.assign(m, { phase: 'over', left: SHOW_RESULT, winner: won.id, final: w.players.map((p) => [p.frags, p.deaths]) });
    events.push({ type: 'over', winner: won.id });
  }
  return events;
}
