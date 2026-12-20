// Keyboard and mouse: arrows or A/D bank, Up/Down climb, W/S throttle, Space drops a parcel or
// brakes on the ground, the mouse steers gently toward the pointer. Edge-triggered actions
// (start, pause, camera, mute, restart) are handed to the callbacks; the flying axes are polled.
const GAME_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'KeyS',
  'KeyC', 'KeyP', 'KeyR', 'KeyM', 'Enter', 'Escape', 'PageUp', 'PageDown',
]);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Wire the listeners. `handlers.press(code)` gets each action key's first press (not repeats);
 * `handlers.mouse(x, y)` gets the pointer in -1..1 canvas space when it moves.
 */
export function createInput(canvas, handlers) {
  const keys = new Set();
  const mouse = { x: 0, y: 0, active: false };
  let dropQueued = false;
  const down = (event) => {
    if (GAME_KEYS.has(event.code)) event.preventDefault();
    if (!event.repeat) {
      if (event.code === 'Space') dropQueued = true;
      handlers.press?.(event.code);
    }
    keys.add(event.code);
  };
  const up = (event) => {
    keys.delete(event.code);
  };
  const blur = () => keys.clear();
  const move = (event) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    mouse.x = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    mouse.y = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    mouse.active = true;
    handlers.mouse?.(mouse.x, mouse.y);
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('mouseleave', () => {
    mouse.active = false;
    mouse.x = 0;
    mouse.y = 0;
  });
  const held = (...codes) => codes.some((code) => keys.has(code));
  return {
    keys,
    /** One frame of flying axes; dropPressed is true once per Space press. */
    frame() {
      const keyboardBank = (held('ArrowRight', 'KeyD') ? 1 : 0) - (held('ArrowLeft', 'KeyA') ? 1 : 0);
      const keyboardPitch = (held('ArrowUp') ? 1 : 0) - (held('ArrowDown') ? 1 : 0);
      const bank = clamp(keyboardBank + (mouse.active ? mouse.x * 0.55 : 0), -1, 1);
      const pitch = clamp(keyboardPitch + (mouse.active ? -mouse.y * 0.45 : 0), -1, 1);
      const throttle = (held('KeyW', 'PageUp') ? 1 : 0) - (held('KeyS', 'PageDown') ? 1 : 0);
      const brake = held('Space');
      const drop = held('Space');
      const dropPressed = dropQueued;
      dropQueued = false;
      return { bank, pitch, throttle, brake, drop, dropPressed, pointer: { x: mouse.x, y: mouse.y, active: mouse.active } };
    },
    destroy() {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    },
  };
}

/** The same shape with everything at rest, for shot scenes and tests. */
export const IDLE_FRAME = { bank: 0, pitch: 0, throttle: 0, brake: false, drop: false, dropPressed: false, pointer: { x: 0, y: 0, active: false } };
