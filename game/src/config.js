// Saffron Archipelago's constants: the palette, the world's extent, the camera and flight numbers,
// the mission table and the key bindings. Everything that shapes the look or the rules starts here.

export const VIEW = { w: 1280, h: 720 };

// Staged scenes can lean the light toward dusk; the flight itself is at dawn.
export const LOOK = { dusk: 0 };

// The archipelago spans WORLD x WORLD metres, centred on the origin. x is east, z is north.
export const WORLD = 12000;
export const SEED = 7;

// A dawn palette: indigo overhead, saffron at the horizon, teal sea, warm sand.
export const PALETTE = {
  skyTop: '#161b3f',
  skyMid: '#3b3670',
  skyWarm: '#b06a6e',
  skyHorizon: '#f2b36a',
  sun: '#ffe4a3',
  sunGlow: 'rgba(255, 190, 110, 0.55)',
  haze: '#e0a878',
  seaDeep: '#0d3f4e',
  seaMid: '#115a68',
  seaLight: '#1c7d83',
  seaSpark: '#8fd8cf',
  sand: '#d9b878',
  sandWet: '#b99a63',
  grassA: '#4d7c3a',
  grassB: '#6d9440',
  saffron: '#c9963f',
  pine: '#2c4a30',
  rock: '#6b6560',
  rockDark: '#4b4744',
  snow: '#eef2ef',
  runway: '#2b2f33',
  runwayLine: '#e8e4d8',
  ring: '#ffcf5c',
  ringGlow: 'rgba(255, 200, 80, 0.45)',
  beacon: 'rgba(255, 215, 120, 0.35)',
  hudPanel: 'rgba(8, 18, 34, 0.62)',
  hudEdge: 'rgba(120, 220, 255, 0.55)',
  hudAmber: '#ffc45e',
  hudCyan: '#8fe6ff',
  hudGreen: '#8dffb0',
  hudRed: '#ff7a6a',
  hudText: '#e8f6ff',
  planeCream: '#f2e6c8',
  planeStripe: '#e0a03c',
  planeShadow: 'rgba(10, 20, 30, 0.28)',
};

export const CAMERA = {
  f: 760, // focal length in pixels for the perspective divide
  near: 4,
  chase: { dist: 24, height: 7.5, pitch: 0.10, rollFollow: 0.55 },
  cockpit: { dist: 1.2, height: 1.4, pitch: 0.0 },
};

// Flight model numbers. Speeds are metres per second, altitudes metres.
export const FLIGHT = {
  gravity: 9.8,
  stallSpeed: 38,
  maxSpeed: 170,
  cruiseSpeed: 92,
  throttleMin: 0,
  throttleMax: 1,
  throttleRate: 0.55,
  thrust: 34,
  drag: 0.0022,
  liftRate: 1.7,
  pitchRate: 1.05,
  bankRate: 1.6,
  maxBank: 1.05,
  turnFactor: 0.62,
  autoLevel: 0.55,
  climbDrag: 0.35,
  fuelBurn: 0.012,
  fuelIdle: 0.003,
  hullMax: 100,
  hardImpact: 9, // vertical descent speed that damages the hull
  crashImpact: 22,
  landingSink: 4.5, // a touchdown this gentle, aligned, is a landing
  landingAlign: 0.35, // radians off the runway heading still counted as aligned
  groundFriction: 0.9,
  brake: 3.2,
};

// The three flights, in order. count is the number of targets, par is the time (seconds) each is scored against.
export const MISSIONS = [
  {
    id: 'rings',
    name: 'RING RUN',
    objective: 'FLY THROUGH 8 GOLDEN RINGS',
    brief: 'The mail must reach the far island. Thread every golden ring on the way.',
    count: 8,
    par: 150,
    hint: 'Generous ring radius: aim for the glowing centre.',
  },
  {
    id: 'landing',
    name: 'GENTLE LANDING',
    objective: 'LAND ON THE ISLAND RUNWAY',
    brief: 'The dawn post office waits. Line up with the runway and set her down softly.',
    count: 1,
    par: 120,
    hint: 'Low and slow: sink under 4.5 m/s, wings level, on the strip.',
  },
  {
    id: 'parcels',
    name: 'PARCEL DASH',
    objective: 'DROP 5 PARCELS ON THE MARKED TARGETS',
    brief: 'Island mail, one parcel at a time. Fly over the marker and press SPACE.',
    count: 5,
    par: 180,
    hint: 'Drop when the reticle turns gold. Distance from the target costs points.',
  },
];

export const SCORES = {
  ring: 250,
  ringBonus: 50,
  landing: 900,
  landingSoft: 300,
  parcelBase: 200,
  parcelNear: 250,
  parcelMaxDist: 160,
  crash: -150,
};

// Key bindings: each action lists every key code that triggers it (KeyboardEvent.code values).
export const KEYS = {
  bankLeft: ['ArrowLeft', 'KeyA'],
  bankRight: ['ArrowRight', 'KeyD'],
  climb: ['ArrowUp'],
  descend: ['ArrowDown'],
  throttleUp: ['KeyW', 'PageUp'],
  throttleDown: ['KeyS', 'PageDown'],
  drop: ['Space'],
  camera: ['KeyC'],
  pause: ['KeyP', 'Escape'],
  restart: ['KeyR'],
  mute: ['KeyM'],
  start: ['Enter', 'NumpadEnter'],
};

export const SHOT_NAMES = ['cover', 'cockpit', 'ring', 'parcel'];
