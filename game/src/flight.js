// Flight model — one job: how the plane flies.
// Arcade lift/stall: thrust vs drag, gravity trades speed for height,
// bank turns, stall when slow + nose-up. Cargo weight is the difficulty
// dial: every parcel dropped raises top speed, lowers stall speed and
// fuel burn, and sharpens the turn — lighter and faster, harder to aim.
SP.flight = (function () {
  function create(planeDef, route, seed, upgrades) {
    const up = upgrades || {};
    const rand = SP.rng(seed);
    // Ski takeoff sequence: every route starts parked on the snow runway
    // at Post Office Isle. Throttle up, ski spray, rotate, lift-off rated.
    const home = SP.ISLANDS[0], ra = home.runwayAngle || Math.PI / 2.6;
    const sx = home.x - Math.sin(ra) * 95, sz = home.z - Math.cos(ra) * 95;
    return {
      def: planeDef, route: route,
      pos: new THREE.Vector3(sx, SP.world.groundHeight(sx, sz) + 4.7, sz),
      heading: ra, pitch: 0, roll: 0, speed: 0, throttle: 0,
      phase: "takeoff", gearDown: true, takeoffDist: 0, liftRating: null,
      fuel: route.fuel + (up.fuel ? 25 : 0), damage: 0, flaps: false, upgrades: up,
      parcelsLeft: route.drops.length, parcelsTotal: route.drops.length,
      onGround: true, crashed: false, stall: false, sinkRate: 0,
      wind: { dir: rand() * 6.28, speed: route.wind, gust: route.gust,
              gustNow: 0, phase: rand() * 100 },
      dropTimer: 0, airTime: 0
    };
  }
  function mass(f) { // parcel types: heavy crate you feel, fragile you don't
    let m = f.def.mass;
    const cargoMul = f.upgrades && f.upgrades.cargo ? 0.8 : 1; // Bay Rack
    for (let i = f.parcelsTotal - f.parcelsLeft; i < f.parcelsTotal; i++)
      m += SP.PARCEL_TYPES[i % SP.PARCEL_TYPES.length].mass * cargoMul;
    return m;
  }
  function stallSpeed(f) {
    return f.def.stall * Math.sqrt(mass(f) / f.def.mass) * (f.flaps ? 0.82 : 1) *
      (f.upgrades && f.upgrades.canopy ? 0.96 : 1); // Storm Canopy
  }
  function topSpeed(f) { // lighter = faster: the hook, in the physics
    return f.def.topSpeed * (f.upgrades && f.upgrades.engine ? 1.09 : 1) *
      (1 + (f.parcelsTotal - f.parcelsLeft) * 0.045) /
      Math.sqrt(mass(f) / f.def.mass); // Twin Boost: +9%
  }
  // input: {pitch:-1..1, roll:-1..1, throttleDelta} — events out via cb
  function step(f, input, dt, t, cb) {
    if (f.crashed) return;
    f.airTime += dt;
    f.dropTimer = Math.max(0, f.dropTimer - dt);
    // wind gusts: seeded, smooth, visible on windsocks before they bite
    const w = f.wind;
    w.gustNow = w.gust * (f.upgrades && f.upgrades.canopy ? 0.55 : 1) *
      Math.max(0, Math.sin(t * 0.55 + w.phase) * Math.sin(t * 0.23 + w.phase * 2));
    const windVec = new THREE.Vector3(Math.sin(w.dir), 0, Math.cos(w.dir))
      .multiplyScalar(w.speed + w.gustNow);
    // controls answer at every speed, authority fades near the stall
    const authority = THREE.MathUtils.clamp(f.speed / (stallSpeed(f) * 1.7), 0.35, 1);
    f.roll += (input.roll * 1.05 - f.roll) * (1 - Math.exp(-4.2 * dt));
    f.pitch += input.pitch * 0.85 * authority * dt;
    f.pitch = THREE.MathUtils.clamp(f.pitch, -0.62, 0.58);
    if (f.onGround && f.speed < stallSpeed(f)) f.pitch = Math.min(f.pitch, 0.03);
    if (Math.abs(input.pitch) < 0.05)
      f.pitch += (0.01 - f.pitch) * (1 - Math.exp(-0.7 * dt)); // gentle trim
    f.throttle = THREE.MathUtils.clamp(f.throttle + input.throttleDelta * dt, 0, 1);
    if (f.fuel <= 0) f.throttle = Math.max(0, f.throttle - dt * 0.8);
    // speed: thrust chases a target set by throttle, pitch and weight
    const target = f.onGround
      ? topSpeed(f) * 1.08 * f.throttle // ski roll: no throttle, no creep
      : topSpeed(f) * (0.32 + 0.78 * f.throttle) - Math.sin(f.pitch) * 34 * mass(f);
    f.speed += (target - f.speed) * (1 - Math.exp(-(f.upgrades && f.upgrades.engine ? 0.72 : 0.55) * dt));
    f.speed = Math.max(f.onGround ? 0 : 6, f.speed);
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
    f.heading += turnRate * dt *
      (f.onGround ? Math.min(0.5, f.speed / 60) : 1); // ski steering is lazy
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
    if (f.fuel > 0) {
      f.fuel = Math.max(0, f.fuel - dt * (0.16 + f.throttle * 0.85) * mass(f));
      if (f.fuel <= 0 && cb.onFuelOut) cb.onFuelOut();
    }
    // ground contact: runway/terrain height from the world
    const ground = SP.world.groundHeight(f.pos.x, f.pos.z);
    const floorY = Math.max(ground, 0.4) + 4.7; // ski-leg height (sole at -4.67)
    if (f.pos.y <= floorY + 0.35 && f.sinkRate <= 2.5) {
      const sink = -f.sinkRate;
      const onRunway = isOnRunway(f.pos);
      if (!f.onGround) {
        f.onGround = true; f.gearDown = true;
        const gear = f.upgrades && f.upgrades.legs; // Ski-Legs+ upgrade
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
      // ski ground roll: spray behind the skis, friction settles the roll
      if (f.speed > 7 && cb.onSkiSpray) cb.onSkiSpray(f.speed);
      f.takeoffDist += f.speed * dt;
      f.speed = Math.max(0, f.speed - dt * (f.throttle > 0.55 ? -7 : 13));
      const rotate = input.pitch > 0.2 || f.speed > stallSpeed(f) * 1.3;
      if (f.throttle > 0.7 && f.speed > stallSpeed(f) * 1.08 && rotate) {
        f.onGround = false; f.pitch = 0.17; // rotate + lift off the snow
        const smooth = f.speed < stallSpeed(f) * 1.38 && f.takeoffDist < 210;
        f.liftRating = f.phase === "takeoff" ? (smooth ? "SMOOTH LIFT-OFF" : "FIRM LIFT-OFF") : null;
        const wasTakeoff = f.phase === "takeoff";
        f.phase = "flight";
        if (cb.onTakeoff) cb.onTakeoff({ speed: f.speed, dist: f.takeoffDist,
          rating: f.liftRating, first: wasTakeoff });
        f.takeoffDist = 0;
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
