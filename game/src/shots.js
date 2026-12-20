// The deterministic screenshot scenes behind ?shot=cover|cockpit|ring|parcel. Each one sets the
// plane, the camera, the mission state and the palette variant for one composed frame, then the
// normal render loop keeps drawing it (with living clouds, beacons and light) so the headless
// screenshot captures a real render of the game's own code, never an edited image.
import { LOOK, SHOT_NAMES } from './config.js';
import { SCREENS, createGame, startMission } from './missions.js';
import { RINGS, RUNWAY, PARCEL_TARGETS } from './world.js';

/** Whether a query string names a shot scene. */
export function shotFromQuery(query) {
  const name = query.get('shot');
  return SHOT_NAMES.includes(name) ? name : null;
}

function place(game, { x, z, alt, heading, speed, throttle = 0.6, bank = 0, pitch = 0 }) {
  const p = game.plane;
  p.x = x;
  p.z = z;
  p.alt = alt;
  p.heading = heading;
  p.speed = speed;
  p.throttle = throttle;
  p.bank = bank;
  p.pitch = pitch;
  p.vy = 0;
  p.fuel = 82;
  p.hull = 91;
  game.prev = { x, z, alt };
  game.ringS = null;
}

/**
 * Stage one scene on `game`: mission, plane pose, progress, messages and palette. `seed` shifts
 * only the animation clock's phase, so a given query always frames the same scene.
 */
export function stageShot(name, seed, game) {
  game.shot = name;
  game.seed = seed;
  game.screen = SCREENS.fly;
  game.camera = 'chase';
  game.popups = [];
  game.parcels = [];
  game.targets = PARCEL_TARGETS.map((t) => ({ ...t, hit: false }));
  game.hits = 0;
  game.score = 0;
  game.missionScore = 0;
  game.time = 0;
  LOOK.dusk = 0;
  if (name === 'cover') {
    game.mission = 0;
    game.ringsPassed = 3; // the fourth ring is next, so the banner reads RINGS 4/8
    const ring = RINGS[3];
    const back = 260;
    place(game, {
      x: ring.x - Math.sin(ring.from) * back,
      z: ring.z - Math.cos(ring.from) * back,
      alt: ring.y + 8,
      heading: ring.from,
      speed: 104,
      throttle: 0.7,
      bank: 0.14,
      pitch: 0.01,
    });
    game.time = 61;
    game.missionScore = 750;
    game.message = 'RING 4 AHEAD · FOLLOW THE BEACON';
    game.messageTime = 3;
    return game;
  }
  if (name === 'cockpit') {
    game.mission = 1;
    game.camera = 'cockpit';
    place(game, { x: RUNWAY.x, z: 560, alt: 46, heading: 0, speed: 62, throttle: 0.34, bank: 0, pitch: -0.02 });
    game.plane.gearDown = true;
    game.time = 63;
    game.message = 'GEAR DOWN · CLEARED TO LAND';
    game.messageTime = 2.5;
    return game;
  }
  if (name === 'ring') {
    game.mission = 0;
    game.ringsPassed = 3;
    const ring = RINGS[3];
    const back = 168;
    place(game, {
      x: ring.x - Math.sin(ring.heading) * back,
      z: ring.z - Math.cos(ring.heading) * back,
      alt: ring.y - 2,
      heading: ring.heading,
      speed: 112,
      throttle: 0.86,
      bank: -0.12,
      pitch: 0.03,
    });
    game.time = 88;
    game.missionScore = 750;
    game.popups = [{ text: '+250 RING', color: '#ffd47a', life: 1.6 }];
    game.message = 'RING 4 CLEARED · NEXT BEACON LIT';
    game.messageTime = 3;
    return game;
  }
  // parcel: dusk-leaning, a crate falling toward a lit target boat
  game.mission = 2;
  LOOK.dusk = 0.7;
  const target = game.targets[2];
  target.hit = false;
  game.targets[0].hit = true;
  game.targets[1].hit = true;
  game.hits = 2;
  place(game, {
    x: target.x + 30,
    z: target.z - 130,
    alt: 74,
    heading: Math.atan2(-30, 130),
    speed: 78,
    throttle: 0.45,
    bank: 0.16,
    pitch: -0.02,
  });
  game.parcels = [{ x: target.x, z: target.z, alt: 38, vy: -7, target, t: 0.8 }];
  game.time = 112;
  game.missionScore = 650;
  game.popups = [{ text: '+250 PARCEL', color: '#8dffb0', life: 1.5 }];
  game.message = 'PARCEL AWAY · RETICLE ON ISLE 3';
  game.messageTime = 3;
  return game;
}

/** A fresh game already staged as a shot (handy for a quick check in the console). */
export function shotGame(name, seed = 1) {
  const game = createGame();
  startMission(game, name === 'cockpit' ? 1 : name === 'parcel' ? 2 : 0);
  return stageShot(name, seed, game);
}
