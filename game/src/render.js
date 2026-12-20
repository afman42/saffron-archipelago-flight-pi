// The pseudo-3D painter: a dawn sky, a projected grid of terrain quads shaded by biome and slope,
// the sea, the runway and its lights, the town, the lighthouse, boats, golden rings with their
// beacons, falling parcels, and the mail plane itself in chase or cockpit view. Everything is
// canvas 2D; the projection is one perspective divide, rotated into the camera's heading and roll.
import { VIEW, PALETTE, CAMERA, LOOK } from './config.js';
import {
  heightAt, biomeAt, fieldPatch, hash2, ISLANDS, RUNWAY, TOWN_HOUSES, LIGHTHOUSE,
  RINGS, BOATS, BIRDS, CLOUDS,
} from './world.js';

const W = VIEW.w;
const H = VIEW.h;
const CX = W / 2;
const CY = H / 2;
const TAU = Math.PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

// Colours as [r, g, b] so the terrain can shade them per quad without parsing hex every time.
const C = {
  seaDeep: [13, 63, 78],
  seaMid: [17, 90, 104],
  seaLight: [28, 125, 131],
  spark: [143, 216, 207],
  sand: [217, 184, 120],
  sandWet: [185, 154, 99],
  grassA: [77, 124, 58],
  grassB: [109, 148, 64],
  saffron: [201, 150, 63],
  pine: [44, 74, 48],
  rock: [107, 101, 96],
  rockDark: [75, 71, 68],
  snow: [238, 242, 239],
  haze: [224, 168, 120],
  hazeDusk: [196, 118, 110],
};

const rgb = (c, shade = 1, alpha = 1) => {
  const r = clamp(Math.round(c[0] * shade), 0, 255);
  const g = clamp(Math.round(c[1] * shade), 0, 255);
  const b = clamp(Math.round(c[2] * shade), 0, 255);
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
};

const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---------------------------------------------------------------- camera and projection

/** The camera for this frame: behind and above the plane in chase view, at the pilot's eye in cockpit. */
function cameraOf(game) {
  const p = game.plane;
  const cockpit = game.camera === 'cockpit';
  const cfg = cockpit ? CAMERA.cockpit : CAMERA.chase;
  const fx = Math.sin(p.heading);
  const fz = Math.cos(p.heading);
  return {
    x: p.x - fx * cfg.dist,
    y: p.alt + cfg.height,
    z: p.z - fz * cfg.dist,
    heading: p.heading,
    pitch: cfg.pitch + p.pitch * (cockpit ? 0.8 : 0.4),
    roll: -p.bank * (cockpit ? 0.8 : CAMERA.chase.rollFollow),
    f: CAMERA.f,
  };
}

/**
 * A function from world (x, y, z) to screen {x, y, s, depth}, or null when the point is behind the
 * camera. s is the perspective scale in pixels per metre at that depth.
 */
function makeProjector(cam) {
  const ch = Math.cos(cam.heading);
  const sh = Math.sin(cam.heading);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const cr = Math.cos(cam.roll);
  const sr = Math.sin(cam.roll);
  return (x, y, z) => {
    const dx = x - cam.x;
    const dy = y - cam.y;
    const dz = z - cam.z;
    const rx = dx * ch - dz * sh;
    const rz = dx * sh + dz * ch;
    const depth = rz * cp - dy * sp;
    if (depth < CAMERA.near) return null;
    const up = dy * cp + rz * sp;
    const s = cam.f / depth;
    const sx = CX + rx * s;
    const sy = CY - up * s;
    const px = sx - CX;
    const py = sy - CY;
    return {
      x: CX + px * cr - py * sr,
      y: CY + px * sr + py * cr,
      s,
      depth,
    };
  };
}

/** Where the horizon sits on screen for a camera, before roll. */
const horizonY = (cam) => CY - cam.f * Math.tan(cam.pitch);

// ---------------------------------------------------------------- sky, sun, clouds

function drawSky(ctx, cam, project, time, dusk) {
  const top = dusk > 0.5 ? '#0d1030' : PALETTE.skyTop;
  const mid = dusk > 0.5 ? '#3a2a5c' : PALETTE.skyMid;
  const warm = dusk > 0.5 ? '#8e4a66' : PALETTE.skyWarm;
  const low = dusk > 0.5 ? '#f08a5a' : PALETTE.skyHorizon;
  const hy = horizonY(cam);
  const gradient = ctx.createLinearGradient(0, 0, 0, hy + 90);
  gradient.addColorStop(0, top);
  gradient.addColorStop(0.45, mid);
  gradient.addColorStop(0.78, warm);
  gradient.addColorStop(1, low); ctx.fillStyle = gradient; ctx.fillRect(0, 0, W, H);
  // Distant island silhouettes sit on the horizon line, hazed into the sky.
  ctx.save();
  for (const isle of ISLANDS) {
    const dx = isle.x - cam.x;
    const dz = isle.z - cam.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 250) continue;
    const rel = Math.atan2(dx, dz) - cam.heading;
    const wrapped = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(wrapped) > 1.15) continue;
    const x = CX + cam.f * Math.tan(wrapped) * 0.96;
    const width = clamp((isle.r * 2 * cam.f) / dist, 12, 620);
    const height = clamp((isle.h * cam.f) / dist * 0.6, 4, 70);
    ctx.fillStyle = dusk > 0.5 ? 'rgba(60, 40, 70, 0.55)' : 'rgba(90, 80, 120, 0.45)'; ctx.beginPath();
    ctx.ellipse(x, hy + 2, width / 2, height, 0, Math.PI, TAU); ctx.fill();
  }
  ctx.restore();
  // The low sun: a warm disc with a wide glow, placed by its bearing against the camera heading.
  const sunBearing = 1.15; // radians, east-north-east
  const rel = sunBearing - cam.heading;
  const wrapped = Math.atan2(Math.sin(rel), Math.cos(rel));
  if (Math.abs(wrapped) < 1.2) {
    const sx = CX + cam.f * Math.tan(wrapped);
    const sy = hy - 24;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 190);
    glow.addColorStop(0, 'rgba(255, 226, 160, 0.85)');
    glow.addColorStop(0.25, 'rgba(255, 190, 110, 0.42)');
    glow.addColorStop(1, 'rgba(255, 150, 80, 0)'); ctx.fillStyle = glow;
    ctx.fillRect(sx - 200, sy - 200, 400, 400); ctx.fillStyle = dusk > 0.5 ? '#ffb070' : PALETTE.sun;
    ctx.beginPath(); ctx.arc(sx, sy, 26, 0, TAU); ctx.fill();
  }
  // Layered soft clouds, lit from the sun's side.
  for (const cloud of CLOUDS) {
    const pt = project(cloud.x, cloud.y, cloud.z);
    if (pt === null || pt.depth < 120) continue;
    const rx = cloud.r * pt.s;
    if (rx < 3) continue;
    const ry = rx * cloud.squash; ctx.save(); ctx.globalAlpha = cloud.alpha * (dusk > 0.5 ? 0.8 : 1);
    for (let k = 0; k < 3; k += 1) {
      const off = (k - 1) * rx * 0.45;
      const g = ctx.createRadialGradient(pt.x + off, pt.y - ry * 0.2, 1, pt.x + off, pt.y, rx * 0.7);
      g.addColorStop(0, dusk > 0.5 ? 'rgba(255, 190, 150, 0.9)' : 'rgba(255, 236, 214, 0.9)');
      g.addColorStop(1, dusk > 0.5 ? 'rgba(150, 90, 120, 0)' : 'rgba(200, 170, 190, 0)'); ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(pt.x + off, pt.y, rx * 0.72, ry, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  // The sea's haze just under the horizon, so the far terrain edge meets the sky cleanly.
  const haze = ctx.createLinearGradient(0, hy - 6, 0, hy + 70);
  haze.addColorStop(0, dusk > 0.5 ? 'rgba(200, 120, 110, 0.85)' : 'rgba(224, 168, 120, 0.9)');
  haze.addColorStop(1, dusk > 0.5 ? 'rgba(40, 30, 60, 0.1)' : 'rgba(80, 120, 120, 0.1)'); ctx.fillStyle = haze;
  ctx.fillRect(0, hy - 6, W, 76);
}

// ---------------------------------------------------------------- terrain

const ROWS = 30;
const COLS = 36;
const NEAR = 32;
const FAR = 1900;

/** Row distances, far to near: a geometric ladder so near rows get the screen they need. */
const rowDist = (i) => NEAR * Math.pow(FAR / NEAR, 1 - i / ROWS);

/** A terrain point's colour as [r, g, b], before distance haze. */
function terrainColor(x, z, h, slope) {
  const biome = biomeAt(x, z, h, slope);
  let base;
  if (biome === 'sea') {
    base = mix(C.seaDeep, C.seaMid, clamp((h + 18) / 18, 0, 1));
    if (hash2(Math.floor(x / 70), Math.floor(z / 70)) > 0.8) base = mix(base, C.spark, 0.2);
  } else if (biome === 'shallow') {
    base = mix(C.seaLight, C.spark, 0.2);
  } else if (biome === 'beach') {
    base = h < 10 ? C.sandWet : C.sand;
  } else if (biome === 'field') {
    const patch = fieldPatch(x, z);
    base = patch === 2 ? C.saffron : patch === 1 ? C.grassB : C.grassA;
    const n = hash2(Math.floor(x / 30), Math.floor(z / 30));
    base = mix(base, n > 0.5 ? C.grassB : C.grassA, 0.25);
  } else if (biome === 'pine') {
    base = C.pine;
  } else if (biome === 'rock') {
    base = h > 240 ? mix(C.rock, C.rockDark, 0.4) : C.rock;
  } else {
    base = C.snow;
  }
  const shade = 1 - clamp(slope * 0.22, 0, 0.34) + clamp(h / 900, 0, 0.16);
  return [base[0] * shade, base[1] * shade, base[2] * shade];
}

/** Soft cloud shadow over a ground point: the darkest under the nearest cloud, fading to none.
 * The clouds drift with time, so their shadows slide over the sea and the islands. */
function cloudShade(x, z, time) {
  let shade = 0;
  for (const cloud of CLOUDS) {
    const d = Math.hypot(x - (cloud.x + time * 7), z - (cloud.z + time * 2.5));
    const r = cloud.r * 1.15;
    if (d >= r) continue;
    const t = 1 - d / r;
    shade = Math.max(shade, t * t * (3 - 2 * t) * 0.55);
  }
  return shade;
}

/** The ground: a grid of quads ahead of the camera, far rows first, each flat-shaded. */
function drawTerrain(ctx, cam, project, dusk, time) {
  const fx = Math.sin(cam.heading);
  const fz = Math.cos(cam.heading);
  const rx = Math.cos(cam.heading);
  const rz = -Math.sin(cam.heading);
  const haze = dusk > 0.5 ? C.hazeDusk : C.haze;
  const point = (d, lat) => [cam.x + fx * d + rx * lat, cam.z + fz * d + rz * lat];
  for (let i = 0; i < ROWS; i += 1) {
    const dFar = rowDist(i);
    const dNear = rowDist(i + 1);
    const halfFar = (CX / cam.f) * dFar * 1.2;
    const halfNear = (CX / cam.f) * dNear * 1.2;
    const hazeT = clamp((dFar - 160) / 1750, 0, 0.8);
    for (let j = 0; j < COLS; j += 1) {
      const t0 = j / COLS;
      const t1 = (j + 1) / COLS;
      const [x1, z1] = point(dFar, (t0 - 0.5) * 2 * halfFar); // far left
      const [x2, z2] = point(dFar, (t1 - 0.5) * 2 * halfFar); // far right
      const [x3, z3] = point(dNear, (t1 - 0.5) * 2 * halfNear); // near right
      const [x4, z4] = point(dNear, (t0 - 0.5) * 2 * halfNear); // near left
      const h1 = heightAt(x1, z1);
      const h2 = heightAt(x2, z2);
      const h3 = heightAt(x3, z3);
      const h4 = heightAt(x4, z4);
      const p1 = project(x1, h1, z1);
      const p2 = project(x2, h2, z2);
      const p3 = project(x3, h3, z3);
      const p4 = project(x4, h4, z4);
      if (p1 === null || p2 === null || p3 === null || p4 === null) continue;
      const minX = Math.min(p1.x, p2.x, p3.x, p4.x);
      const maxX = Math.max(p1.x, p2.x, p3.x, p4.x);
      if (maxX < -30 || minX > W + 30) continue;
      const cxw = (x1 + x3) / 2;
      const czw = (z1 + z3) / 2;
      const avgH = (h1 + h2 + h3 + h4) / 4;
      const cell = Math.hypot(x1 - x3, z1 - z3) || 1;
      const slope = Math.max(Math.abs(h1 - h3), Math.abs(h2 - h4)) / cell;
      let col = mix(terrainColor(cxw, czw, avgH, slope), haze, hazeT);
      const shade = cloudShade(cxw, czw, time) * (1 - dusk * 0.5);
      if (shade > 0.01) col = mix(col, [24, 38, 52], shade * 0.5);
      const style = rgb(col); ctx.fillStyle = style; ctx.strokeStyle = style; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y); ctx.closePath(); ctx.fill(); ctx.stroke();
      // Sparkle bands on the open water: a thin lit edge every few cells.
      if (avgH < -2 && hash2(Math.floor(cxw / 55), Math.floor(czw / 55)) > 0.72) {
        ctx.strokeStyle = 'rgba(170, 226, 214, 0.22)'; ctx.beginPath(); ctx.moveTo(p4.x, p4.y);
        ctx.lineTo(p3.x, p3.y); ctx.stroke();
      }
      // Sun glints: warm dashes on the water, brightest along the sun's bearing, shimmering.
      if (avgH < -2) {
        const toCell = Math.atan2(cxw - cam.x, czw - cam.z);
        const facing = Math.max(0, Math.cos(toCell - 1.15));
        const g = hash2(Math.floor(cxw / 38 + time * 1.1), Math.floor(czw / 38 - time * 0.5));
        if (g > 0.9 - facing * 0.32) {
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          const len = (5 + facing * 12) * clamp(p1.s / 3, 0.4, 1.8);
          ctx.strokeStyle = `rgba(255, 238, 198, ${0.22 + facing * 0.4})`;
          ctx.lineWidth = 1.3;
          ctx.beginPath(); ctx.moveTo(mx - len, my); ctx.lineTo(mx + len, my); ctx.stroke();
        }
      }
    }
  }
}

// ---------------------------------------------------------------- runway and buildings

/** Fill a polygon from projected points. */
function poly(ctx, pts) {
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath();
}

/** One world-space box: its front wall, a side wall and its roof, projected. */
function drawBox(ctx, project, x, y, z, w, h, d, wall, roof) {
  const front = [
    project(x - w / 2, y, z - d / 2), project(x + w / 2, y, z - d / 2),
    project(x + w / 2, y + h, z - d / 2), project(x - w / 2, y + h, z - d / 2),
  ];
  const side = [
    project(x + w / 2, y, z - d / 2), project(x + w / 2, y, z + d / 2),
    project(x + w / 2, y + h, z + d / 2), project(x + w / 2, y + h, z - d / 2),
  ];
  const top = [
    project(x - w / 2, y + h, z - d / 2), project(x + w / 2, y + h, z - d / 2),
    project(x + w / 2, y + h, z + d / 2), project(x - w / 2, y + h, z + d / 2),
  ];
  if (front.every(Boolean)) {
    poly(ctx, front); ctx.fillStyle = wall; ctx.fill();
  }
  if (side.every(Boolean)) {
    poly(ctx, side); ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fill();
  }
  if (top.every(Boolean)) {
    poly(ctx, top); ctx.fillStyle = roof; ctx.fill();
  }
}

/** The runway strip, threshold bars, centreline, edge lights, PAPI, windsock, hangar and tower. */
function drawRunway(ctx, project, time) {
  const y = RUNWAY.y + 0.35;
  const half = RUNWAY.w / 2;
  const corners = [
    project(RUNWAY.x - half, y, RUNWAY.threshold),
    project(RUNWAY.x + half, y, RUNWAY.threshold),
    project(RUNWAY.x + half, y, RUNWAY.end),
    project(RUNWAY.x - half, y, RUNWAY.end),
  ];
  if (corners.every(Boolean)) {
    poly(ctx, corners); ctx.fillStyle = '#2b2f33'; ctx.fill(); ctx.strokeStyle = 'rgba(232, 228, 216, 0.5)';
    ctx.lineWidth = 1.4; ctx.stroke();
  }
  // Threshold bars: eight white blocks across the approach end.
  for (let k = 0; k < 8; k += 1) {
    const x0 = RUNWAY.x - half + 3 + k * 3.5;
    const bar = [
      project(x0, y + 0.2, RUNWAY.threshold + 8),
      project(x0 + 2.2, y + 0.2, RUNWAY.threshold + 8),
      project(x0 + 2.2, y + 0.2, RUNWAY.threshold + 22),
      project(x0, y + 0.2, RUNWAY.threshold + 22),
    ];
    if (!bar.every(Boolean)) continue;
    poly(ctx, bar); ctx.fillStyle = '#e8e4d8'; ctx.fill();
  }
  // Centreline dashes.
  for (let z = RUNWAY.threshold + 34; z < RUNWAY.end - 10; z += 26) {
    const dash = [
      project(RUNWAY.x - 0.7, y + 0.2, z),
      project(RUNWAY.x + 0.7, y + 0.2, z),
      project(RUNWAY.x + 0.7, y + 0.2, z + 12),
      project(RUNWAY.x - 0.7, y + 0.2, z + 12),
    ];
    if (!dash.every(Boolean)) continue;
    poly(ctx, dash); ctx.fillStyle = 'rgba(232, 228, 216, 0.85)'; ctx.fill();
  }
  // Edge lights: glowing dots down both sides, amber and white alternating.
  for (let z = RUNWAY.threshold; z <= RUNWAY.end; z += 24) {
    for (const side of [-1, 1]) {
      const pt = project(RUNWAY.x + side * (half + 1.2), y + 1.2, z);
      if (pt === null) continue;
      const r = clamp(pt.s * 1.6, 0.8, 4.5);
      const warm = Math.round(z / 24) % 2 === 0;
      ctx.fillStyle = warm ? 'rgba(255, 196, 94, 0.42)' : 'rgba(220, 240, 255, 0.42)'; ctx.beginPath();
      ctx.arc(pt.x, pt.y, r * 3.2, 0, TAU); ctx.fill(); ctx.fillStyle = warm ? '#ffd47a' : '#e8f6ff';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, r * 1.15, 0, TAU); ctx.fill();
    }
  }
  // PAPI: four lights beside the threshold, red below the glide path, white above.
  for (let k = 0; k < 4; k += 1) {
    const pt = project(RUNWAY.x - half - 5, y + 2, RUNWAY.threshold + 14 + k * 6);
    if (pt === null) continue;
    const r = clamp(pt.s * 1.4, 0.7, 3.6); ctx.fillStyle = k < 2 ? '#ff6a5a' : '#f4f7ff'; ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, TAU); ctx.fill();
  }
  // Windsock on a pole.
  const pole = project(RUNWAY.x + half + 7, y, RUNWAY.threshold + 20);
  if (pole !== null) {
    const top = project(RUNWAY.x + half + 7, y + 7, RUNWAY.threshold + 20);
    if (top !== null) {
      ctx.strokeStyle = '#cfd8dd'; ctx.lineWidth = clamp(pole.s * 0.25, 1, 2.5); ctx.beginPath();
      ctx.moveTo(pole.x, pole.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      const wobble = Math.sin(time * 2.2) * 0.15;
      const len = clamp(top.s * 5, 4, 26); ctx.fillStyle = '#e8843c'; ctx.beginPath(); ctx.moveTo(top.x, top.y);
      ctx.lineTo(top.x + len * Math.cos(wobble), top.y - len * 0.18 + Math.sin(wobble) * 2);
      ctx.lineTo(top.x + len * Math.cos(wobble), top.y - len * 0.18 + Math.sin(wobble) * 2 + len * 0.35);
      ctx.lineTo(top.x, top.y + len * 0.35); ctx.closePath(); ctx.fill();
    }
  }
  // A small hangar and the control tower beside the strip.
  drawBox(ctx, project, RUNWAY.x - 52, RUNWAY.y, RUNWAY.z - 40, 28, 9, 18, '#cfc4aa', '#8e6c50');
  drawBox(ctx, project, RUNWAY.x + 40, RUNWAY.y, RUNWAY.z - 58, 8, 15, 8, '#ddd6c4', '#7c5a44');
  drawBox(ctx, project, RUNWAY.x + 40, RUNWAY.y + 15, RUNWAY.z - 58, 10, 4, 10, 'rgba(150, 220, 255, 0.9)', '#5c6a70');
}

// ---------------------------------------------------------------- town, lighthouse, boats, birds

function drawHouse(ctx, project, house, time) {
  const p = project(house.x, house.y, house.z);
  if (p === null) return;
  const w = Math.max(1.4, house.w * p.s);
  const h = Math.max(1.2, house.h * p.s);
  const roofH = h * 0.65; ctx.fillStyle = 'rgba(226, 210, 180, 0.96)'; ctx.fillRect(p.x - w / 2, p.y - h, w, h);
  ctx.fillStyle = house.roof > 0.5 ? '#a8553e' : '#8a4636'; ctx.beginPath();
  ctx.moveTo(p.x - w * 0.68, p.y - h); ctx.lineTo(p.x, p.y - h - roofH); ctx.lineTo(p.x + w * 0.68, p.y - h);
  ctx.closePath(); ctx.fill();
  if (w > 2.6 && house.window > 0.35) {
    const flick = 0.7 + 0.3 * Math.sin(time * 2.1 + house.x * 0.1);
    ctx.fillStyle = `rgba(255, 196, 96, ${flick})`;
    ctx.fillRect(p.x - w * 0.18, p.y - h * 0.68, Math.max(1, w * 0.3), Math.max(1, h * 0.38));
  }
}

function drawLighthouse(ctx, project, time) {
  const ground = Math.max(heightAt(LIGHTHOUSE.x, LIGHTHOUSE.z), 0);
  const base = project(LIGHTHOUSE.x, ground, LIGHTHOUSE.z);
  const top = project(LIGHTHOUSE.x, ground + 24, LIGHTHOUSE.z);
  if (base === null || top === null) return;
  const s = base.s;
  const bw = clamp(7 * s, 1.5, 16);
  const tw = bw * 0.55; ctx.fillStyle = '#e8e4da'; ctx.beginPath(); ctx.moveTo(base.x - bw, base.y);
  ctx.lineTo(top.x - tw, top.y); ctx.lineTo(top.x + tw, top.y); ctx.lineTo(base.x + bw, base.y);
  ctx.closePath(); ctx.fill();
  // red bands
  ctx.fillStyle = '#b8483c';
  for (let k = 0; k < 3; k += 1) {
    const t0 = 0.18 + k * 0.24;
    const t1 = t0 + 0.1;
    const y0 = lerp(base.y, top.y, t0);
    const y1 = lerp(base.y, top.y, t1);
    const w0 = lerp(bw, tw, t0);
    const w1 = lerp(bw, tw, t1); ctx.beginPath(); ctx.moveTo(base.x - w0, y0); ctx.lineTo(base.x + w0, y0);
    ctx.lineTo(base.x + w1, y1); ctx.lineTo(base.x - w1, y1); ctx.closePath(); ctx.fill();
  }
  // lamp room and glow
  const lampY = top.y - 4;
  const glow = ctx.createRadialGradient(top.x, lampY, 1, top.x, lampY, clamp(60 * s, 10, 90));
  glow.addColorStop(0, 'rgba(255, 230, 150, 0.9)');
  glow.addColorStop(1, 'rgba(255, 210, 110, 0)'); ctx.fillStyle = glow;
  ctx.fillRect(top.x - 90, lampY - 90, 180, 180); ctx.fillStyle = '#ffe6a0'; ctx.beginPath();
  ctx.arc(top.x, lampY, clamp(3 * s, 1.2, 5), 0, TAU); ctx.fill();
  // rotating beam: two soft wedges sweeping with time
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 2; k += 1) {
    const angle = time * 0.9 + k * Math.PI;
    const len = 200;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * 26;
    const beam = ctx.createLinearGradient(top.x, lampY, top.x + dx, lampY + dy);
    beam.addColorStop(0, 'rgba(255, 230, 160, 0.35)');
    beam.addColorStop(1, 'rgba(255, 230, 160, 0)'); ctx.fillStyle = beam; ctx.beginPath();
    ctx.moveTo(top.x, lampY); ctx.lineTo(top.x + dx, lampY + dy - 10); ctx.lineTo(top.x + dx, lampY + dy + 10);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawBoat(ctx, project, boat, time, marked) {
  const bob = Math.sin(time * 1.3 + boat.phase) * 0.4;
  const p = project(boat.x, 0.6 + bob, boat.z);
  if (p === null) return;
  const s = p.s;
  if (s < 0.05) return;
  // wake: three fading streaks trailing behind the hull
  ctx.strokeStyle = 'rgba(220, 245, 240, 0.35)';
  for (let k = 0; k < 3; k += 1) {
    ctx.lineWidth = clamp(s * 0.5, 0.5, 2); ctx.beginPath(); ctx.moveTo(p.x - (4 + k * 7) * s, p.y + 2 * s + k);
    ctx.lineTo(p.x - (18 + k * 14) * s, p.y + (5 + k * 3) * s); ctx.stroke();
  }
  // hull, mast and sail
  ctx.fillStyle = '#5a3d2b'; ctx.beginPath();
  ctx.ellipse(p.x, p.y, clamp(6 * s, 2, 22), clamp(2 * s, 1, 7), 0, 0, TAU); ctx.fill();
  const mast = clamp(12 * s, 4, 40); ctx.strokeStyle = '#d8c8a8'; ctx.lineWidth = 1; ctx.beginPath();
  ctx.moveTo(p.x, p.y - 2); ctx.lineTo(p.x, p.y - mast); ctx.stroke();
  ctx.fillStyle = 'rgba(244, 236, 214, 0.92)'; ctx.beginPath(); ctx.moveTo(p.x, p.y - mast);
  ctx.lineTo(p.x + mast * 0.55, p.y - mast * 0.25); ctx.lineTo(p.x, p.y - mast * 0.15); ctx.closePath();
  ctx.fill();
  if (marked) {
    const pulse = 1 + Math.sin(time * 5) * 0.12; ctx.strokeStyle = 'rgba(255, 210, 110, 0.9)';
    ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(p.x, p.y + 3, 12 * s * pulse, 4 * s * pulse, 0, 0, TAU);
    ctx.stroke();
  }
}

function drawBirds(ctx, project, time) {
  ctx.strokeStyle = 'rgba(30, 36, 44, 0.75)'; ctx.lineWidth = 1.2;
  for (const bird of BIRDS) {
    const p = project(bird.x, bird.y, bird.z);
    if (p === null || p.depth > 900) continue;
    const flap = Math.sin(time * 4 + bird.phase) * 3;
    const s = clamp(bird.scale * p.s * 8, 1, 7); ctx.beginPath(); ctx.moveTo(p.x - s, p.y);
    ctx.quadraticCurveTo(p.x - s * 0.4, p.y - s * 0.7 - flap, p.x, p.y);
    ctx.quadraticCurveTo(p.x + s * 0.4, p.y - s * 0.7 - flap, p.x + s, p.y); ctx.stroke();
  }
}

// ---------------------------------------------------------------- rings, beacons, parcels

/** How much a ring's circle foreshortens: its plane's normal against the camera heading. */
const ringSquash = (ring, cam) => Math.max(0.12, Math.abs(Math.cos(ring.heading - cam.heading)));

function drawRing(ctx, project, cam, ring, time, isNext) {
  const p = project(ring.x, ring.y, ring.z);
  if (p === null) return;
  const R = ring.r * p.s;
  if (R < 2) return;
  const squash = ringSquash(ring, cam);
  const pulse = isNext ? 1 + Math.sin(time * 4) * 0.05 : 1; ctx.save(); ctx.translate(p.x, p.y);
  ctx.scale(squash, 1); ctx.strokeStyle = 'rgba(255, 200, 80, 0.16)'; ctx.lineWidth = R * 0.45; ctx.beginPath();
  ctx.arc(0, 0, R * pulse, 0, TAU); ctx.stroke();
  ctx.strokeStyle = isNext ? '#ffd76a' : 'rgba(255, 207, 92, 0.8)'; ctx.lineWidth = Math.max(1.6, R * 0.08);
  ctx.beginPath(); ctx.arc(0, 0, R * pulse, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 246, 204, 0.85)'; ctx.lineWidth = Math.max(1, R * 0.022); ctx.beginPath();
  ctx.arc(0, 0, R * pulse * 0.9, 0, TAU); ctx.stroke(); ctx.restore();
  // The ring's number, small under the circle.
  if (R > 24) {
    ctx.fillStyle = 'rgba(255, 230, 160, 0.9)'; ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.textAlign = 'center'; ctx.fillText(String(ring.i + 1), p.x, p.y + R + 18);
  }
  if (isNext && R > 16) {
    // A pulsing chevron just above the ring, pointing into it.
    const bob = Math.sin(time * 4) * 4; ctx.fillStyle = 'rgba(255, 220, 130, 0.9)'; ctx.beginPath();
    ctx.moveTo(p.x, p.y - R - 14 + bob); ctx.lineTo(p.x - 9, p.y - R - 28 + bob);
    ctx.lineTo(p.x + 9, p.y - R - 28 + bob); ctx.closePath(); ctx.fill();
  }
}

/** The next ring's column of light, from its centre down to the ground. */
function drawBeacon(ctx, project, ring, time) {
  const ground = Math.max(heightAt(ring.x, ring.z), 0);
  const top = project(ring.x, ring.y, ring.z);
  const base = project(ring.x, ground, ring.z);
  if (top === null || base === null) return;
  const wTop = Math.max(2.4, 14 * top.s);
  const wBase = Math.max(3.4, 14 * base.s);
  const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
  grad.addColorStop(0, 'rgba(255, 214, 120, 0.48)');
  grad.addColorStop(0.7, 'rgba(255, 214, 120, 0.17)');
  grad.addColorStop(1, 'rgba(255, 214, 120, 0.05)'); ctx.fillStyle = grad; ctx.beginPath();
  ctx.moveTo(top.x - wTop, top.y); ctx.lineTo(top.x + wTop, top.y); ctx.lineTo(base.x + wBase, base.y);
  ctx.lineTo(base.x - wBase, base.y); ctx.closePath(); ctx.fill();
  // Bands of light climbing the column.
  for (let k = 0; k < 3; k += 1) {
    const t = ((time * 0.35 + k / 3) % 1);
    const yy = lerp(base.y, top.y, t);
    const ww = lerp(wBase, wTop, t); ctx.fillStyle = `rgba(255, 232, 160, ${0.34 * (1 - t)})`;
    ctx.fillRect(top.x - ww, yy - 5, ww * 2, 10);
  }
}

function drawParcel(ctx, project, parcel, time) {
  const p = project(parcel.x, parcel.alt, parcel.z);
  if (p === null) return;
  const s = clamp(p.s, 0.15, 6);
  const ground = Math.max(heightAt(parcel.x, parcel.z), 0);
  const shadow = project(parcel.x, ground + 0.4, parcel.z);
  if (shadow !== null) {
    ctx.fillStyle = 'rgba(20, 30, 30, 0.25)'; ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, clamp(4 * shadow.s, 1, 8), clamp(1.6 * shadow.s, 0.6, 4), 0, 0, TAU);
    ctx.fill();
  }
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(time * 3 + parcel.x) * 0.12);
  ctx.fillStyle = '#c99a5c'; ctx.fillRect(-3 * s, -3 * s, 6 * s, 5 * s); ctx.strokeStyle = '#7a5a32';
  ctx.lineWidth = Math.max(0.6, s * 0.5); ctx.strokeRect(-3 * s, -3 * s, 6 * s, 5 * s); ctx.beginPath();
  ctx.moveTo(-3 * s, -1 * s); ctx.lineTo(3 * s, -1 * s); ctx.stroke();
  // A little ribbon fluttering above it.
  ctx.strokeStyle = 'rgba(255, 220, 150, 0.85)'; ctx.beginPath(); ctx.moveTo(0, -3 * s);
  ctx.quadraticCurveTo(2 * s, -8 * s, -1 * s, -11 * s); ctx.stroke(); ctx.restore();
}

/** The reticle over a parcel target: a pulsing ring on the water and a mast of dashes. */
function drawTargetMark(ctx, project, target, time, active) {
  const ground = 0.8;
  const base = project(target.x, ground, target.z);
  if (base === null) return;
  const s = base.s;
  const pulse = 1 + Math.sin(time * 5 + target.i) * 0.12;
  const r = clamp(16 * s, 3, 40) * pulse;
  ctx.strokeStyle = active ? 'rgba(255, 214, 120, 0.95)' : 'rgba(120, 230, 255, 0.6)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(base.x, base.y, r, r * 0.32, 0, 0, TAU); ctx.stroke(); ctx.beginPath();
  ctx.moveTo(base.x - r * 1.2, base.y); ctx.lineTo(base.x - r * 0.7, base.y);
  ctx.moveTo(base.x + r * 0.7, base.y); ctx.lineTo(base.x + r * 1.2, base.y); ctx.stroke();
  const top = project(target.x, 34, target.z);
  if (top !== null) {
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = active ? 'rgba(255, 214, 120, 0.55)' : 'rgba(120, 230, 255, 0.3)'; ctx.beginPath();
    ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke(); ctx.setLineDash([]);
    const d = clamp(5 * s, 2, 7) * pulse;
    ctx.fillStyle = active ? 'rgba(255, 214, 120, 0.95)' : 'rgba(120, 230, 255, 0.7)'; ctx.beginPath();
    ctx.moveTo(top.x, top.y - d); ctx.lineTo(top.x + d, top.y); ctx.lineTo(top.x, top.y + d);
    ctx.lineTo(top.x - d, top.y); ctx.closePath(); ctx.fill();
  }
}

// ---------------------------------------------------------------- the mail plane

/** The plane in chase view: a rear three-quarter mail plane, banked, its prop a blur. */
function drawPlaneChase(ctx, game, time, project) {
  const p = game.plane;
  const ground = Math.max(heightAt(p.x, p.z), 0);
  const shadow = project(p.x, ground + 0.3, p.z + 4); ctx.save(); ctx.translate(CX + 14, CY + 128);
  ctx.rotate(p.bank * 0.85);
  // Exhaust puffs, drifting back and down.
  for (let k = 0; k < 4; k += 1) {
    const t = (time * 1.4 + k * 0.25) % 1; ctx.fillStyle = `rgba(230, 220, 200, ${0.2 * (1 - t)})`;
    ctx.beginPath(); ctx.arc(-26 - t * 34, 44 + t * 18, 5 + t * 9, 0, TAU); ctx.fill();
  }
  // Prop blur disc and hub, at the nose.
  ctx.save(); ctx.globalAlpha = 0.22;
  const prop = ctx.createRadialGradient(-4, -80, 2, -4, -80, 40);
  prop.addColorStop(0, 'rgba(255,255,255,0.9)');
  prop.addColorStop(1, 'rgba(180,190,200,0)'); ctx.fillStyle = prop; ctx.beginPath();
  ctx.ellipse(-4, -80, 42, 13, -0.12, 0, TAU); ctx.fill(); ctx.restore(); ctx.fillStyle = '#3a3f44';
  ctx.beginPath(); ctx.arc(-5, -80, 5, 0, TAU); ctx.fill();
  // High wing, behind the fuselage.
  const wing = ctx.createLinearGradient(-150, -20, 150, 8);
  wing.addColorStop(0, '#e7d6b0');
  wing.addColorStop(0.5, '#fbf1d8');
  wing.addColorStop(1, '#d9c49a'); ctx.fillStyle = wing; ctx.beginPath(); ctx.moveTo(-152, -6);
  ctx.quadraticCurveTo(-80, -26, 0, -22); ctx.quadraticCurveTo(80, -26, 152, -6); ctx.lineTo(150, 6);
  ctx.quadraticCurveTo(80, -10, 0, -8); ctx.quadraticCurveTo(-80, -10, -150, 6); ctx.closePath(); ctx.fill();
  ctx.fillStyle = PALETTE.planeStripe;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 152, -6); ctx.lineTo(side * 138, 4); ctx.lineTo(side * 130, 3);
    ctx.lineTo(side * 144, -6); ctx.closePath(); ctx.fill();
  }
  // Tailplane.
  ctx.fillStyle = '#e7d6b0'; ctx.beginPath(); ctx.ellipse(0, 76, 52, 8, 0, 0, TAU); ctx.fill();
  // Fin with the roundel.
  ctx.fillStyle = '#f2e6c8'; ctx.beginPath(); ctx.moveTo(-7, 70); ctx.quadraticCurveTo(-9, 30, -5, 8);
  ctx.quadraticCurveTo(0, 0, 5, 8); ctx.quadraticCurveTo(9, 30, 7, 70); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e2a03c'; ctx.beginPath(); ctx.arc(0, 32, 9, 0, TAU); ctx.fill(); ctx.fillStyle = '#1c5f66';
  ctx.beginPath(); ctx.arc(0, 32, 5, 0, TAU); ctx.fill();
  // Fuselage.
  const body = ctx.createLinearGradient(-24, 0, 24, 0);
  body.addColorStop(0, '#cdbb95');
  body.addColorStop(0.3, '#f7ecd2');
  body.addColorStop(0.62, '#fdf4de');
  body.addColorStop(1, '#cbb891'); ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(-5, -84);
  ctx.bezierCurveTo(9, -76, 22, -34, 22, 6); ctx.bezierCurveTo(22, 46, 13, 78, 0, 88);
  ctx.bezierCurveTo(-13, 78, -22, 46, -22, 6); ctx.bezierCurveTo(-22, -34, -9, -76, -5, -84); ctx.closePath();
  ctx.fill();
  // Saffron cheat line down the fuselage side.
  ctx.strokeStyle = PALETTE.planeStripe; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(16, -44);
  ctx.bezierCurveTo(20, -8, 18, 40, 8, 78); ctx.stroke(); ctx.strokeStyle = 'rgba(120, 80, 30, 0.35)';
  ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(20, -42); ctx.bezierCurveTo(24, -6, 22, 40, 11, 78);
  ctx.stroke();
  // Canopy glint.
  ctx.fillStyle = 'rgba(210, 240, 255, 0.65)'; ctx.beginPath(); ctx.ellipse(-2, -48, 9, 13, 0.1, 0, TAU);
  ctx.fill(); ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'; ctx.beginPath();
  ctx.ellipse(-5, -53, 3.5, 6, 0.2, 0, TAU); ctx.fill();
  // Struts from the wing to the fuselage.
  ctx.strokeStyle = '#c9b68e'; ctx.lineWidth = 2.2;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 62, -12); ctx.lineTo(side * 14, 24); ctx.stroke();
  }
  // Navigation lights: red to port, green to starboard, white at the tail.
  const navLight = (x, y, color) => {
    const glow = ctx.createRadialGradient(x, y, 0.5, x, y, 12);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, 12, 0, TAU);
    ctx.fill(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill();
  };
  navLight(-152, 0, 'rgba(255, 80, 70, 0.95)');
  navLight(150, 0, 'rgba(90, 255, 130, 0.95)');
  navLight(0, 88, 'rgba(255, 255, 240, 0.95)'); ctx.restore();
  // The plane's shadow on the ground it is crossing.
  if (shadow !== null) {
    ctx.fillStyle = 'rgba(10, 24, 30, 0.24)'; ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, clamp(40 * shadow.s, 6, 60), clamp(9 * shadow.s, 2, 12), 0, 0, TAU);
    ctx.fill();
  }
}

/** One round cockpit gauge: bezel, ticks, a needle and its label. */
function gauge(ctx, x, y, r, label, value, color) {
  ctx.fillStyle = '#0a111c'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.strokeStyle = '#39485a';
  ctx.lineWidth = 2; ctx.stroke(); ctx.strokeStyle = 'rgba(160, 190, 210, 0.55)'; ctx.lineWidth = 1;
  for (let k = 0; k <= 8; k += 1) {
    const a = -Math.PI * 0.75 + (k / 8) * Math.PI * 1.5; ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4));
    ctx.lineTo(x + Math.cos(a) * (r - 9), y + Math.sin(a) * (r - 9)); ctx.stroke();
  }
  const a = -Math.PI * 0.75 + clamp(value, 0, 1) * Math.PI * 1.5; ctx.strokeStyle = color; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (r - 10), y + Math.sin(a) * (r - 10));
  ctx.stroke(); ctx.fillStyle = '#cfe0ea'; ctx.font = '9px ui-monospace, monospace'; ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r - 1); ctx.fillStyle = '#ffd47a'; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, TAU);
  ctx.fill();
}

/** The cockpit view: coaming, glareshield, window pillars, prop arc and a row of lit gauges. */
function drawCockpit(ctx, game, time) {
  const p = game.plane;
  // Prop arc across the top.
  ctx.save(); ctx.globalAlpha = 0.16; ctx.strokeStyle = '#dfe8ee'; ctx.lineWidth = 26; ctx.beginPath();
  ctx.ellipse(CX, -60, 420, 190, 0, 0.15, Math.PI - 0.15); ctx.stroke(); ctx.restore();
  ctx.fillStyle = 'rgba(220, 230, 238, 0.12)'; ctx.beginPath();
  ctx.ellipse(CX, -60, 420, 190, 0, 0.15, Math.PI - 0.15); ctx.fill();
  // Window pillars and the canopy frame.
  const frame = '#141b26'; ctx.fillStyle = frame; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(132, 0);
  ctx.lineTo(96, 560); ctx.lineTo(0, 560); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.moveTo(W, 0);
  ctx.lineTo(W - 132, 0); ctx.lineTo(W - 96, 560); ctx.lineTo(W, 560); ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, W, 26);
  // Glareshield and coaming.
  const shield = ctx.createLinearGradient(0, 500, 0, 600);
  shield.addColorStop(0, '#1a2432');
  shield.addColorStop(1, '#0a1018'); ctx.fillStyle = shield; ctx.beginPath(); ctx.moveTo(0, 560);
  ctx.quadraticCurveTo(CX, 486, W, 560); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120, 160, 190, 0.3)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 560);
  ctx.quadraticCurveTo(CX, 486, W, 560); ctx.stroke();
  // Instrument panel.
  ctx.fillStyle = '#0b121c'; ctx.beginPath(); ctx.roundRect(340, 610, 600, 104, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(120, 160, 190, 0.35)'; ctx.stroke();
  const alt = clamp(p.alt / 500, 0, 1);
  const spd = clamp(p.speed / 170, 0, 1);
  const hdg = ((p.heading * 180) / Math.PI + 360) % 360 / 360;
  gauge(ctx, 420, 662, 30, 'ALT', alt, '#8fe6ff');
  gauge(ctx, 520, 662, 30, 'SPD', spd, '#8fe6ff');
  gauge(ctx, 620, 662, 30, 'HDG', hdg, '#ffd47a');
  gauge(ctx, 720, 662, 30, 'FUEL', p.fuel / 100, '#8dffb0');
  gauge(ctx, 820, 662, 30, 'HULL', p.hull / 100, '#ff9a6a');
  gauge(ctx, 900, 662, 30, 'RPM', 0.3 + p.throttle * 0.65 + Math.sin(time * 9) * 0.02, '#ffd47a');
  // A little compass card above the panel.
  ctx.fillStyle = 'rgba(8, 14, 22, 0.8)'; ctx.beginPath(); ctx.roundRect(560, 588, 160, 18, 5); ctx.fill();
  ctx.fillStyle = '#9be8ff'; ctx.font = '11px ui-monospace, monospace'; ctx.textAlign = 'center';
  const deg = Math.round((((p.heading * 180) / Math.PI) % 360 + 360) % 360);
  ctx.fillText(`HDG ${String(deg).padStart(3, '0')}°`, 640, 601);
}

// ---------------------------------------------------------------- the frame

/** One frame of the game world, the plane and the cockpit, in painter's order. */
export function render(ctx, game, time) {
  const cam = cameraOf(game);
  const project = makeProjector(cam);
  const dusk = LOOK.dusk;
  const plane = game.plane;
  drawSky(ctx, cam, project, time, dusk);
  drawTerrain(ctx, cam, project, dusk, time);
  // Everything standing on the terrain goes into one depth-sorted list.
  const items = [];
  const push = (depth, draw) => items.push({ depth, draw });
  const dist = (x, z) => Math.hypot(x - cam.x, z - cam.z);
  push(dist(RUNWAY.x, RUNWAY.z) + 2, () => drawRunway(ctx, project, time));
  for (const house of TOWN_HOUSES) push(dist(house.x, house.z), () => drawHouse(ctx, project, house, time));
  push(dist(LIGHTHOUSE.x, LIGHTHOUSE.z), () => drawLighthouse(ctx, project, time));
  for (const boat of BOATS) {
    const target = game.targets.find((t) => t.boat === boat);
    const marked = target !== undefined && !target.hit;
    push(dist(boat.x, boat.z), () => drawBoat(ctx, project, boat, time, marked));
  }
  if (BIRDS.length) push(Math.min(...BIRDS.map((b) => dist(b.x, b.z))), () => drawBirds(ctx, project, time));
  for (const ring of RINGS) {
    const isNext = game.screen === 'fly' && ring.i === game.ringsPassed;
    push(dist(ring.x, ring.z), () => drawRing(ctx, project, cam, ring, time, isNext));
  }
  if (game.screen === 'fly' && game.ringsPassed < RINGS.length) {
    const ring = RINGS[game.ringsPassed];
    push(dist(ring.x, ring.z) - 1, () => drawBeacon(ctx, project, ring, time));
  }
  for (const parcel of game.parcels) push(dist(parcel.x, parcel.z), () => drawParcel(ctx, project, parcel, time));
  let activeTarget = null;
  if (game.targets.some((t) => !t.hit)) {
    let best = Infinity;
    for (const t of game.targets) {
      if (t.hit) continue;
      const d = Math.hypot(t.x - plane.x, t.z - plane.z);
      if (d < best) {
        best = d;
        activeTarget = t;
      }
    }
  }
  for (const target of game.targets) {
    if (target.hit) continue;
    push(dist(target.x, target.z), () => drawTargetMark(ctx, project, target, time, target === activeTarget));
  }
  items.sort((a, b) => b.depth - a.depth);
  for (const item of items) item.draw();
  if (game.camera === 'cockpit') drawCockpit(ctx, game, time);
  else drawPlaneChase(ctx, game, time, project);
  // Dusk leans the whole scene warm and dark; the HUD is drawn after and stays crisp.
  if (dusk > 0.01) {
    const tint = ctx.createLinearGradient(0, 0, 0, H);
    tint.addColorStop(0, `rgba(36, 18, 64, ${0.24 * dusk})`);
    tint.addColorStop(0.55, `rgba(130, 56, 84, ${0.13 * dusk})`);
    tint.addColorStop(1, `rgba(210, 104, 62, ${0.12 * dusk})`); ctx.fillStyle = tint; ctx.fillRect(0, 0, W, H);
  }
}

/** The terrain height under the plane, for anything outside that wants it. */
export function groundUnder(game) {
  return Math.max(heightAt(game.plane.x, game.plane.z), 0);
}
