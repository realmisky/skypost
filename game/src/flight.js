// Flight model — one job: how the plane flies.
// Arcade lift/stall: thrust vs drag, gravity trades speed for height,
// bank turns, stall when slow + nose-up. Cargo weight is the difficulty
// dial: every parcel dropped raises top speed, lowers stall speed and
// fuel burn, and sharpens the turn — lighter and faster, harder to aim.
SP.flight = (function () {
  function create(planeDef, route, seed, upgrades) {
    const up = upgrades || {};
    const rand = SP.rng(seed);
    return {
      def: planeDef, route: route,
      pos: new THREE.Vector3(-260, 130, 190),
      heading: Math.atan2(420 - (-260), -260 - 190), // toward Palm Cay
      pitch: 0.02, roll: 0, speed: 44, throttle: 0.62,
      fuel: route.fuel + (up.tank ? 25 : 0), damage: 0, flaps: false, upgrades: up,
      parcelsLeft: route.drops.length, parcelsTotal: route.drops.length,
      onGround: false, crashed: false, stall: false, sinkRate: 0,
      wind: { dir: rand() * 6.28, speed: route.wind, gust: route.gust,
              gustNow: 0, phase: rand() * 100 },
      dropTimer: 0, airTime: 0
    };
  }
  function mass(f) { // parcel types: heavy crate you feel, fragile you don't
    let m = f.def.mass;
    for (let i = f.parcelsTotal - f.parcelsLeft; i < f.parcelsTotal; i++)
      m += SP.PARCEL_TYPES[i % SP.PARCEL_TYPES.length].mass;
    return m;
  }
  function stallSpeed(f) {
    return f.def.stall * Math.sqrt(mass(f) / f.def.mass) * (f.flaps ? 0.82 : 1) *
      (f.upgrades && f.upgrades.flaps ? 0.9 : 1); // Snow Flaps upgrade
  }
  function topSpeed(f) { // lighter = faster: the hook, in the physics
    return f.def.topSpeed * (1 + (f.parcelsTotal - f.parcelsLeft) * 0.045) /
      Math.sqrt(mass(f) / f.def.mass);
  }
  // input: {pitch:-1..1, roll:-1..1, throttleDelta} — events out via cb
  function step(f, input, dt, t, cb) {
    if (f.crashed) return;
    f.airTime += dt;
    f.dropTimer = Math.max(0, f.dropTimer - dt);
    // wind gusts: seeded, smooth, visible on windsocks before they bite
    const w = f.wind;
    w.gustNow = w.gust * Math.max(0, Math.sin(t * 0.55 + w.phase) *
      Math.sin(t * 0.23 + w.phase * 2)) ;
    const windVec = new THREE.Vector3(Math.sin(w.dir), 0, Math.cos(w.dir))
      .multiplyScalar(w.speed + w.gustNow);
    // controls answer at every speed, authority fades near the stall
    const authority = THREE.MathUtils.clamp(f.speed / (stallSpeed(f) * 1.7), 0.35, 1);
    f.roll += (input.roll * 1.05 - f.roll) * (1 - Math.exp(-4.2 * dt));
    f.pitch += input.pitch * 0.85 * authority * dt;
    f.pitch = THREE.MathUtils.clamp(f.pitch, -0.62, 0.58);
    if (Math.abs(input.pitch) < 0.05)
      f.pitch += (0.01 - f.pitch) * (1 - Math.exp(-0.7 * dt)); // gentle trim
    f.throttle = THREE.MathUtils.clamp(f.throttle + input.throttleDelta * dt, 0, 1);
    if (f.fuel <= 0) f.throttle = Math.max(0, f.throttle - dt * 0.8);
    // speed: thrust chases a target set by throttle, pitch and weight
    const target = topSpeed(f) * (0.32 + 0.78 * f.throttle) -
      Math.sin(f.pitch) * 34 * mass(f);
    f.speed += (target - f.speed) * (1 - Math.exp(-0.55 * dt));
    f.speed = Math.max(6, f.speed);
    // stall: slow + nose-up, nose drops, controls mush (warning is an event)
    const wasStall = f.stall;
    f.stall = f.speed < stallSpeed(f) && !f.onGround;
    if (f.stall) {
      f.pitch -= dt * 0.55;
      f.roll += Math.sin(t * 7) * dt * 0.35; // wing rock
      if (!wasStall && cb.onStall) cb.onStall();
    }
    // bank-to-turn, tighter when light
    const turnRate = Math.sin(f.roll) * 0.62 * f.def.turn *
      (44 / Math.max(26, f.speed)) * authority / Math.sqrt(mass(f) / f.def.mass);
    f.heading += turnRate * dt;
    // velocity: forward along heading/pitch + wind drift
    const fwd = new THREE.Vector3(
      Math.sin(f.heading) * Math.cos(f.pitch),
      Math.sin(f.pitch) * (f.stall ? 0.35 : 1) - (f.stall ? 0.16 : 0),
      Math.cos(f.heading) * Math.cos(f.pitch));
    const vel = fwd.multiplyScalar(f.speed).add(windVec.multiplyScalar(0.55));
    const prevY = f.pos.y;
    f.pos.addScaledVector(vel, dt);
    f.sinkRate = (f.pos.y - prevY) / Math.max(dt, 0.001);
    f.pos.y = Math.min(f.pos.y, 520); // soft ceiling inside the chain
    // fuel burn scales with throttle and weight: heavy post drinks
    if (f.fuel > 0 && !f.onGround) {
      f.fuel = Math.max(0, f.fuel - dt * (0.16 + f.throttle * 0.85) * mass(f));
      if (f.fuel <= 0 && cb.onFuelOut) cb.onFuelOut();
    }
    // ground contact: runway/terrain height from the world
    const ground = SP.world.groundHeight(f.pos.x, f.pos.z);
    const floorY = Math.max(ground, 0.4) + 4.6; // gear height
    if (f.pos.y <= floorY) {
      const sink = -f.sinkRate;
      const onRunway = isOnRunway(f.pos);
      if (!f.onGround) {
        f.onGround = true;
        const gear = f.upgrades && f.upgrades.gear; // Ski Gear+ upgrade
        const hard = sink > (gear ? 17 : 13) || Math.abs(f.roll) > 0.5;
        const crash = sink > (gear ? 25 : 21) || (ground < 0.5 && sink > 9) || Math.abs(f.roll) > 0.85;
        if (crash) { f.crashed = true; f.damage = 100; if (cb.onCrash) cb.onCrash(sink); }
        else {
          if (hard) f.damage = Math.min(100, f.damage + sink * (gear ? 0.8 : 1.6));
          if (cb.onTouchdown) cb.onTouchdown({ sink: sink, speed: f.speed,
            roll: f.roll, onRunway: onRunway, hard: hard });
        }
      }
      f.pos.y = floorY;
      f.pitch += (0 - f.pitch) * (1 - Math.exp(-6 * dt));
      f.roll += (0 - f.roll) * (1 - Math.exp(-6 * dt));
      // ground roll friction (Jolt technique: settle, don't teleport-stop)
      f.speed = Math.max(0, f.speed - dt * (f.throttle > 0.55 ? -7 : 13));
      if (f.throttle > 0.72 && f.speed > stallSpeed(f) * 1.12) {
        f.onGround = false; // take off again
        if (cb.onTakeoff) cb.onTakeoff();
      }
    } else if (f.onGround && f.pos.y > floorY + 3) {
      f.onGround = false;
    }
  }
  function isOnRunway(pos) {
    for (const idx of [0, SP.ISLANDS.length - 1]) {
      const isl = SP.ISLANDS[idx];
      const dx = pos.x - isl.x, dz = pos.z - isl.z;
      const a = isl.runwayAngle || 0;
      const along = dx * Math.sin(a) + dz * Math.cos(a);
      const across = dx * Math.cos(a) - dz * Math.sin(a);
      if (Math.abs(along) < 128 && Math.abs(across) < 21) return true;
    }
    return false;
  }
  function headingDeg(f) {
    return ((f.heading * 180 / Math.PI) % 360 + 360) % 360;
  }
  return { create: create, step: step, mass: mass, stallSpeed: stallSpeed,
    topSpeed: topSpeed, isOnRunway: isOnRunway, headingDeg: headingDeg };
})();
