// Boot and the game loop: size the canvas, stage a screenshot scene when the query asks for one,
// wire keys and pointer through the input layer, step the physics in the missions' state machine,
// play the procedural audio, and paint world then HUD every frame.
import { VIEW, KEYS } from './config.js';
import { SCREENS, advance, createGame, restartMission, updateGame } from './missions.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { render } from './render.js';
import { drawHud } from './hud.js';
import { shotFromQuery, stageShot } from './shots.js';

const canvas = document.getElementById('game');
const overlay = document.getElementById('overlay');
const statusLine = document.getElementById('status');
const ctx = canvas.getContext('2d', { alpha: false });
const params = new URLSearchParams(location.search);
const shot = shotFromQuery(params);
const game = createGame();

if (shot !== null) {
  stageShot(shot, Number(params.get('seed')) || 1, game);
  overlay.classList.add('hidden');
}

const audio = createAudio();
let dpr = 1;

/** Fit the fixed 1280x720 stage into the window, letterboxed, backing store scaled by the capped dpr. */
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const scale = Math.min(window.innerWidth / VIEW.w, window.innerHeight / VIEW.h);
  const cssW = Math.max(1, Math.round(VIEW.w * scale));
  const cssH = Math.max(1, Math.round(VIEW.h * scale));
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.style.left = `${Math.round((window.innerWidth - cssW) / 2)}px`;
  canvas.style.top = `${Math.round((window.innerHeight - cssH) / 2)}px`;
  canvas.width = Math.round(VIEW.w * dpr);
  canvas.height = Math.round(VIEW.h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
}
window.addEventListener('resize', resize);
resize();

/** The DOM title card shows only on the title screen, and never in a shot scene. */
function syncOverlay() {
  overlay.classList.toggle('hidden', shot !== null || game.screen !== SCREENS.title);
  const mission = game.mission;
  statusLine.textContent = game.screen === SCREENS.title ? 'Saffron Archipelago: press Enter to fly.' : game.screen === SCREENS.fly ? `Flying flight ${mission + 1}.` : game.screen === SCREENS.done ? 'Flight complete.' : game.screen === SCREENS.crash ? 'Crashed.' : '';
}
syncOverlay();

const input = createInput(canvas, {
  press(code) {
    audio.unlock();
    if (shot !== null) return;
    const is = (action) => KEYS[action].includes(code);
    if (is('pause') && (game.screen === SCREENS.fly || game.screen === SCREENS.pause)) {
      game.screen = game.screen === SCREENS.fly ? SCREENS.pause : SCREENS.fly;
    } else if (is('start')) {
      if (game.screen === SCREENS.crash) restartMission(game);
      else if (game.screen === SCREENS.pause) game.screen = SCREENS.fly;
      else advance(game);
    } else if (is('camera')) {
      game.camera = game.camera === 'chase' ? 'cockpit' : 'chase';
      game.message = game.camera === 'cockpit' ? 'COCKPIT VIEW' : 'CHASE VIEW';
      game.messageTime = 2;
    } else if (is('mute')) {
      audio.setMuted(!audio.muted);
      game.message = audio.muted ? 'SOUND OFF' : 'SOUND ON';
      game.messageTime = 2;
    } else if (is('restart') && (game.screen === SCREENS.fly || game.screen === SCREENS.pause || game.screen === SCREENS.crash)) {
      restartMission(game);
    }
    syncOverlay();
  },
});
canvas.addEventListener('pointerdown', () => audio.unlock());

let last = performance.now();
let clock = 0;

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  clock += dt;
  if (shot === null) {
    const frameInput = input.frame();
    const before = game.popups.length;
    const previous = game.screen;
    updateGame(game, dt, frameInput);
    if (game.popups.length > before) audio.chime();
    if (game.screen === SCREENS.crash && previous !== SCREENS.crash) audio.thud();
    audio.update(game.plane);
    if (game.screen !== previous) syncOverlay();
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, VIEW.w, VIEW.h);
  render(ctx, game, clock);
  drawHud(ctx, game);
  requestAnimationFrame(frame);
}

// A shot scene only draws: its pose is staged, its clouds, beacon and lighthouse keep moving.
requestAnimationFrame(frame);
