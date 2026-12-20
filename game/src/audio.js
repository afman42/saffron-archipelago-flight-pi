// Procedural sound: a buzzing engine that follows throttle and speed, wind over the wings, a
// rising chime for a scored target and a low thud for a bad touchdown. Nothing is fetched; every
// sound is an oscillator or a buffer of noise, and the context only starts after a key or click.

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineGain = null;
  let engineOsc = null;
  let engineSub = null;
  let engineFilter = null;
  let windGain = null;
  let muted = false;
  const ensure = () => {
    if (ctx !== null) return ctx;
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
    // Engine: a sawtooth and a sub sine through a lowpass.
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 70;
    engineSub = ctx.createOscillator();
    engineSub.type = 'triangle';
    engineSub.frequency.value = 35;
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter);
    engineSub.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();
    engineSub.start();
    // Wind: looping filtered noise.
    const frames = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < frames; i += 1) {
      last = last * 0.92 + (Math.random() * 2 - 1) * 0.08;
      data[i] = last;
    }
    const wind = ctx.createBufferSource();
    wind.buffer = buffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 900;
    windFilter.Q.value = 0.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    wind.start();
    return ctx;
  };
  return {
    /** Start (or resume) the context; call from the first key or click. */
    unlock() {
      ensure();
      if (ctx !== null && ctx.state === 'suspended') ctx.resume();
    },
    /** Follow the plane: engine pitch and wind rise with speed and throttle. */
    update(plane) {
      if (ctx === null || muted) return;
      const speed = plane.speed;
      const target = 0.05 + plane.throttle * 0.12 + speed * 0.0006;
      engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.12);
      engineOsc.frequency.setTargetAtTime(58 + speed * 1.15 + plane.throttle * 34, ctx.currentTime, 0.1);
      engineSub.frequency.setTargetAtTime(28 + speed * 0.55, ctx.currentTime, 0.1);
      engineFilter.frequency.setTargetAtTime(300 + plane.throttle * 900 + speed * 4, ctx.currentTime, 0.15);
      windGain.gain.setTargetAtTime(Math.min(0.16, speed * 0.0014), ctx.currentTime, 0.2);
    },
    /** A short two-note chime for a ring, a landing or a parcel. */
    chime(high = false) {
      if (ctx === null || muted) return;
      const now = ctx.currentTime;
      [0, 0.09].forEach((delay, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = (high ? 880 : 660) * (i === 0 ? 1 : 1.5);
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.22, now + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.28);
        osc.connect(gain);
        gain.connect(master);
        osc.start(now + delay);
        osc.stop(now + delay + 0.3);
      });
    },
    /** A low thud for a heavy touch or a crash. */
    thud() {
      if (ctx === null || muted) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.32);
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + 0.36);
    },
    setMuted(value) {
      muted = value;
      if (ctx !== null) master.gain.setTargetAtTime(muted ? 0 : 0.35, ctx.currentTime, 0.05);
    },
    get muted() {
      return muted;
    },
  };
}
