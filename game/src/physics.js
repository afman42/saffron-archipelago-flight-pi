// The flight model: throttle, lift and stall, bank into turns, pitch into climbs, fuel and hull,
// and the contact checks that tell a gentle touchdown from a crash. Arcade-forgiving, but honest:
// the nose drops when the wing stops flying, and the runway only catches you if you arrive slow,
// level and lined up.
import { FLIGHT, WORLD } from './config.js';
import { RUNWAY, heightAt } from './world.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** A fresh plane state at a spawn point. */
export function createPlane(spawn) {
  return {
    x: spawn.x,
    z: spawn.z,
    alt: spawn.alt,
    heading: spawn.heading,
    pitch: 0,
    bank: 0,
    speed: spawn.speed,
    throttle: 0.6,
    fuel: 100,
    hull: FLIGHT.hullMax,
    vy: 0,
    onGround: false,
    landed: false,
    stalled: false,
    gearDown: true,
    crashed: false,
    crashReason: '',
    touched: false,
    lastEvent: '',
  };
}

/** What the input layer hands the physics each frame: -1..1 for each axis. */
export const NO_INPUT = { bank: 0, pitch: 0, throttle: 0, brake: false, drop: false };

/**
 * Advance the plane one step. Returns an event string when something the missions care about
 * happened this frame: 'landed', 'crash', 'touch', 'stall', 'water', 'parcel' (never: parcels are the
 * mission's), else ''.
 */
export function stepPlane(plane, dt, input) {
  if (plane.crashed) return '';
  // Throttle: W/S nudge it, the lever stays where it was left.
  plane.throttle = clamp(plane.throttle + input.throttle * FLIGHT.throttleRate * dt, FLIGHT.throttleMin, FLIGHT.throttleMax);
  if (plane.fuel <= 0) plane.throttle = 0;
  // Attitude: the stick (or pointer) banks and pitches; nothing held levels it again.
  plane.bank += input.bank * FLIGHT.bankRate * dt;
  if (input.bank === 0) plane.bank -= plane.bank * FLIGHT.autoLevel * dt;
  plane.bank = clamp(plane.bank, -FLIGHT.maxBank, FLIGHT.maxBank);
  plane.pitch += input.pitch * FLIGHT.pitchRate * dt;
  if (input.pitch === 0) plane.pitch -= plane.pitch * FLIGHT.autoLevel * 0.8 * dt;
  // Lift: below stall speed the wing stops carrying, the nose droops and a warning sounds.
  const lift = clamp(plane.speed / FLIGHT.stallSpeed, 0, 1.35);
  plane.stalled = plane.speed < FLIGHT.stallSpeed;
  if (plane.stalled) plane.pitch -= (FLIGHT.stallSpeed - plane.speed) * 0.012 * dt;
  // Speed: thrust forward, gravity along the flight path, quadratic drag.
  const thrust = plane.throttle * FLIGHT.thrust;
  const gravityAlong = -Math.sin(plane.pitch) * FLIGHT.gravity * 0.6;
  const drag = FLIGHT.drag * plane.speed * plane.speed;
  plane.speed = clamp(plane.speed + (thrust * lift + gravityAlong - drag) * dt, 0, FLIGHT.maxSpeed);
  // Turn: banked lift pulls the heading round, harder at speed.
  const turn = Math.sin(plane.bank) * (FLIGHT.gravity / Math.max(plane.speed, 30)) * FLIGHT.turnFactor * 2.2;
  plane.heading += turn * dt;
  // Vertical speed follows the flight path; a stalled wing loses height fast.
  plane.vy = Math.sin(plane.pitch) * plane.speed * 0.62 - (plane.stalled ? (FLIGHT.stallSpeed - plane.speed) * 0.5 : 0);
  plane.alt += plane.vy * dt;
  // Fuel: idle flow plus the throttle's.
  plane.fuel = clamp(plane.fuel - (FLIGHT.fuelIdle + plane.throttle * FLIGHT.fuelBurn) * dt * 12, 0, 100);
  // Move along the heading.
  plane.x += Math.sin(plane.heading) * plane.speed * dt;
  plane.z += Math.cos(plane.heading) * plane.speed * dt;
  // Stay in the archipelago: a soft wall at its edge.
  const half = WORLD / 2 - 200;
  if (plane.x < -half || plane.x > half || plane.z < -half || plane.z > half) {
    plane.x = clamp(plane.x, -half, half);
    plane.z = clamp(plane.z, -half, half);
    if (plane.lastEvent !== 'edge') plane.lastEvent = 'edge';
  }
  // ---- contact
  const ground = heightAt(plane.x, plane.z);
  const water = ground < 0.5;
  const clearance = plane.alt - Math.max(ground, 0);
  let event = '';
  if (plane.onGround) {
    // Rolling out: brake with Space, otherwise friction; the strip holds a straight line.
    plane.heading += (RUNWAY.heading - plane.heading) * 0.8 * dt;
    const decel = FLIGHT.groundFriction + (input.brake ? FLIGHT.brake : 0);
    plane.speed = Math.max(0, plane.speed - decel * dt);
    plane.alt = ground;
    plane.pitch -= plane.pitch * 2 * dt;
    plane.bank -= plane.bank * 3 * dt;
    if (plane.speed > 30 && plane.throttle > 0.5 && Math.abs(plane.pitch) > 0.05) {
      plane.onGround = false; // flying again
    }
    return event;
  }
  if (clearance > 1.2) {
    plane.touched = false;
    return event;
  }
  // Touchdown or impact.
  const sink = -plane.vy;
  const onStrip = Math.abs(plane.x - RUNWAY.x) < RUNWAY.w / 2 + 6 && plane.z > RUNWAY.threshold - 20 && plane.z < RUNWAY.end + 20;
  const aligned = Math.abs(Math.atan2(Math.sin(plane.heading - RUNWAY.heading), Math.cos(plane.heading - RUNWAY.heading))) < FLIGHT.landingAlign;
  const gentle = sink < FLIGHT.landingSink && Math.abs(plane.bank) < 0.4;
  if (water) {
    if (sink < 5 && plane.speed < 70) {
      plane.alt = 8;
      plane.vy = 3;
      plane.hull -= 22;
      event = 'water';
      if (plane.hull <= 0) {
        plane.crashed = true;
        plane.crashReason = 'THE SEA WON';
        return 'crash';
      }
      return event;
    }
    plane.crashed = true;
    plane.crashReason = 'SPLASHED INTO THE SEA';
    return 'crash';
  }
  if (onStrip && gentle && aligned && plane.speed < 130) {
    plane.onGround = true;
    plane.landed = true;
    plane.alt = ground;
    plane.vy = 0;
    plane.pitch = 0;
    plane.bank = 0;
    plane.lastEvent = 'landed';
    return 'landed';
  }
  if (sink > FLIGHT.crashImpact || plane.speed > 150) {
    plane.crashed = true;
    plane.crashReason = onStrip ? 'HARD LANDING' : 'HIT THE ROCKS';
    return 'crash';
  }
  // A heavy but survivable contact: bounce, lose hull, keep flying.
  plane.hull -= (sink - FLIGHT.hardImpact) * 6 + 8;
  plane.alt = Math.max(ground, 0) + 6;
  plane.vy = 4;
  plane.pitch = Math.max(plane.pitch, 0.08);
  plane.speed *= 0.55;
  plane.touched = true;
  if (plane.hull <= 0) {
    plane.crashed = true;
    plane.crashReason = 'THE HULL GAVE WAY';
    return 'crash';
  }
  return 'touch';
}

/** Refuel and repair after a successful landing, ready for the next leg. */
export function servicePlane(plane) {
  plane.fuel = 100;
  plane.hull = Math.min(FLIGHT.hullMax, plane.hull + 25);
  plane.onGround = false;
  plane.landed = false;
  plane.touched = false;
  plane.crashed = false;
}

/** Altitude above the sea, in feet, for the instruments. */
export const feet = (plane) => Math.round(plane.alt * 3.28084);

/** Ground speed in knots. */
export const knots = (plane) => Math.round(plane.speed * 1.94384);

/** Heading as a compass bearing in degrees, 0..359. */
export function bearing(heading) {
  const deg = (heading * 180) / Math.PI;
  return ((Math.round(deg) % 360) + 360) % 360;
}
