// The three flights and their state machine: Ring Run threads eight rings, Gentle Landing puts
// the plane on the island runway, Parcel Dash drops five parcels on the bay's boats. One screen at
// a time (title, brief, fly, pause, done, crash, complete), one score for the whole dawn run.
import { FLIGHT, MISSIONS, SCORES } from './config.js';
import { RINGS, PARCEL_TARGETS, SPAWNS, RUNWAY, heightAt } from './world.js';
import { createPlane, servicePlane, stepPlane, NO_INPUT } from './physics.js';

export const SCREENS = {
  title: 'title',
  brief: 'brief',
  fly: 'fly',
  pause: 'pause',
  done: 'done',
  crash: 'crash',
  complete: 'complete',
};

/** A fresh game: at the title, on the first flight, nothing scored. */
export function createGame() {
  const game = {
    screen: SCREENS.title,
    mission: 0,
    score: 0,
    missionScore: 0,
    time: 0,
    ringsPassed: 0,
    ringS: null,
    prev: { x: 0, z: 0, alt: 0 },
    plane: createPlane(SPAWNS.rings),
    parcels: [],
    targets: PARCEL_TARGETS.map((t) => ({ ...t, hit: false })),
    hits: 0,
    drops: 0,
    message: 'WELCOME TO THE ARCHIPELAGO',
    messageTime: 3,
    popups: [],
    camera: 'chase',
    shot: null,
    seed: 1,
    timeOfDay: 0,
    landingInfo: null,
  };
  return game;
}

/** Start flight `index` from scratch: fresh plane, ring course, parcels and timer. */
export function startMission(game, index) {
  const mission = MISSIONS[index];
  game.mission = index;
  game.missionScore = 0;
  game.time = 0;
  game.ringsPassed = 0;
  game.ringS = null;
  game.parcels = [];
  game.targets = PARCEL_TARGETS.map((t) => ({ ...t, hit: false }));
  game.hits = 0;
  game.drops = 0;
  game.landingInfo = null;
  const spawn = SPAWNS[mission.id];
  game.plane = createPlane(spawn);
  game.plane.heading = spawn.heading;
  game.prev = { x: spawn.x, z: spawn.z, alt: spawn.alt };
  game.message = mission.objective;
  game.messageTime = 4;
  game.screen = SCREENS.brief;
}

/** Enter/advance from the current screen. Returns the new screen. */
export function advance(game) {
  if (game.screen === SCREENS.title) {
    startMission(game, 0);
  } else if (game.screen === SCREENS.brief) {
    game.screen = SCREENS.fly;
  } else if (game.screen === SCREENS.done) {
    if (game.mission + 1 < MISSIONS.length) startMission(game, game.mission + 1);
    else game.screen = SCREENS.complete;
  } else if (game.screen === SCREENS.crash) {
    startMission(game, game.mission);
  } else if (game.screen === SCREENS.complete) {
    game.screen = SCREENS.title;
    game.score = 0;
    game.mission = 0;
  }
  return game.screen;
}

/** Restart the current flight (R), keeping the score earned before it. */
export function restartMission(game) {
  startMission(game, game.mission);
  game.screen = SCREENS.fly;
}

function popup(game, text, color) {
  game.popups.push({ text, color: color ?? '#ffd47a', life: 1.8 });
  if (game.popups.length > 4) game.popups.shift();
}

function finishMission(game, extra) {
  const mission = MISSIONS[game.mission];
  const timeBonus = Math.max(0, Math.round((mission.par - game.time) * 2));
  game.missionScore += timeBonus + (extra ?? 0);
  game.score += game.missionScore;
  game.screen = SCREENS.done;
  game.message = `${mission.name} COMPLETE`;
  game.messageTime = 5;
}

/** Thread the next ring when the plane crosses its plane inside its radius. */
function checkRing(game) {
  if (game.ringsPassed >= RINGS.length) return;
  const plane = game.plane;
  const ring = RINGS[game.ringsPassed];
  const nx = Math.sin(ring.heading);
  const nz = Math.cos(ring.heading);
  const s = (plane.x - ring.x) * nx + (plane.z - ring.z) * nz;
  if (game.ringS !== null && game.ringS < 0 && s >= 0) {
    const t = game.ringS / (game.ringS - s);
    const cx = game.prev.x + (plane.x - game.prev.x) * t;
    const cz = game.prev.z + (plane.z - game.prev.z) * t;
    const ca = game.prev.alt + (plane.alt - game.prev.alt) * t;
    const lateral = (cx - ring.x) * nz - (cz - ring.z) * nx;
    const vertical = ca - ring.y;
    if (Math.hypot(lateral, vertical) < ring.r * 1.25) {
      game.ringsPassed += 1;
      game.ringS = null;
      const bonus = Math.round(SCORES.ring + SCORES.ringBonus * (1 - Math.hypot(lateral, vertical) / (ring.r * 1.25)));
      game.missionScore += bonus;
      popup(game, `+${bonus} RING`, '#ffd47a');
      game.message = game.ringsPassed >= RINGS.length ? 'COURSE COMPLETE' : `RING ${game.ringsPassed + 1} AHEAD`;
      game.messageTime = 2;
      if (game.ringsPassed >= RINGS.length) finishMission(game, 0);
      return;
    }
    game.message = 'MISSED THE RING';
    game.messageTime = 1.5;
  }
  game.ringS = s;
}

/** Release a parcel over the nearest target not yet served. */
function dropParcel(game) {
  const plane = game.plane;
  let target = null;
  let best = Infinity;
  for (const t of game.targets) {
    if (t.hit) continue;
    const d = Math.hypot(t.x - plane.x, t.z - plane.z);
    if (d < best) {
      best = d;
      target = t;
    }
  }
  if (target === null) return;
  game.drops += 1;
  game.parcels.push({ x: plane.x, z: plane.z, alt: plane.alt - 2, vy: -2, target, t: 0 });
  game.message = `PARCEL AWAY · ${Math.round(best)} m TO ${target.name}`;
  game.messageTime = 2;
}

function updateParcels(game, dt) {
  for (const p of game.parcels) {
    p.t += dt;
    p.vy -= FLIGHT.gravity * dt;
    p.alt += p.vy * dt;
    const ground = Math.max(heightAt(p.x, p.z), 0);
    if (p.alt > ground) continue;
    p.done = true;
    const tx = p.target.boat.x;
    const tz = p.target.boat.z;
    const dist = Math.hypot(tx - p.x, tz - p.z);
    if (dist < SCORES.parcelMaxDist * 0.6 && !p.target.hit) {
      const near = Math.max(0, 1 - dist / SCORES.parcelMaxDist);
      const points = Math.round(SCORES.parcelBase + SCORES.parcelNear * near);
      p.target.hit = true;
      game.hits += 1;
      game.missionScore += points;
      popup(game, `+${points} PARCEL`, '#8dffb0');
      game.message = dist < 30 ? 'DEAD ON TARGET' : 'PARCEL DELIVERED';
      game.messageTime = 2;
      if (game.hits >= MISSIONS[2].count) finishMission(game, 0);
    } else {
      popup(game, 'MISSED', '#ff7a6a');
      game.message = 'MISSED THE MARK · TRY AGAIN';
      game.messageTime = 2;
    }
  }
  game.parcels = game.parcels.filter((p) => !p.done);
}

/**
 * One step of the active flight. `input` is the input layer's frame ({bank, pitch, throttle,
 * brake, drop, dropPressed}). Returns the physics event string.
 */
export function updateGame(game, dt, input) {
  game.messageTime = Math.max(0, game.messageTime - dt);
  for (const p of game.popups) p.life -= dt;
  game.popups = game.popups.filter((p) => p.life > 0);
  if (game.screen !== SCREENS.fly) return '';
  game.time += dt;
  game.prev = { x: game.plane.x, z: game.plane.z, alt: game.plane.alt };
  const event = stepPlane(game.plane, dt, input);
  if (event === 'crash') {
    game.screen = SCREENS.crash;
    game.message = game.plane.crashReason;
    game.messageTime = 6;
    return event;
  }
  if (event === 'water') {
    game.message = 'TAIL IN THE WATER · HULL DAMAGED';
    game.messageTime = 2;
  } else if (event === 'touch') {
    game.message = 'HEAVY TOUCHDOWN · HULL DAMAGED';
    game.messageTime = 2;
  }
  const mission = MISSIONS[game.mission];
  if (mission.id === 'rings') {
    checkRing(game);
  } else if (mission.id === 'landing') {
    if (event === 'landed') {
      const soft = game.plane.speed < 62 ? SCORES.landingSoft : 0;
      game.landingInfo = { speed: Math.round(game.plane.speed), soft: soft > 0 };
      game.missionScore += SCORES.landing + soft;
      popup(game, `+${SCORES.landing + soft} LANDED`, '#8dffb0');
      game.message = soft > 0 ? 'BUTTER · PERFECT TOUCHDOWN' : 'DOWN SAFELY';
      game.messageTime = 4;
      finishMission(game, 0);
      servicePlane(game.plane);
    }
  } else if (mission.id === 'parcels') {
    if (input.dropPressed) dropParcel(game);
    updateParcels(game, dt);
  }
  return event;
}

/** The runway's approach data for the HUD: distance to the threshold and alignment. */
export function approachInfo(game) {
  const plane = game.plane;
  const dz = RUNWAY.threshold - plane.z;
  const dx = plane.x - RUNWAY.x;
  const dist = Math.hypot(dx, dz);
  const diff = Math.atan2(Math.sin(plane.heading - RUNWAY.heading), Math.cos(plane.heading - RUNWAY.heading));
  return { dist, offset: dx, aligned: Math.abs(diff) < FLIGHT.landingAlign, headingErr: diff };
}

/** The mission's progress line for the HUD: "RINGS 3/8", "RUNWAY 420 m", "PARCELS 2/5". */
export function progressText(game) {
  const mission = MISSIONS[game.mission];
  if (mission.id === 'rings') return `RINGS ${Math.min(game.ringsPassed + (game.screen === SCREENS.done ? 0 : 1), mission.count)}/${mission.count}`;
  if (mission.id === 'landing') {
    const info = approachInfo(game);
    return `RUNWAY ${Math.round(info.dist)} m`;
  }
  return `PARCELS ${game.hits}/${mission.count}`;
}
