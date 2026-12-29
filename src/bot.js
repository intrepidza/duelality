// A bot plays through the same commands as a person: it never touches the simulation directly.
import { add, mul, dot, len, cross, norm, flat } from './vec.js';
import { raycast } from './arena.js';
import { eye, feet, viewDir } from './sim.js';
import { canSee, centre, WEAPONS, MAX_HEALTH } from './game.js';

// react: seconds before shooting. error: aim wander in radians. turn: radians per second.
export const SKILLS = {
  easy: { react: 0.8, error: 0.1, turn: 3.5 },
  normal: { react: 0.45, error: 0.05, turn: 6 },
  hard: { react: 0.22, error: 0.022, turn: 10 },
};
const IDLE = { forward: 0, right: 0, jump: false, fire: false };
const REPLAN = 0.4;

export function createBot(nav, skill = 'normal', random = Math.random) {
  const k = SKILLS[skill];
  const fresh = () => ({ plan: 0, way: [], hunting: false, seen: 0, lost: 9, error: [0, 0], wander: [0, 0], retarget: 0, strafe: 1, strafeFor: 0, hop: 1 });
  let m = fresh();

  /** Weigh everything worth running to by how useful it is and how long it takes to reach. */
  function choose(w, me, foe) {
    const trips = nav.from(feet(me.s));
    const armed = ['rocket', 'sniper', 'grenade', 'shotgun', 'plasma'].some((g) => me.owned[g] && me.ammo[g]);
    const goals = w.pickups.filter((i) => i.wait < 1).map((i) => {
      if (i.kind === 'health') return [i.pos, ((MAX_HEALTH - me.health) / MAX_HEALTH) * 2.2];
      const gun = WEAPONS[i.kind];
      return [i.pos, me.owned[i.kind] ? 0.7 * (1 - me.ammo[i.kind] / gun.max) ** 3 : 1.4];
    });
    for (const d of w.drops) { // worth what a gun lying around is, or less if it is nearly empty
      const { max, pickup } = WEAPONS[d.kind], full = Math.min(1, d.ammo / pickup);
      if (d.left > 1) goals.push([d.pos, full * (me.owned[d.kind] ? 0.7 * (1 - me.ammo[d.kind] / max) ** 3 : 1.4)]);
    }
    if (foe) goals.push([feet(foe.s), armed ? 0.9 : 0.4]);
    const best = goals.map(([at, value]) => ({ at, score: value / (trips.time(at) + 0.8) })).sort((a, b) => b.score - a.score)[0];
    if (!best) return;
    m.way = trips.path(best.at);
    m.hunting = !!foe && best.at.every((v, i) => v === feet(foe.s)[i]);
  }

  function pickGun(me, dist) {
    const has = (g) => me.owned[g] && me.ammo[g];
    if (has('sniper') && dist > 20) return 'sniper';
    if (has('shotgun') && dist < 7) return 'shotgun';
    if (has('plasma') && me.balls < WEAPONS.plasma.balls.length && dist > 4 && dist < 20) return 'plasma'; // other guns while it recharges
    if (has('rocket') && dist > 4.5 && dist < 24) return 'rocket';
    if (has('grenade') && dist > 7 && dist < 15) return 'grenade';
    if (has('machine')) return 'machine';
    return ['sniper', 'rocket', 'grenade', 'shotgun', 'plasma'].find(has) ?? null;
  }

  return function think(w, me, dt) {
    if (me.dead) { m = fresh(); return IDLE; }
    const s = me.s, from = eye(s), right = cross(s.fwd, s.up);
    const foe = w.players.find((p) => p !== me && !p.dead);

    m.plan = w.events.some((e) => e.type === 'portal' && e.who === me.id) ? 0 : m.plan - dt;
    if (m.plan <= 0 && s.mode !== 'flip') { m.plan = REPLAN; choose(w, me, foe); }

    // Sight: in front of the bot, or anywhere for a moment after being shot or losing track.
    let visible = false, dist = Infinity;
    if (foe) {
      const to = add(centre(foe), from, -1);
      dist = len(to);
      const alert = m.lost < 1.5 || w.events.some((e) => e.type === 'hurt' && e.who === me.id);
      visible = (alert || dot(norm(to), viewDir(s)) > 0.1) && canSee(from, centre(foe));
    }
    m.lost = visible ? 0 : m.lost + dt;
    m.seen = visible ? m.seen + dt : 0;

    // Steering
    while (m.way.length > 1 && !m.way[0].gate && len(add(m.way[0].at, feet(s), -1)) < 1.8) m.way.shift();
    let go = m.way.length ? flat(add(m.way[0].at, feet(s), -1), s.up) : [0, 0, 0];
    go = len(go) > 0.2 ? norm(go) : [0, 0, 0];
    m.strafeFor -= dt;
    if (m.strafeFor <= 0) { m.strafeFor = 0.5 + random() * 0.9; m.strafe = random() < 0.5 ? -1 : 1; }
    let want = go;
    if (visible) {
      const close = m.hunting && dist < 12;
      want = add(close ? mul(s.fwd, dist < 6 ? -0.6 : 0.2) : go, right, m.strafe * (close ? 1 : 0.5));
    }
    want = len(want) > 0.05 ? norm(want) : want;
    m.hop -= dt;
    const jump = m.hop <= 0 && !m.way[0]?.gate;
    if (jump && s.mode === 'ground' && random() < 0.4) m.hop = 0.3; // then again in mid-air
    else if (jump) m.hop = visible ? 0.8 + random() * 1.5 : 2.5 + random() * 4;

    // Aim
    const weapon = visible ? pickGun(me, dist) : null;
    let aim = go;
    if (visible) {
      let at = centre(foe);
      if (me.weapon === 'rocket' || me.weapon === 'plasma') {
        const low = me.weapon === 'rocket' && foe.s.mode === 'ground'; // rockets go for the feet, to splash
        const lead = add(low ? add(foe.s.pos, foe.s.up, 0.25) : at, foe.s.vel, (dist / WEAPONS[me.weapon].speed) * 0.85);
        if (canSee(from, lead)) at = lead;
      } else if (me.weapon === 'grenade') {
        const { speed, lob } = WEAPONS.grenade, time = dist / speed;
        at = add(add(foe.s.pos, foe.s.vel, time * 0.7), s.up, 11 * time * time - lob * time); // aim over them to allow for the drop
      }
      aim = norm(add(at, from, -1));
    }
    m.retarget -= dt;
    if (m.retarget <= 0) { m.retarget = 0.25 + random() * 0.3; m.wander = [0, 1].map(() => (random() + random() - 1) * 1.6 * k.error); }
    m.error = m.error.map((e, i) => e + (m.wander[i] - e) * Math.min(1, 6 * dt));
    let yaw = 0, pitch = 0, off = 9;
    if (len(aim) > 0.5) {
      const err = visible ? m.error : [0, 0];
      const dy = Math.atan2(-dot(aim, right), dot(aim, s.fwd)) + err[0];
      const dp = Math.asin(Math.max(-1, Math.min(1, dot(aim, s.up)))) - s.pitch + err[1];
      const turn = (a) => Math.max(-k.turn * dt, Math.min(k.turn * dt, a * Math.min(1, 14 * dt)));
      yaw = turn(dy); pitch = turn(dp);
      off = Math.hypot(dy * Math.cos(s.pitch), dp);
    }

    const tolerance = { machine: 0.1, rocket: 0.08, grenade: 0.1, sniper: 0.02, shotgun: 0.12, plasma: 0.08 }[me.weapon];
    const safe = !WEAPONS[me.weapon].splash || raycast(from, viewDir(s)) > (me.weapon === 'grenade' ? 7 : 4);
    return {
      forward: dot(want, s.fwd), right: dot(want, right), jump, yaw, pitch, weapon,
      fire: visible && m.seen > k.react && off < tolerance && safe,
    };
  };
}
