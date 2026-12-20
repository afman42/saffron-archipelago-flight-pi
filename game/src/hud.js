// The instrument panel: mission banner, compass tape, score and clock, ALT and SPD tapes, the
// artificial horizon and turn needle, fuel, hull and throttle bars, a minimap, the message line,
// score popups and the screens between flights. Translucent navy panels, thin cyan and amber
// lines, monospace numerals: readable when the screenshot is shrunk.
import { MISSIONS, PALETTE, VIEW } from './config.js';
import { RINGS, ISLANDS, RUNWAY, LIGHTHOUSE } from './world.js';
import { bearing, feet, knots } from './physics.js';
import { approachInfo, progressText, SCREENS } from './missions.js';

const W = VIEW.w;
const H = VIEW.h;
const FONT = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
const CYAN = PALETTE.hudCyan;
const AMBER = PALETTE.hudAmber;
const TEXT = PALETTE.hudText;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function panel(ctx, x, y, w, h, edge = PALETTE.hudEdge, fill = PALETTE.hudPanel) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill(); ctx.strokeStyle = edge;
  ctx.lineWidth = 1; ctx.stroke();
}

function text(ctx, str, x, y, size, color = TEXT, align = 'left', weight = 'normal') {
  ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic'; ctx.fillText(str, x, y);
}

const clock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// ---------------------------------------------------------------- top row

/** Mission name, objective and progress, top left. */
function drawBanner(ctx, game) {
  const mission = MISSIONS[game.mission];
  panel(ctx, 16, 16, 388, 96, 'rgba(120, 220, 255, 0.4)');
  text(ctx, `MISSION ${game.mission + 1}/${MISSIONS.length} · ${mission.name}`, 30, 40, 15, AMBER, 'left', 'bold');
  text(ctx, mission.objective, 30, 60, 11, 'rgba(220, 240, 255, 0.75)');
  text(ctx, progressText(game), 30, 94, 26, CYAN, 'left', 'bold');
  // A small progress ladder of dots on the banner's right.
  const total = mission.count;
  const filled = mission.id === 'rings' ? game.ringsPassed : mission.id === 'parcels' ? game.hits : game.screen === SCREENS.done ? 1 : 0;
  for (let i = 0; i < total; i += 1) {
    const x = 356 - (i % 8) * 18;
    const y = 34 + Math.floor(i / 8) * 18; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = i < filled ? AMBER : 'rgba(140, 190, 220, 0.25)'; ctx.fill();
  }
}

/** The heading tape across the top centre. */
function drawCompass(ctx, game) {
  const x = 470;
  const y = 16;
  const w = 340;
  const h = 44;
  panel(ctx, x, y, w, h, 'rgba(120, 220, 255, 0.35)');
  const deg = bearing(game.plane.heading);
  const ppd = 2.2; ctx.save(); ctx.beginPath(); ctx.rect(x + 2, y + 2, w - 4, h - 4); ctx.clip();
  for (let d = Math.floor((deg - 80) / 5) * 5; d <= deg + 80; d += 5) {
    const delta = ((d - deg + 540) % 360) - 180;
    const px = x + w / 2 + delta * ppd;
    const major = ((d % 30) + 360) % 360 === 0;
    ctx.strokeStyle = major ? 'rgba(160, 226, 255, 0.8)' : 'rgba(120, 180, 210, 0.35)'; ctx.beginPath();
    ctx.moveTo(px, y + h - 8); ctx.lineTo(px, y + h - (major ? 20 : 14)); ctx.stroke();
    if (major) {
      const norm = ((d % 360) + 360) % 360;
      const label = norm === 0 ? 'N' : norm === 90 ? 'E' : norm === 180 ? 'S' : norm === 270 ? 'W' : String(norm);
      text(ctx, label, px, y + 20, norm % 90 === 0 ? 13 : 10, norm % 90 === 0 ? AMBER : 'rgba(210, 235, 250, 0.8)', 'center', norm % 90 === 0 ? 'bold' : 'normal');
    }
  }
  ctx.restore(); ctx.fillStyle = AMBER; ctx.beginPath(); ctx.moveTo(x + w / 2, y + h - 2);
  ctx.lineTo(x + w / 2 - 6, y + h + 6); ctx.lineTo(x + w / 2 + 6, y + h + 6); ctx.closePath(); ctx.fill();
  text(ctx, `${String(deg).padStart(3, '0')}°`, x + w / 2, y + h + 20, 13, CYAN, 'center', 'bold');
}

/** Score and clock, top right. */
function drawScore(ctx, game) {
  const x = 960;
  panel(ctx, x, 16, 304, 76, 'rgba(120, 220, 255, 0.4)');
  text(ctx, 'SCORE', x + 16, 38, 11, 'rgba(200, 230, 245, 0.7)');
  text(ctx, String(game.score + game.missionScore).padStart(6, '0'), x + 16, 68, 26, AMBER, 'left', 'bold');
  text(ctx, 'TIME', x + 196, 38, 11, 'rgba(200, 230, 245, 0.7)');
  text(ctx, clock(game.time), x + 196, 66, 22, CYAN, 'left', 'bold');
}

// ---------------------------------------------------------------- tapes

/** A vertical rolling tape with a fixed readout window in the middle. */
function drawTape(ctx, x, y, w, h, value, step, ppu, label, unit, color, side) {
  panel(ctx, x, y, w, h, 'rgba(120, 220, 255, 0.32)');
  text(ctx, label, x + w / 2, y + 16, 11, 'rgba(200, 230, 245, 0.75)', 'center', 'bold'); ctx.save();
  ctx.beginPath(); ctx.rect(x + 2, y + 24, w - 4, h - 34); ctx.clip();
  const mid = y + 24 + (h - 34) / 2;
  const span = (h - 34) / 2 / ppu;
  const first = Math.ceil((value - span) / step) * step;
  for (let v = first; v <= value + span; v += step) {
    const yy = mid - (v - value) * ppu;
    const major = Math.round(v / step) % 5 === 0;
    const inner = side === 'left' ? x + w - 8 : x + 8;
    const outer = side === 'left' ? inner - (major ? 22 : 12) : inner + (major ? 22 : 12);
    ctx.strokeStyle = major ? 'rgba(160, 226, 255, 0.85)' : 'rgba(120, 180, 210, 0.4)';
    ctx.lineWidth = major ? 1.4 : 1; ctx.beginPath(); ctx.moveTo(inner, yy); ctx.lineTo(outer, yy);
    ctx.stroke();
    if (major) {
      text(ctx, String(v), side === 'left' ? x + 12 : x + w - 12, yy + 4, 10, 'rgba(210, 235, 250, 0.8)', side === 'left' ? 'left' : 'right');
    }
  }
  ctx.restore();
  // The readout box over the tape's centre.
  ctx.fillStyle = 'rgba(6, 14, 26, 0.94)'; ctx.beginPath(); ctx.roundRect(x + 3, mid - 19, w - 6, 38, 4);
  ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.stroke();
  text(ctx, String(Math.round(value)), x + w / 2, mid + 10, 24, color, 'center', 'bold');
  text(ctx, unit, x + w / 2, y + h - 6, 9, 'rgba(200, 230, 245, 0.65)', 'center');
  // Pointer notch at the middle.
  ctx.fillStyle = color; ctx.beginPath();
  if (side === 'left') {
    ctx.moveTo(x + w + 2, mid); ctx.lineTo(x + w + 10, mid - 6); ctx.lineTo(x + w + 10, mid + 6);
  } else {
    ctx.moveTo(x - 2, mid); ctx.lineTo(x - 10, mid - 6); ctx.lineTo(x - 10, mid + 6);
  }
  ctx.closePath(); ctx.fill();
}

// ---------------------------------------------------------------- lower instruments

/** The artificial horizon disc with a bank scale, and the turn needle under it. */
function drawHorizon(ctx, game) {
  const x = 88;
  const y = 604;
  const r = 58;
  const plane = game.plane; ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(x, y); ctx.rotate(-plane.bank);
  const off = clamp(plane.pitch * 150, -r * 1.2, r * 1.2); ctx.fillStyle = '#2b5378';
  ctx.fillRect(-r * 2, -r * 2 + off, r * 4, r * 2); ctx.fillStyle = '#6a4c2a';
  ctx.fillRect(-r * 2, off, r * 4, r * 2); ctx.strokeStyle = '#f2f6ff'; ctx.lineWidth = 2; ctx.beginPath();
  ctx.moveTo(-r, off); ctx.lineTo(r, off); ctx.stroke();
  for (const deg of [-20, -10, 10, 20]) {
    const py = off - deg * 1.6; ctx.strokeStyle = 'rgba(240, 248, 255, 0.7)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-16, py); ctx.lineTo(16, py); ctx.stroke();
  }
  ctx.restore();
  // Bezel, bank arc and pointer.
  ctx.strokeStyle = 'rgba(150, 210, 235, 0.55)'; ctx.lineWidth = 2; ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = 'rgba(150, 210, 235, 0.35)';
  for (const deg of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) {
    const a = -Math.PI / 2 + (deg / 180) * Math.PI; ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 8), y + Math.sin(a) * (r - 8));
    ctx.lineTo(x + Math.cos(a) * (r - (deg % 30 === 0 ? 16 : 12)), y + Math.sin(a) * (r - (deg % 30 === 0 ? 16 : 12)));
    ctx.stroke();
  }
  const bankAngle = -Math.PI / 2 + plane.bank; ctx.fillStyle = AMBER; ctx.beginPath();
  ctx.moveTo(x + Math.cos(bankAngle) * (r - 2), y + Math.sin(bankAngle) * (r - 2));
  ctx.lineTo(x + Math.cos(bankAngle - 0.08) * (r - 12), y + Math.sin(bankAngle - 0.08) * (r - 12));
  ctx.lineTo(x + Math.cos(bankAngle + 0.08) * (r - 12), y + Math.sin(bankAngle + 0.08) * (r - 12));
  ctx.closePath(); ctx.fill();
  // Turn-and-slip needle.
  panel(ctx, 26, 668, 124, 22, 'rgba(120, 220, 255, 0.3)');
  const slip = clamp(plane.bank / 1.05, -1, 1); ctx.fillStyle = CYAN; ctx.fillRect(88 - 1, 672, 2, 14);
  ctx.beginPath(); ctx.moveTo(88 + slip * 48, 679); ctx.lineTo(88 + slip * 48 - 6, 685);
  ctx.lineTo(88 + slip * 48 + 6, 685); ctx.closePath(); ctx.fill();
}

function bar(ctx, x, y, w, label, value, color) {
  text(ctx, label, x, y - 4, 10, 'rgba(200, 230, 245, 0.75)'); ctx.fillStyle = 'rgba(4, 12, 22, 0.85)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 10, 3); ctx.fill(); ctx.strokeStyle = 'rgba(130, 190, 220, 0.4)';
  ctx.lineWidth = 1; ctx.stroke(); ctx.fillStyle = color; ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, Math.max(0, (w - 2) * clamp(value, 0, 1)), 8, 2); ctx.fill();
  text(ctx, `${Math.round(clamp(value, 0, 1) * 100)}%`, x + w + 8, y + 9, 10, color, 'left', 'bold');
}

/** Fuel, hull and throttle, bottom right. */
function drawSystems(ctx, game) {
  const plane = game.plane;
  panel(ctx, 1006, 604, 258, 102, 'rgba(120, 220, 255, 0.35)');
  bar(ctx, 1018, 632, 150, 'FUEL', plane.fuel / 100, plane.fuel < 20 ? PALETTE.hudRed : PALETTE.hudGreen);
  bar(ctx, 1018, 662, 150, 'HULL', plane.hull / 100, plane.hull < 35 ? PALETTE.hudRed : CYAN);
  bar(ctx, 1018, 692, 150, 'THROTTLE', plane.throttle, AMBER);
  text(ctx, 'GEAR', 1196, 632, 10, 'rgba(200, 230, 245, 0.75)');
  text(ctx, plane.gearDown ? 'DOWN' : 'UP', 1196, 648, 12, plane.gearDown ? PALETTE.hudGreen : PALETTE.hudRed, 'left', 'bold');
  text(ctx, 'STALL', 1196, 676, 10, 'rgba(200, 230, 245, 0.75)');
  text(ctx, plane.stalled ? 'NOW' : 'OK', 1196, 692, 12, plane.stalled ? PALETTE.hudRed : PALETTE.hudGreen, 'left', 'bold');
}

/** North-up minimap of the islands, the runway, the next ring and the parcel targets. */
function drawMinimap(ctx, game) {
  const x = 1198;
  const y = 512;
  const r = 60;
  const scale = 1 / 65; ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6, 20, 32, 0.8)'; ctx.fill(); ctx.clip();
  const plane = game.plane;
  for (const isle of ISLANDS) {
    const dx = (isle.x - plane.x) * scale;
    const dy = -(isle.z - plane.z) * scale;
    const rr = isle.r * scale;
    if (Math.abs(dx) > r + rr || Math.abs(dy) > r + rr) continue; ctx.fillStyle = 'rgba(70, 130, 96, 0.85)';
    ctx.beginPath(); ctx.ellipse(x + dx, y + dy, rr, rr * 0.85, 0, 0, Math.PI * 2); ctx.fill();
  }
  const dot = (wx, wz, color, size) => {
    const dx = (wx - plane.x) * scale;
    const dy = -(wz - plane.z) * scale;
    if (Math.hypot(dx, dy) > r) return; ctx.fillStyle = color; ctx.beginPath();
    ctx.arc(x + dx, y + dy, size, 0, Math.PI * 2); ctx.fill();
  };
  dot(RUNWAY.x, RUNWAY.z, '#e8e4d8', 3);
  dot(LIGHTHOUSE.x, LIGHTHOUSE.z, '#ffe6a0', 2);
  for (const t of game.targets) if (!t.hit) dot(t.x, t.z, 'rgba(120, 230, 255, 0.8)', 2);
  if (game.ringsPassed < RINGS.length) dot(RINGS[game.ringsPassed].x, RINGS[game.ringsPassed].z, AMBER, 3);
  // The plane: a small triangle at the centre pointing along its heading.
  ctx.save(); ctx.translate(x, y); ctx.rotate(plane.heading); ctx.fillStyle = '#ffffff'; ctx.beginPath();
  ctx.moveTo(0, -6); ctx.lineTo(4, 5); ctx.lineTo(0, 2); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill();
  ctx.restore(); ctx.restore(); ctx.strokeStyle = 'rgba(120, 220, 255, 0.5)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  text(ctx, 'N', x, y - r + 12, 10, 'rgba(200, 230, 245, 0.7)', 'center', 'bold');
  text(ctx, 'MAP', x, y + r - 6, 9, 'rgba(200, 230, 245, 0.5)', 'center');
}

// ---------------------------------------------------------------- messages, popups, screens

/** Wrap text to a pixel width at a given font size. */
function wrap(ctx, str, maxWidth, size) {
  ctx.font = `${size}px ${FONT}`;
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line === '' ? word : `${line} ${word}`;
    if (ctx.measureText(next).width > maxWidth && line !== '') {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

/** The bottom-centre line: mission chatter, warnings or the runway call. */
function drawMessage(ctx, game) {
  const mission = MISSIONS[game.mission];
  let msg = game.messageTime > 0 ? game.message : '';
  let color = 'rgba(232, 246, 255, 0.92)';
  if (game.screen === SCREENS.fly && mission.id === 'landing' && game.messageTime <= 0) {
    const info = approachInfo(game);
    if (info.dist < 900) {
      msg = info.aligned ? 'GEAR DOWN · CLEARED TO LAND' : 'GEAR DOWN · LINE UP WITH THE STRIP';
      color = info.aligned ? PALETTE.hudGreen : AMBER;
    }
  }
  if (msg === '') return;
  const width = Math.min(640, Math.max(300, msg.length * 8.4 + 44));
  panel(ctx, W / 2 - width / 2, H - 52, width, 34, 'rgba(120, 220, 255, 0.3)');
  text(ctx, msg, W / 2, H - 29, 14, color, 'center', 'bold');
}

/** Score popups drifting up from the middle of the view. */
function drawPopups(ctx, game) {
  game.popups.forEach((p, i) => {
    text(ctx, p.text, W / 2 + 120, 330 - i * 30 - (1.8 - p.life) * 24, 22, p.color, 'center', 'bold');
  });
}

/** Flashing stall and pull-up warnings over the view. */
function drawWarnings(ctx, game) {
  const plane = game.plane;
  if (game.screen !== SCREENS.fly) return;
  if (plane.stalled) {
    const on = Math.floor(performance.now() / 180) % 2 === 0;
    if (on) {
      panel(ctx, W / 2 - 100, 150, 200, 44, 'rgba(255, 120, 100, 0.7)', 'rgba(60, 10, 10, 0.55)');
      text(ctx, 'STALL', W / 2, 182, 26, PALETTE.hudRed, 'center', 'bold');
    }
  } else if (plane.alt < 60 && plane.vy < -4) {
    panel(ctx, W / 2 - 120, 150, 240, 40, 'rgba(255, 180, 90, 0.7)', 'rgba(60, 30, 10, 0.5)');
    text(ctx, 'PULL UP', W / 2, 178, 20, AMBER, 'center', 'bold');
  }
}

/** The screens between flights: brief, pause, done, crash and complete. */
function drawOverlay(ctx, game) {
  const screen = game.screen;
  if (screen === SCREENS.fly || screen === SCREENS.title) return; ctx.fillStyle = 'rgba(4, 8, 16, 0.5)';
  ctx.fillRect(0, 0, W, H);
  const pw = 660;
  const ph = 340;
  const px = W / 2 - pw / 2;
  const py = H / 2 - ph / 2 - 20;
  panel(ctx, px, py, pw, ph, 'rgba(120, 220, 255, 0.55)', 'rgba(6, 16, 30, 0.9)');
  const mission = MISSIONS[game.mission];
  if (screen === SCREENS.brief) {
    text(ctx, mission.name, W / 2, py + 52, 30, AMBER, 'center', 'bold');
    text(ctx, `FLIGHT ${game.mission + 1} OF ${MISSIONS.length}`, W / 2, py + 76, 11, CYAN, 'center', 'bold');
    wrap(ctx, mission.brief, pw - 100, 15).forEach((line, i) => text(ctx, line, W / 2, py + 112 + i * 22, 15, TEXT, 'center'));
    text(ctx, mission.objective, W / 2, py + 188, 15, CYAN, 'center', 'bold');
    text(ctx, mission.hint, W / 2, py + 212, 12, 'rgba(210, 235, 250, 0.65)', 'center');
    const pulse = 0.65 + Math.sin(performance.now() / 350) * 0.35; ctx.globalAlpha = pulse;
    text(ctx, 'PRESS ENTER TO FLY', W / 2, py + 272, 20, PALETTE.hudGreen, 'center', 'bold');
    ctx.globalAlpha = 1;
    text(ctx, 'ARROWS / AD BANK · UP-DOWN CLIMB-DESCEND · W-S THROTTLE · SPACE DROP · C CAMERA · P PAUSE', W / 2, py + 310, 9, 'rgba(200, 230, 245, 0.6)', 'center');
    return;
  }
  if (screen === SCREENS.pause) {
    text(ctx, 'PAUSED', W / 2, py + 80, 34, AMBER, 'center', 'bold');
    text(ctx, 'P TO RESUME', W / 2, py + 140, 18, CYAN, 'center', 'bold');
    text(ctx, 'R RESTARTS THE FLIGHT · C SWITCHES THE CAMERA · M MUTES', W / 2, py + 180, 11, 'rgba(210, 235, 250, 0.7)', 'center');
    text(ctx, 'ARROWS / AD BANK · UP-DOWN CLIMB-DESCEND · W-S THROTTLE · SPACE DROP / BRAKE', W / 2, py + 220, 10, 'rgba(200, 230, 245, 0.55)', 'center');
    return;
  }
  if (screen === SCREENS.done) {
    text(ctx, 'FLIGHT COMPLETE', W / 2, py + 56, 15, CYAN, 'center', 'bold');
    text(ctx, mission.name, W / 2, py + 94, 32, AMBER, 'center', 'bold');
    text(ctx, `FLIGHT SCORE ${game.missionScore}`, W / 2, py + 140, 18, TEXT, 'center', 'bold');
    text(ctx, `TOTAL SCORE ${game.score}`, W / 2, py + 170, 18, PALETTE.hudGreen, 'center', 'bold');
    text(ctx, `TIME ${clock(game.time)} · PAR ${clock(mission.par)}`, W / 2, py + 198, 12, 'rgba(210, 235, 250, 0.7)', 'center');
    const last = game.mission + 1 >= MISSIONS.length;
    text(ctx, last ? 'PRESS ENTER FOR THE FINAL TALLY' : 'PRESS ENTER FOR THE NEXT FLIGHT', W / 2, py + 268, 18, PALETTE.hudGreen, 'center', 'bold');
    return;
  }
  if (screen === SCREENS.crash) {
    text(ctx, 'CRASHED', W / 2, py + 80, 36, PALETTE.hudRed, 'center', 'bold');
    text(ctx, game.plane.crashReason, W / 2, py + 122, 16, TEXT, 'center', 'bold');
    text(ctx, `FLIGHT ${game.mission + 1} · ${MISSIONS[game.mission].name}`, W / 2, py + 156, 12, CYAN, 'center');
    text(ctx, 'R OR ENTER TO FLY IT AGAIN', W / 2, py + 252, 18, AMBER, 'center', 'bold');
    return;
  }
  if (screen === SCREENS.complete) {
    text(ctx, 'DAWN RUN COMPLETE', W / 2, py + 80, 30, AMBER, 'center', 'bold');
    text(ctx, `FINAL SCORE ${game.score}`, W / 2, py + 140, 24, PALETTE.hudGreen, 'center', 'bold');
    text(ctx, 'THE MAIL IS DELIVERED · THE ARCHIPELAGO SLEEPS', W / 2, py + 180, 12, 'rgba(210, 235, 250, 0.75)', 'center');
    text(ctx, 'PRESS ENTER TO FLY AGAIN', W / 2, py + 258, 18, CYAN, 'center', 'bold');
  }
}

/** Everything the HUD draws over the world, in order. */
export function drawHud(ctx, game) {
  drawBanner(ctx, game);
  drawCompass(ctx, game);
  drawScore(ctx, game);
  drawTape(ctx, 16, 176, 92, 250, feet(game.plane), 50, 0.55, 'ALT', 'FT', CYAN, 'left');
  drawTape(ctx, 1172, 176, 92, 250, knots(game.plane), 10, 1.9, 'SPD', 'KT', CYAN, 'right');
  drawHorizon(ctx, game);
  drawSystems(ctx, game);
  drawMinimap(ctx, game);
  drawMessage(ctx, game);
  drawWarnings(ctx, game);
  drawPopups(ctx, game);
  drawOverlay(ctx, game);
}
