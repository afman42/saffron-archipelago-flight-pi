// The deterministic archipelago behind Saffron Archipelago: islands, their heights and biomes, the
// town, the runway, the ring course, the parcel targets, clouds, boats and birds. Nothing here
// touches the DOM; every position is a function of fixed constants and the seed, so two runs of the
// same scene are the same scene.
import { SEED } from './config.js';

// ---------------------------------------------------------------- deterministic noise

/** A stable 0..1 hash of an integer lattice point. */
export function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(SEED, 69069);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Smooth value noise over the world at a given feature size. */
export function noise(x, z, scale) {
  const xf = x / scale;
  const zf = z / scale;
  const ix = Math.floor(xf);
  const iz = Math.floor(zf);
  const tx = smooth(xf - ix);
  const tz = smooth(zf - iz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * tz;
}

// ---------------------------------------------------------------- the islands

// Each island is a dome of its own height, roughened by noise, with an optional snowy summit.
export const ISLANDS = [
  { x: -120, z: 1000, r: 560, h: 120, rough: 210, steep: 1.5, kind: 'home' },
  { x: 950, z: 1500, r: 620, h: 110, rough: 260, steep: 1.7, kind: 'town' },
  { x: -1400, z: 1750, r: 760, h: 300, rough: 200, steep: 1.3, snowy: true, peak: 230, kind: 'peak' },
  { x: 430, z: 2350, r: 470, h: 170, rough: 180, steep: 1.6, kind: 'green' },
  { x: -760, z: 520, r: 300, h: 66, rough: 150, steep: 1.8, kind: 'green' },
  { x: 520, z: 640, r: 240, h: 52, rough: 130, steep: 1.9, kind: 'green' },
  { x: 1850, z: 950, r: 520, h: 150, rough: 220, steep: 1.6, kind: 'green' },
  { x: -1900, z: 900, r: 420, h: 210, rough: 170, steep: 1.5, kind: 'green' },
  { x: 1500, z: 2150, r: 380, h: 120, rough: 160, steep: 1.7, kind: 'green' },
  { x: -500, z: 2900, r: 540, h: 240, rough: 190, steep: 1.4, kind: 'peak' },
];

// The home island's runway: a flat strip along z, its threshold at the south end.
export const RUNWAY = {
  x: -120,
  z: 820,
  y: 32,
  len: 300,
  w: 30,
  heading: 0, // north
  threshold: 670, // z of the south (approach) end
  end: 970,
};

/** The terrain height after the runway's plateau is blended in. */
function flattenRunway(x, z, h) {
  const dx = Math.max(0, Math.abs(x - RUNWAY.x) - RUNWAY.w / 2 - 24);
  const dz = Math.max(0, Math.abs(z - RUNWAY.z) - RUNWAY.len / 2 - 24);
  const d = Math.hypot(dx, dz);
  if (d > 230) return h;
  const t = 1 - d / 230;
  return h + (RUNWAY.y - h) * t * t;
}

/** The terrain height at a world point: sea floor below zero, island domes above. */
export function heightAt(x, z) {
  let h = -18;
  for (let i = 0; i < ISLANDS.length; i += 1) {
    const isle = ISLANDS[i];
    const d = Math.hypot(x - isle.x, z - isle.z) / isle.r;
    if (d >= 1) continue;
    const t = 1 - d;
    let peak = Math.pow(t, isle.steep) * isle.h;
    peak *= 0.62 + 0.38 * noise(x, z, isle.rough);
    if (isle.snowy) peak += Math.pow(t, 2.3) * isle.peak * (0.7 + 0.3 * noise(x + 900, z - 400, 160));
    if (peak > h) h = peak;
  }
  // A gentle swell in the open sea, and a soft shelf around every shore.
  const swell = Math.sin(x * 0.013 + z * 0.007) * 1.6 + Math.sin(z * 0.021 - x * 0.005) * 1.1;
  h += swell;
  return flattenRunway(x, z, h);
}

/** The biome of a point: sea, shallow, beach, field, pine, rock or snow. */
export function biomeAt(x, z, h = heightAt(x, z), slope = 0) {
  if (h < 0.4) return 'sea';
  if (h < 7) return 'shallow';
  if (h < 15) return 'beach';
  if (slope > 0.75) return h > 230 ? 'snow' : 'rock';
  if (h < 205) return 'field';
  if (h < 255) return 'pine';
  if (h < 330) return 'rock';
  return 'snow';
}

/** Which patchwork field a field point is: 0 grassA, 1 grassB, 2 saffron. */
export function fieldPatch(x, z) {
  const n = noise(x + 300, z - 700, 120) * 0.7 + noise(x, z, 46) * 0.3;
  if (n > 0.62) return 2;
  return n > 0.42 ? 1 : 0;
}

// ---------------------------------------------------------------- the town

// Houses are kept only where the town island is low and gentle: a cluster of roofs around its bay.
export const TOWN_HOUSES = (() => {
  const houses = [];
  for (let gx = -8; gx <= 8; gx += 1) {
    for (let gz = -8; gz <= 8; gz += 1) {
      const x = 950 + gx * 44 + hash2(gx, gz) * 24;
      const z = 1500 + gz * 44 + hash2(gz + 40, gx - 20) * 24;
      const d = Math.hypot(x - 950, z - 1500) / 620;
      if (d > 0.72) continue;
      const h = heightAt(x, z);
      if (h < 16 || h > 96) continue;
      if (hash2(gx * 7, gz * 13) < 0.28) continue;
      houses.push({
        x,
        z,
        y: h,
        w: 9 + hash2(gx, gz + 3) * 7,
        d: 8 + hash2(gx + 5, gz) * 6,
        h: 5 + hash2(gx + 9, gz + 2) * 5,
        roof: hash2(gx + 1, gz + 7),
        window: hash2(gx + 3, gz + 11),
      });
    }
  }
  return houses;
})();

export const LIGHTHOUSE = { x: 470, z: 1170 };

// ---------------------------------------------------------------- the ring course

// The eight rings of the mail run, each a vertical circle the plane must thread. The course weaves
// between the town island and the snowy peaks so every turn has something to look at.
const RING_SPOTS = [
  [0, 340, 128],
  [150, 620, 122],
  [420, 860, 118],
  [760, 1120, 112],
  [980, 1420, 108],
  [620, 1700, 116],
  [-40, 1760, 122],
  [-520, 1470, 128],
];

export const RINGS = RING_SPOTS.map(([x, z, y], i) => {
  const next = RING_SPOTS[(i + 1) % RING_SPOTS.length];
  const prev = RING_SPOTS[(i + RING_SPOTS.length - 1) % RING_SPOTS.length];
  const heading = Math.atan2(next[0] - x, next[1] - z);
  const from = Math.atan2(x - prev[0], z - prev[1]);
  return { i, x, y, z, r: 26, heading, from };
});

// ---------------------------------------------------------------- parcels and boats

// The boats of the bay, each a parcel target in the third flight. Slow drift, steady wake.
export const BOATS = [
  { x: 210, z: 1240, heading: 0.5, speed: 1.4, phase: 0.2 },
  { x: 520, z: 1330, heading: -0.8, speed: 1.1, phase: 1.7 },
  { x: -180, z: 1360, heading: 1.9, speed: 1.6, phase: 3.1 },
  { x: 360, z: 1520, heading: 2.6, speed: 1.2, phase: 4.4 },
  { x: 80, z: 1580, heading: -1.4, speed: 1.5, phase: 5.2 },
];

export const PARCEL_TARGETS = BOATS.map((b, i) => ({ i, x: b.x, z: b.z, boat: b, name: `ISLE ${i + 1}` }));

// ---------------------------------------------------------------- clouds and birds

export const CLOUDS = (() => {
  const clouds = [];
  for (let i = 0; i < 18; i += 1) {
    clouds.push({
      x: -2400 + hash2(i, 3) * 4800,
      y: 210 + hash2(i, 7) * 220,
      z: 300 + hash2(i, 11) * 3200,
      r: 90 + hash2(i, 13) * 170,
      squash: 0.4 + hash2(i, 17) * 0.25,
      alpha: 0.26 + hash2(i, 19) * 0.26,
    });
  }
  return clouds;
})();

export const BIRDS = (() => {
  const birds = [];
  for (let i = 0; i < 12; i += 1) {
    birds.push({
      x: 600 + (hash2(i, 23) - 0.5) * 1400,
      z: 1100 + (hash2(i, 29) - 0.5) * 1200,
      y: 80 + hash2(i, 31) * 90,
      phase: hash2(i, 37) * 6.28,
      scale: 0.7 + hash2(i, 41) * 0.8,
    });
  }
  return birds;
})();

// ---------------------------------------------------------------- spawn points

/** Where each flight begins: on the ring course, on final approach, or over the bay. */
export const SPAWNS = {
  rings: { x: 0, z: 120, alt: 130, heading: 0, speed: 96 },
  landing: { x: RUNWAY.x, z: 470, alt: 82, heading: 0, speed: 76 },
  parcels: { x: 150, z: 980, alt: 140, heading: 0.2, speed: 92 },
};

/** The horizontal distance from a point to the runway's centre line, and its z position. */
export function runwayOffset(x, z) {
  return { dx: x - RUNWAY.x, dz: z - RUNWAY.z };
}
