// Sound — one job: procedural WebAudio (ACE-Step intent: a generated theme
// + engine/wind bed, zero audio assets). Marimba-ish pluck melody over a
// soft pad; engine pitch follows throttle, wind follows airspeed.
SP.sound = (function () {
  let ctx = null, master = null, engineOsc = null, engineGain = null,
    windSrc = null, windGain = null, musicTimer = null, muted = false;
  const SCALE = [261.6, 293.7, 329.6, 392.0, 440.0, 523.3, 587.3, 659.3];
  const MELODY = [4, 5, 7, 5, 4, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, -1,
                  4, 5, 7, 8 - 1, 5, 4, 5, 3, 2, 3, 4, 2, 1, 0, 1, -1];
  function ensure() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return true; }
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { return false; }
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.85;
    master.connect(ctx.destination);
    // engine: sawtooth + lowpass, pitch from throttle
    engineOsc = ctx.createOscillator(); engineOsc.type = "sawtooth";
    engineOsc.frequency.value = 62;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(lp); lp.connect(engineGain); engineGain.connect(master);
    engineOsc.start();
    // wind: filtered noise, gain from airspeed
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
    bp.frequency.value = 700; bp.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    windSrc.connect(bp); bp.connect(windGain); windGain.connect(master);
    windSrc.start();
    return true;
  }
  function pluck(freq, when, vol) {
    const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.value = freq * 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.85);
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(master);
    o.start(when); o2.start(when); o.stop(when + 0.9); o2.stop(when + 0.9);
  }
  function startMusic() {
    if (!ensure() || musicTimer) return;
    let step = 0;
    const tick = function () {
      if (!ctx) return;
      const now = ctx.currentTime + 0.06;
      const note = MELODY[step % MELODY.length];
      if (note >= 0) pluck(SCALE[Math.min(note, SCALE.length - 1)], now, 0.16);
      if (step % 8 === 0) pluck(SCALE[0] / 2, now, 0.12);       // bass root
      if (step % 16 === 8) pluck(SCALE[3] / 2, now, 0.1);
      step++;
    };
    tick();
    musicTimer = setInterval(tick, 340);
  }
  function setFlight(throttle, speed, flying) {
    if (!ctx) return;
    const t = ctx.currentTime;
    engineOsc.frequency.setTargetAtTime(52 + throttle * 88, t, 0.08);
    engineGain.gain.setTargetAtTime(flying ? 0.028 + throttle * 0.05 : 0, t, 0.15);
    windGain.gain.setTargetAtTime(flying ? Math.min(0.11, speed * 0.0014) : 0, t, 0.2);
  }
  function blip(freq, dur, type, vol, slideTo) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type || "sine"; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol || 0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  return {
    start: function () { if (ensure()) startMusic(); },
    setFlight: setFlight,
    drop: function () { blip(620, 0.35, "sine", 0.16, 240); },
    chute: function () { blip(320, 0.18, "triangle", 0.12, 520); },
    stamp: function () { // delivery stamp thump + chime arpeggio
      blip(120, 0.22, "sine", 0.3, 55);
      if (!ctx) return;
      const t = ctx.currentTime;
      [523.3, 659.3, 784.0, 1046.5].forEach(function (f, i) { pluck(f, t + i * 0.09, 0.18); });
    },
    ring: function () { blip(880, 0.3, "triangle", 0.18, 1320); },
    stall: function () { blip(196, 0.28, "square", 0.07); },
    thump: function (hard) { blip(hard ? 70 : 95, 0.3, "sine", hard ? 0.34 : 0.2, 42); },
    crash: function () { blip(160, 0.7, "sawtooth", 0.22, 38); },
    click: function () { blip(740, 0.07, "triangle", 0.1); },
    toggleMute: function () {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.85;
      return muted;
    }
  };
})();
