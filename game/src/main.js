// SKYPOST main — one job: game loop, camera, missions, scoring.
// Camera-systems: chase leads with heading/velocity look-ahead, frame-rate
// independent smoothing 1-exp(-rate*dt), deadzone, partial bank roll,
// bounded speed FOV. Game-feel: trauma-squared shake, event-driven juice.
(function () {
  const params = new URLSearchParams(location.search);
  const SHOT = params.get("shot"); // cover|cockpit|ring|delivered (real renders)
  const FAST = Math.min(6, Math.max(1, parseFloat(params.get("fast") || "1") || 1)); // QA time scale
  const canvas = document.getElementById("gl");
  const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SP.PALETTE.sky);
  scene.fog = new THREE.Fog(SP.PALETTE.horizon, 900, 5200);
  const camera = new THREE.PerspectiveCamera(58, 1, 0.5, 9000);
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize); resize();

  SP.world.build(scene);
  SP.parcels.init(scene);

  // ---------- persistent stamps / unlocks ----------
  let meta = { stamps: 0, coins: 0, best: {}, achievements: {}, upgrades: {},
    equipped: {}, paints: {}, paint: "cyan", settings: { sound: true, bigHud: false } };
  try { meta = Object.assign(meta, JSON.parse(localStorage.getItem("skypost_meta") || "{}")); } catch (e) {}
  for (const k of ["upgrades", "equipped", "paints", "best", "achievements"])
    if (!meta[k]) meta[k] = {};
  if (typeof meta.coins !== "number") meta.coins = 0;
  for (const pair of [["tank", "fuel"], ["gear", "legs"], ["rack", "cargo"]]) {
    if (meta.upgrades[pair[0]]) meta.upgrades[pair[1]] = true;
    if (meta.equipped[pair[0]]) meta.equipped[pair[1]] = true;
  }
  function equippedUpgrades() { // only equipped upgrades touch the flight model
    const out = {};
    for (const u of SP.UPGRADES) if (meta.equipped[u.id]) out[u.id] = true;
    return out;
  }
  function currentPaint() {
    return SP.PAINTS.find(function (x) { return x.id === meta.paint; }) || SP.PAINTS[0];
  }
  function saveMeta() { try { localStorage.setItem("skypost_meta", JSON.stringify(meta)); } catch (e) {} }

  // ---------- state ----------
  let selRoute = 0, selPlane = 0;
  let planeMesh = null, cockpit = null, flight = null;
  let mode = "title"; // title | flight | pause | results | hangar | records
  let freeFlight = false;
  let camMode = "chase"; // chase | cockpit
  let score = 0, dropsDone = 0, dropsScored = 0, ringsPassed = 0;
  let dropIndex = 0, routeDone = false, landedScored = false;
  let trauma = 0, hitStopUntil = 0, stampSquash = 0, legSquash = 0, gearAnim = 1;
  let targetBeacon = null, guideArrow = null;
  const camPos = new THREE.Vector3(-330, 165, 300);
  const camLook = new THREE.Vector3(0, 90, 0);
  const keys = {};
  let mouseSteer = { x: 0, y: 0, active: false };

  // Snow spray: pooled points kicked up by the skis on the takeoff roll,
  // touchdown burst scaled by sink rate, landing roll. Pure feedback.
  const SPRAY_N = 700;
  const sprayPos = new Float32Array(SPRAY_N * 3), sprayVel = new Float32Array(SPRAY_N * 3);
  const sprayLife = new Float32Array(SPRAY_N);
  let sprayIdx = 0, sprayClock = 0;
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute("position", new THREE.BufferAttribute(sprayPos, 3));
  const sprayCanvas = document.createElement("canvas");
  sprayCanvas.width = sprayCanvas.height = 64;
  const sg = sprayCanvas.getContext("2d");
  const grad = sg.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255,255,255,0.95)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  sg.fillStyle = grad; sg.fillRect(0, 0, 64, 64);
  const spray = new THREE.Points(sprayGeo, new THREE.PointsMaterial({
    color: 0xffffff, size: 1.15, transparent: true, opacity: 0.8,
    depthWrite: false, map: new THREE.CanvasTexture(sprayCanvas) }));
  spray.frustumCulled = false; scene.add(spray);
  for (let i = 0; i < SPRAY_N; i++) sprayPos[i * 3 + 1] = -999;
  function emitSpray(origin, back, count, power) {
    for (let n = 0; n < count; n++) {
      const i = sprayIdx; sprayIdx = (sprayIdx + 1) % SPRAY_N;
      sprayPos[i * 3] = origin.x + (Math.random() - 0.5) * 7;
      sprayPos[i * 3 + 1] = origin.y - 4.2 + Math.random() * 0.8;
      sprayPos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 7;
      sprayVel[i * 3] = back.x * power * (0.5 + Math.random()) + (Math.random() - 0.5) * 7;
      sprayVel[i * 3 + 1] = 3 + Math.random() * power * 0.55;
      sprayVel[i * 3 + 2] = back.z * power * (0.5 + Math.random()) + (Math.random() - 0.5) * 7;
      sprayLife[i] = 0.7 + Math.random() * 0.7;
    }
  }
  function updateSpray(dt) {
    for (let i = 0; i < SPRAY_N; i++) {
      if (sprayLife[i] <= 0) continue;
      sprayLife[i] -= dt;
      sprayVel[i * 3 + 1] -= 13 * dt;
      sprayPos[i * 3] += sprayVel[i * 3] * dt;
      sprayPos[i * 3 + 1] += sprayVel[i * 3 + 1] * dt;
      sprayPos[i * 3 + 2] += sprayVel[i * 3 + 2] * dt;
      if (sprayLife[i] <= 0) sprayPos[i * 3 + 1] = -999;
    }
    sprayGeo.attributes.position.needsUpdate = true;
  }
  function skiSpray(speed, burst) {
    if (!flight) return;
    const back = new THREE.Vector3(-Math.sin(flight.heading), 0, -Math.cos(flight.heading));
    emitSpray(flight.pos, back, burst || 3, Math.min(17, 4 + speed * 0.32));
  }
  // Speed streaks + cyan exhaust trail + celebration confetti: event/speed
  // driven juice that reads in a still frame (game-feel: layers on the
  // working mechanic, never changes outcome, returns to rest).
  const STREAK_N = 110;
  const streakPos = new Float32Array(STREAK_N * 6);
  const streakSeed = [];
  for (let i = 0; i < STREAK_N; i++) {
    const a = Math.random() * 6.283, r = 9 + Math.random() * 26;
    streakSeed.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.55,
      z: (Math.random() - 0.5) * 90, len: 5 + Math.random() * 9 });
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
  const streakMat = new THREE.LineBasicMaterial({ color: 0xeaf9ff,
    transparent: true, opacity: 0 });
  const streaks = new THREE.LineSegments(streakGeo, streakMat);
  streaks.frustumCulled = false; scene.add(streaks);
  const TRAIL_N = 420;
  const trailPos = new Float32Array(TRAIL_N * 3), trailLife = new Float32Array(TRAIL_N);
  let trailIdx = 0, trailClock = 0;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({
    color: 0x54e0ff, size: 2.6, transparent: true, opacity: 0.75,
    depthWrite: false, map: new THREE.CanvasTexture(sprayCanvas) }));
  trail.frustumCulled = false; scene.add(trail);
  for (let i = 0; i < TRAIL_N; i++) trailPos[i * 3 + 1] = -999;
  function emitTrail(origin, back, count, spread) {
    for (let n = 0; n < count; n++) {
      const i = trailIdx; trailIdx = (trailIdx + 1) % TRAIL_N;
      trailPos[i * 3] = origin.x + back.x * n * 1.4 + (Math.random() - 0.5) * spread;
      trailPos[i * 3 + 1] = origin.y - 1 + (Math.random() - 0.5) * spread * 0.6;
      trailPos[i * 3 + 2] = origin.z + back.z * n * 1.4 + (Math.random() - 0.5) * spread;
      trailLife[i] = 0.55 + Math.random() * 0.5;
    }
  }
  const CONF_N = 260;
  const confPos = new Float32Array(CONF_N * 3), confVel = new Float32Array(CONF_N * 3);
  const confCol = new Float32Array(CONF_N * 3), confLife = new Float32Array(CONF_N);
  const confPalette = [[1, 0.82, 0.25], [0.3, 0.85, 1], [1, 0.35, 0.3], [0.45, 0.95, 0.55]];
  const confGeo = new THREE.BufferGeometry();
  confGeo.setAttribute("position", new THREE.BufferAttribute(confPos, 3));
  confGeo.setAttribute("color", new THREE.BufferAttribute(confCol, 3));
  const confetti = new THREE.Points(confGeo, new THREE.PointsMaterial({
    size: 0.85, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
  confetti.frustumCulled = false; scene.add(confetti);
  for (let i = 0; i < CONF_N; i++) confPos[i * 3 + 1] = -999;
  function burstConfetti(origin) {
    for (let i = 0; i < CONF_N; i++) {
      confPos[i * 3] = origin.x + (Math.random() - 0.5) * 26;
      confPos[i * 3 + 1] = origin.y + 6 + Math.random() * 16;
      confPos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 26;
      confVel[i * 3] = (Math.random() - 0.5) * 16;
      confVel[i * 3 + 1] = 9 + Math.random() * 15;
      confVel[i * 3 + 2] = (Math.random() - 0.5) * 16;
      const c = confPalette[i % confPalette.length];
      confCol[i * 3] = c[0]; confCol[i * 3 + 1] = c[1]; confCol[i * 3 + 2] = c[2];
      confLife[i] = 1.6 + Math.random() * 1.6;
    }
    confGeo.attributes.color.needsUpdate = true;
  }
  function updateJuice(dt) {
    if (!flight) { streakMat.opacity = 0; return; }
    const f = flight;
    const fwd = new THREE.Vector3(Math.sin(f.heading), 0, Math.cos(f.heading));
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const speedK = THREE.MathUtils.clamp((f.speed - 34) / 34, 0, 1);
    streakMat.opacity = f.onGround ? 0 : speedK * 0.85;
    for (let i = 0; i < STREAK_N; i++) {
      const s = streakSeed[i];
      s.z -= dt * (26 + f.speed * 1.5);
      if (s.z < -55) s.z += 110;
      const bx = f.pos.x + side.x * s.x + fwd.x * s.z;
      const by = f.pos.y + s.y, bz = f.pos.z + side.z * s.x + fwd.z * s.z;
      const len = s.len * (0.5 + speedK);
      streakPos[i * 6] = bx; streakPos[i * 6 + 1] = by; streakPos[i * 6 + 2] = bz;
      streakPos[i * 6 + 3] = bx - fwd.x * len;
      streakPos[i * 6 + 4] = by;
      streakPos[i * 6 + 5] = bz - fwd.z * len;
    }
    streakGeo.attributes.position.needsUpdate = true;
    if (!f.onGround && f.throttle > 0.25 && mode === "flight") {
      trailClock -= dt;
      if (trailClock <= 0) {
        emitTrail(f.pos.clone().addScaledVector(fwd, -9),
          fwd.clone().multiplyScalar(-1), 2, 3.2);
        trailClock = 0.03;
      }
    }
    for (let i = 0; i < TRAIL_N; i++) {
      if (trailLife[i] <= 0) continue;
      trailLife[i] -= dt;
      trailPos[i * 3 + 1] += dt * 2.2;
      if (trailLife[i] <= 0) trailPos[i * 3 + 1] = -999;
    }
    trailGeo.attributes.position.needsUpdate = true;
    for (let i = 0; i < CONF_N; i++) {
      if (confLife[i] <= 0) continue;
      confLife[i] -= dt;
      confVel[i * 3 + 1] -= 13 * dt;
      confPos[i * 3] += confVel[i * 3] * dt;
      confPos[i * 3 + 1] += confVel[i * 3 + 1] * dt;
      confPos[i * 3 + 2] += confVel[i * 3 + 2] * dt;
      if (confLife[i] <= 0) confPos[i * 3 + 1] = -999;
    }
    confGeo.attributes.position.needsUpdate = true;
  }
  function buildPlaneMesh() {
    if (planeMesh) scene.remove(planeMesh);
    planeMesh = SP.plane.build(SP.PLANES[selPlane], currentPaint());
    scene.add(planeMesh);
    if (!cockpit) { cockpit = SP.plane.buildCockpit(); scene.add(cockpit); }
    cockpit.visible = false;
  }
  function makeBeacon() {
    if (targetBeacon) scene.remove(targetBeacon);
    targetBeacon = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(5, 9, 260, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.28,
        depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 130;
    targetBeacon.add(beam);
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(9, 16, 4),
      SP.flatMat(SP.PALETTE.gold, { emissive: 0x8a5a00 }));
    chevron.rotation.x = Math.PI; chevron.position.y = 120;
    chevron.name = "chevron";
    targetBeacon.add(chevron);
    scene.add(targetBeacon);
    // floating guide arrow above the plane pointing at the target
    if (guideArrow) scene.remove(guideArrow);
    guideArrow = new THREE.Mesh(new THREE.ConeGeometry(1.35, 4.4, 4),
      SP.flatMat(SP.PALETTE.gold, { emissive: 0x8a5a00 }));
    scene.add(guideArrow);
  }
  function currentTarget() {
    if (!flight || dropIndex >= flight.route.drops.length)
      return SP.ISLANDS[SP.ISLANDS.length - 1]; // then: land at Home Field
    return SP.ISLANDS[flight.route.drops[dropIndex]];
  }
  function refreshStack() {
    // parcel stack shrinks with every drop + release squash (game-feel)
    const slots = planeMesh.userData.stackSlots;
    slots.forEach(function (s, i) { s.visible = i < flight.parcelsLeft; });
    stampSquash = 1;
  }
  function unlock(id) {
    if (!meta.achievements) meta.achievements = {};
    if (meta.achievements[id]) return;
    meta.achievements[id] = true; saveMeta();
    const a = SP.ACHIEVEMENTS.find(function (x) { return x.id === id; });
    if (a) SP.hud.toast("ACHIEVEMENT: " + a.name, 2400);
  }
  function missionText() {
    if (!flight) return "";
    if (flight.phase === "takeoff")
      return "SKI TAKEOFF — HOLD SHIFT, S TO ROTATE";
    if (freeFlight) return "FREE FLIGHT — EXPLORE THE SNOW CHAIN";
    if (dropIndex < flight.route.drops.length) {
      const isl = currentTarget();
      const d = Math.round(flight.pos.distanceTo(new THREE.Vector3(isl.x, flight.pos.y, isl.z)));
      const pt = SP.PARCEL_TYPES[dropIndex % SP.PARCEL_TYPES.length];
      return "DROP " + pt.name.toUpperCase() + " " + dropsDone + "/" + flight.route.drops.length +
        " · " + isl.name.toUpperCase() + " " + d + "M";
    }
    return "ALL PARCELS AWAY — SKI LANDING AT HOME FIELD";
  }
  function startRoute(routeIdx, planeIdx, opts) {
    freeFlight = !!(opts && opts.free);
    selRoute = routeIdx; selPlane = planeIdx;
    const route = SP.ROUTES[selRoute];
    buildPlaneMesh();
    makeBeacon();
    SP.parcels.clear();
    for (const r of SP.world.rings) { r.passed = false; r.group.visible = true; }
    flight = SP.flight.create(SP.PLANES[selPlane], route,
      SP.daySeed() + selRoute * 977, equippedUpgrades());
    if (freeFlight) flight.fuel = 999; // no fuel pressure, just explore
    score = 0; dropsDone = 0; dropsScored = 0; ringsPassed = 0;
    dropIndex = 0; routeDone = false; landedScored = false; trauma = 0;
    camMode = "chase";
    SP.world.setTimeOfDay(route.time);
    scene.background.set(route.time === "dusk" ? 0xf2a65e :
      route.time === "storm" ? 0x9fc4d4 : route.time === "dawn" ? 0xa8dcf2 : SP.PALETTE.sky);
    scene.fog.color.set(route.time === "dusk" ? 0xf7c98b : SP.PALETTE.horizon);
    refreshStack();
    mode = "flight";
    SP.hud.showScreen("flight");
    SP.hud.toast("SKI TAKEOFF — HOLD SHIFT, S TO ROTATE", 3200);
    if (SP.PLANES[selPlane].id === "cargo07") unlock("cargo07");
    if (route.id === "dawn") { // guided tutorial hints, first route
      setTimeout(function () { if (mode === "flight") SP.hud.toast("STEER WITH WASD — FOLLOW THE GOLD BEAM", 2600); }, 6000);
      setTimeout(function () { if (mode === "flight") SP.hud.toast("PRESS SPACE OVER THE RED RING TO DROP", 2600); }, 11000);
      setTimeout(function () { if (mode === "flight") SP.hud.toast("LIGHTER = FASTER. SKI LAND AT HOME FIELD LAST", 2600); }, 15000);
    }
    SP.sound.start();
  }
  function toTitle() {
    mode = "title";
    SP.world.setTimeOfDay("day");
    scene.background.set(SP.PALETTE.sky);
    scene.fog.color.set(SP.PALETTE.horizon);
    if (!planeMesh) buildPlaneMesh();
    if (!flight) { // title backdrop flight, posed over the chain
      flight = SP.flight.create(SP.PLANES[selPlane], SP.ROUTES[0], SP.daySeed());
      refreshStack();
    }
    SP.hud.buildTitle(selRoute, selPlane, meta.stamps,
      function (i) { selRoute = i; toTitle(); },
      function (i) { selPlane = i; buildPlaneMesh(); refreshStack(); toTitle(); },
      function () { startRoute(selRoute, selPlane); });
    SP.hud.showScreen("title");
  }
  function finishRoute(title, detail) {
    if (routeDone) return;
    routeDone = true; mode = "results";
    const frac = flight.route.drops.length ? dropsScored / flight.route.drops.length : 0;
    const stamps = title.indexOf("DELIVERED") === 0
      ? (frac >= 0.85 ? 3 : frac >= 0.55 ? 2 : 1) : 0;
    let coinsEarned = 0;
    if (stamps > 0) {
      meta.stamps += stamps;
      coinsEarned = stamps * 40 + Math.round(score / 50); // hangar currency
      meta.coins = (meta.coins || 0) + coinsEarned;
      saveMeta();
    }
    if (!freeFlight && score > 0) { // records keep every best, win or crash
      meta.best[flight.route.id] = Math.max(meta.best[flight.route.id] || 0, score);
      saveMeta();
    }
    SP.hud.showResults(title, score, stamps, detail +
      "<br>Parcels on target " + dropsScored + "/" + flight.route.drops.length +
      " · Rings " + ringsPassed + " · Fuel left " + Math.round(flight.fuel) + "%" +
       "<br>Total stamps ★ " + meta.stamps + " · Coins +" + coinsEarned +
      " (balance " + (meta.coins || 0) + ") — spend them in the HANGAR");
    SP.sound.setFlight(0, 0, false);
    if (stamps > 0) burstConfetti(flight.pos); // celebration burst
    if (stamps === 3) SP.sound.stamp();
  }
  // ---------- event juice (game-feel: feedback from events, not polling) ----------
  const flightCb = {
    onStall: function () { SP.sound.stall(); trauma = Math.min(1, trauma + 0.22); },
    onFuelOut: function () { SP.hud.toast("FUEL EMPTY — GLIDE!", 2600); },
    onSkiSpray: function (speed) {
      sprayClock -= 1;
      if (sprayClock <= 0) { skiSpray(speed); sprayClock = 2; }
    },
    onTakeoff: function (info) {
      skiSpray(info.speed, 42); // lift-off snow burst
      if (info.first) {
        const bonus = info.rating === "SMOOTH LIFT-OFF" ? 500 : 250;
        score += bonus; unlock("ski-takeoff");
        SP.hud.toast(info.rating + " +" + bonus + " · " +
          Math.round(info.dist) + "M ROLL", 2800);
      } else SP.hud.toast("AIRBORNE!", 1200);
    },
    onTouchdown: function (info) {
      trauma = Math.min(1, trauma + Math.min(0.85, info.sink / 22)); // sink-scaled
      legSquash = Math.min(1, 0.35 + info.sink / 14); // ski-legs compress
      skiSpray(info.speed, Math.round(26 + info.sink * 7)); // judged spray
      SP.sound.thump(info.hard);
      if (freeFlight && info.onRunway) {
        SP.hud.toast("NICE LANDING — THROTTLE UP AND KEEP EXPLORING", 2400);
      } else if (dropIndex >= flight.route.drops.length && info.onRunway && !landedScored) {
        landedScored = true;
        const sinkScore = Math.max(0, 1 - info.sink / 12);
        const speedScore = Math.max(0, 1 - Math.abs(info.speed - 30) / 45);
        const landing = Math.round(SP.TUNING.scoreLandingMax *
          (0.55 * sinkScore + 0.45 * speedScore));
        score += landing;
        const label = info.sink < 2.2 ? "GREASED IT!" : info.sink < 5 ? "SMOOTH LANDING" : "FIRM ARRIVAL";
        SP.hud.toast(label + " +" + landing.toLocaleString("en-US") +
          " · SINK " + info.sink.toFixed(1) + " M/S", 3000);
        SP.sound.stamp();
        setTimeout(function () {
          unlock("full-route"); if (info.sink < 2.2) unlock("greased");
          finishRoute("DELIVERED!", label + " at Home Field. The fox waves from the cockpit.");
        }, 2400);
      } else if (info.onRunway) {
        SP.hud.toast("SKI TOUCHDOWN · SINK " + info.sink.toFixed(1) +
          " M/S — THROTTLE UP TO FLY AGAIN", 2600);
      } else if (info.hard) {
        SP.hud.toast("HARD TOUCHDOWN · SINK " + info.sink.toFixed(1) +
          " M/S — DAMAGE " + Math.round(flight.damage) + "%", 2600);
      }
    },
    onCrash: function () {
      trauma = 1; SP.sound.crash();
      SP.hud.toast("CRASHED!", 3000);
      setTimeout(function () {
        finishRoute("CRASHED", "The parcels survive. The pride does not. Fly it again, lighter.");
      }, 1800);
    }
  };
  function doDrop() {
    if (mode !== "flight" || !flight || flight.onGround || flight.crashed) return;
    if (flight.parcelsLeft <= 0 || flight.dropTimer > 0) return;
    const target = currentTarget();
    const pType = SP.PARCEL_TYPES[dropIndex % SP.PARCEL_TYPES.length];
    flight.parcelsLeft--;
    flight.dropTimer = SP.TUNING.dropCooldown *
      (meta.equipped.cargo ? 0.5 : 1); // Bay Rack upgrade
    unlock("first-drop");
    dropsDone++; dropIndex++;
    refreshStack();
    SP.parcels.drop(flight, target, {
      onRelease: function () {
        SP.sound.drop();
        SP.hud.toast(pType.name.toUpperCase() + " AWAY — LIGHTER, FASTER!", 1300);
      },
      onChuteOpen: function () { SP.sound.chute(); },
      onLanded: function (res) {
        if (res.score > 0) {
          res.score = Math.round(res.score * pType.scoreMul * (meta.equipped.cargo ? 1.1 : 1));
          score += res.score; dropsScored++;
          if (res.label === "BULLSEYE!") unlock("bullseye");
          SP.sound.stamp();
          hitStopUntil = performance.now() + 90; // stamp hit-stop, real-time restore
          if (res.label === "BULLSEYE!") burstConfetti(res.pos);
          SP.hud.toast(res.label + " +" + res.score.toLocaleString("en-US") +
            " · " + res.island.name, 2600);
        } else {
          SP.hud.toast(res.label + " · " + Math.round(res.dist) + "M FROM " +
            res.island.name.toUpperCase(), 2600);
        }
      }
    });
  }
  // ---------- input ----------
  window.addEventListener("keydown", function (e) {
    keys[e.code] = true;
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].indexOf(e.code) >= 0)
      e.preventDefault();
    if (e.repeat) return;
    if (e.code === "Space") doDrop();
    if (e.code === "KeyC" && mode === "flight") {
      camMode = camMode === "chase" ? "cockpit" : "chase";
      SP.hud.toast(camMode === "cockpit" ? "COCKPIT — GAUGES LIT" : "CHASE CAMERA", 1100);
    }
    if (e.code === "KeyF" && flight) {
      flight.flaps = !flight.flaps;
      SP.hud.toast(flight.flaps ? "FLAPS DOWN — SLOWER STALL" : "FLAPS UP", 1100);
    }
    if (e.code === "KeyM") SP.hud.toast(SP.sound.toggleMute() ? "SOUND OFF" : "SOUND ON", 900);
    if (e.code === "KeyP" || e.code === "Escape") {
      if (mode === "flight") { mode = "pause"; SP.hud.showScreen("pause"); }
      else if (mode === "pause") { mode = "flight"; SP.hud.showScreen("flight"); }
    }
    if (e.code === "KeyR" && (mode === "flight" || mode === "results"))
      startRoute(selRoute, selPlane);
    if (e.code === "Enter" && mode === "title") startRoute(selRoute, selPlane);
  });
  window.addEventListener("keyup", function (e) { keys[e.code] = false; });
  canvas.addEventListener("pointermove", function (e) {
    mouseSteer.x = (e.clientX / window.innerWidth - 0.5) * 2;
    mouseSteer.y = (e.clientY / window.innerHeight - 0.5) * 2;
    mouseSteer.active = true;
  });
  canvas.addEventListener("pointerdown", function () { SP.sound.start(); });
  document.getElementById("againBtn").onclick = function () { startRoute(selRoute, selPlane); };
  document.getElementById("routesBtn").onclick = toTitle;
  document.getElementById("resumeBtn").onclick = function () { mode = "flight"; SP.hud.showScreen("flight"); };
  document.getElementById("quitBtn").onclick = toTitle;
  // settings + daily route (persisted in meta)
  function applySettings() {
    document.body.classList.toggle("bigHud", !!(meta.settings && meta.settings.bigHud));
    const sb = document.getElementById("soundBtn");
    if (sb) sb.textContent = meta.settings && meta.settings.sound === false ? "SOUND OFF" : "SOUND ON";
  }
  document.getElementById("dailyBtn").onclick = function () {
    startRoute(SP.daySeed() % SP.ROUTES.length, selPlane); // daily seed route
  };
  document.getElementById("freeBtn").onclick = function () {
    startRoute(0, selPlane, { free: true }); // explore, practice drops
  };
  function openHangar() {
    mode = "hangar";
    SP.hud.buildHangar(meta, function (id) {
      const u = SP.UPGRADES.find(function (x) { return x.id === id; });
      if (!meta.upgrades[id]) { // buy
        if ((meta.coins || 0) < u.cost) return;
        meta.coins -= u.cost; meta.upgrades[id] = true; meta.equipped[id] = true;
      } else meta.equipped[id] = !meta.equipped[id]; // equip / unequip
      saveMeta(); openHangar();
    }, function (id) {
      const pt = SP.PAINTS.find(function (x) { return x.id === id; });
      if (pt.cost > 0 && !meta.paints[id]) { // buy paint
        if ((meta.coins || 0) < pt.cost) return;
        meta.coins -= pt.cost; meta.paints[id] = true;
      }
      meta.paint = id; saveMeta(); buildPlaneMesh(); openHangar();
    });
    SP.hud.showScreen("hangar");
  }
  document.getElementById("hangarBtn").onclick = openHangar;
  document.getElementById("hangarClose").onclick = toTitle;
  document.getElementById("recordsBtn").onclick = function () {
    mode = "records"; SP.hud.buildRecords(meta); SP.hud.showScreen("records");
  };
  document.getElementById("recordsClose").onclick = toTitle;
  document.getElementById("soundBtn").onclick = function () {
    if (!meta.settings) meta.settings = {};
    meta.settings.sound = SP.sound.toggleMute() ? false : true;
    saveMeta(); applySettings();
  };
  document.getElementById("hudBtn").onclick = function () {
    if (!meta.settings) meta.settings = {};
    meta.settings.bigHud = !meta.settings.bigHud; saveMeta(); applySettings();
  };
  applySettings();

  function readInput() {
    let pitch = 0, roll = 0, thr = 0;
    if (keys.KeyW || keys.ArrowUp) pitch -= 1;
    if (keys.KeyS || keys.ArrowDown) pitch += 1;
    if (keys.KeyA || keys.ArrowLeft) roll -= 1;
    if (keys.KeyD || keys.ArrowRight) roll += 1;
    if (keys.ShiftLeft || keys.ShiftRight) thr += 0.55;
    if (keys.ControlLeft || keys.ControlRight) thr -= 0.55;
    if (mouseSteer.active && Math.abs(mouseSteer.x) > 0.16 && roll === 0)
      roll = THREE.MathUtils.clamp(mouseSteer.x * 1.2, -1, 1); // deadzone first
    if (mouseSteer.active && Math.abs(mouseSteer.y) > 0.2 && pitch === 0)
      pitch = THREE.MathUtils.clamp(mouseSteer.y * 1.1, -1, 1);
    return { pitch: pitch, roll: roll, throttleDelta: thr };
  }
  // ---------- camera (camera-systems contract) ----------
  const _fwd = new THREE.Vector3(), _desired = new THREE.Vector3(), _look = new THREE.Vector3();
  function updateCamera(dt, t) {
    const f = flight;
    _fwd.set(Math.sin(f.heading), 0, Math.cos(f.heading));
    if (camMode === "cockpit" && mode !== "title") {
      camera.position.copy(f.pos).add(new THREE.Vector3(0, 3.4, 0));
      _look.copy(f.pos).addScaledVector(_fwd, 120);
      _look.y += Math.sin(f.pitch) * 90 + 2;
      camera.lookAt(_look);
      camera.rotation.z += f.roll * 0.85;
      camera.fov += (62 - camera.fov) * (1 - Math.exp(-4 * dt));
      camera.updateProjectionMatrix();
      cockpit.visible = true;
      cockpit.scale.setScalar(0.88);
      cockpit.position.copy(camera.position);
      cockpit.quaternion.copy(camera.quaternion);
      planeMesh.visible = false;
      // needles + yoke from flight state
      const n = cockpit.userData.needles;
      const vals = [f.speed / 95, f.pos.y / 520, SP.flight.headingDeg(f) / 360,
        f.fuel / 100, THREE.MathUtils.clamp(f.sinkRate / 30 + 0.5, 0, 1), f.throttle];
      vals.forEach(function (v, i) { n[i].rotation.z = 2.35 - THREE.MathUtils.clamp(v, 0, 1) * 4.7; });
      cockpit.userData.yoke.rotation.z = -f.roll * 0.9;
      cockpit.userData.yoke.position.y = -1.95 + f.pitch * 0.5;
    } else if (SHOT) { // posed real render: lock the authored camera
      cockpit.visible = false;
      planeMesh.visible = true;
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      camera.fov = 58; camera.updateProjectionMatrix();
    } else {
      cockpit.visible = false;
      planeMesh.visible = true;
      const back = mode === "title" ? 38 : 34, up = mode === "title" ? 10 : 11.5;
      // rear-side 3/4 chase + look-ahead: bay/07 read, nose faces away
      const side = new THREE.Vector3(_fwd.z, 0, -_fwd.x);
      _desired.copy(f.pos).addScaledVector(_fwd, -back).addScaledVector(side, 12);
      _desired.y = f.pos.y + up;
      const minY = SP.world.groundHeight(_desired.x, _desired.z) + 7;
      _desired.y = Math.max(_desired.y, minY, 9); // never clip terrain
      const k = 1 - Math.exp(-3.4 * dt); // frame-rate independent smoothing
      camPos.lerp(_desired, k);
      camera.position.copy(camPos);
      _look.copy(f.pos).addScaledVector(_fwd, 55); // heading look-ahead
      _look.y = f.pos.y + (mode === "title" ? -24 : 3.5) + Math.sin(f.pitch) * 26;
      camLook.lerp(_look, 1 - Math.exp(-5 * dt));
      camera.lookAt(camLook);
      camera.rotation.z += f.roll * 0.32; // partial bank roll only
      const targetFov = 58 + THREE.MathUtils.clamp((f.speed - 45) * 0.16, 0, 9);
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-2.5 * dt));
      camera.updateProjectionMatrix();
    }
    // trauma-squared shake, additive offset composed with follow
    trauma = Math.max(0, trauma - dt * 1.5);
    if (trauma > 0.003) {
      const s = trauma * trauma * 1.7;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      camera.rotation.z += (Math.random() - 0.5) * s * 0.02;
    }
  }
  function syncPlaneMesh(dt, t) {
    const f = flight;
    planeMesh.position.copy(f.pos);
    planeMesh.rotation.order = "YXZ";
    planeMesh.rotation.y = f.heading;
    planeMesh.rotation.x = -f.pitch;
    planeMesh.rotation.z = -f.roll;
    // prop spin + squash spring on the parcel stack
    planeMesh.userData.prop.rotation.z += dt * (6 + f.throttle * 55);
    stampSquash = Math.max(0, stampSquash - dt * 3.2);
    const sq = 1 + Math.sin(stampSquash * Math.PI) * 0.13;
    planeMesh.userData.stackSlots.forEach(function (s) { s.scale.set(sq, 2 - sq, sq); });
    // fox: scarf streams, head tracks the next ring/target (LimboAI)
    const fox = planeMesh.userData.fox;
    (planeMesh.userData.scarfSegs || []).forEach(function (seg, i) {
      if (!seg) return;
      seg.rotation.x = Math.sin(t * 9 - i * 1.1) * 0.16 * (0.4 + f.speed / 70);
      seg.rotation.y = Math.sin(t * 6.3 - i) * 0.14;
    });
    // ski-legs: fold in cruise, deploy for landing, squash on touchdown
    // (area-constant spring back to rest, game-feel)
    const agl = f.pos.y - SP.world.groundHeight(f.pos.x, f.pos.z);
    f.gearDown = f.onGround || agl < 55 || f.speed < 34;
    gearAnim += ((f.gearDown ? 1 : 0) - gearAnim) * (1 - Math.exp(-2.6 * dt));
    legSquash = Math.max(0, legSquash - dt * 2.8);
    const sqY = 1 - Math.sin(legSquash * Math.PI) * 0.16;
    (planeMesh.userData.legs || []).forEach(function (leg) {
      if (!leg) return;
      leg.rotation.x = (1 - gearAnim) * 0.85; // fold back along the hull
      leg.scale.set(2 - sqY > 1.08 ? 1.08 : 2 - sqY, sqY, 1);
    });
    // twin engine glow breathes with throttle (event/feel, not outcome)
    (planeMesh.userData.glows || []).forEach(function (glow, i) {
      if (!glow) return;
      const k = 0.55 + f.throttle * 0.85 + Math.sin(t * 17 + i) * 0.05;
      glow.scale.set(k, k, i > 1 ? 0.4 + f.throttle * 1.1 : k);
    });
    const target = currentTarget();
    const toTarget = Math.atan2(target.x - f.pos.x, target.z - f.pos.z) - f.heading;
    const wrapped = Math.atan2(Math.sin(toTarget), Math.cos(toTarget));
    const yawSign = planeMesh.userData.foxYawSign || 1;
    fox.rotation.y += (yawSign * THREE.MathUtils.clamp(wrapped, -0.7, 0.7) - fox.rotation.y) *
      (1 - Math.exp(-3 * dt));
    // beacon + guide arrow on the current target
    if (targetBeacon) {
      targetBeacon.position.set(target.x, SP.world.groundHeight(target.x, target.z), target.z);
      const chev = targetBeacon.getObjectByName("chevron");
      if (chev) { chev.position.y = 112 + Math.sin(t * 2.4) * 7; chev.rotation.y += dt * 1.6; }
      targetBeacon.visible = mode === "flight" && !SHOT;
    }
    if (guideArrow) {
      guideArrow.position.copy(f.pos); guideArrow.position.y += 11;
      guideArrow.rotation.set(Math.PI / 2, 0, 0);
      guideArrow.rotation.order = "YXZ";
      guideArrow.rotation.y = Math.atan2(target.x - f.pos.x, target.z - f.pos.z);
      guideArrow.visible = mode === "flight" && !SHOT && f.phase !== "takeoff";
    }
  }
  function checkRings(prevPos) {
    for (const ring of SP.world.rings) {
      if (ring.passed) continue;
      const d = flight.pos.distanceTo(ring.pos);
      if (d < SP.TUNING.ringRadius * 0.92) {
        // crossed the ring plane between frames?
        const n = new THREE.Vector3(Math.sin(ring.heading), 0, Math.cos(ring.heading));
        const before = prevPos.clone().sub(ring.pos).dot(n);
        const after = flight.pos.clone().sub(ring.pos).dot(n);
        if (before === 0 || Math.sign(before) !== Math.sign(after) || d < 12) {
          ring.passed = true; ring.pulse = 1; ringsPassed++; if (ringsPassed >= 3) unlock("ring-ace");
          score += SP.TUNING.scoreRing;
          SP.sound.ring();
          hitStopUntil = performance.now() + 70;
          burstConfetti(ring.pos); // ring-thread sparkle burst
          SP.hud.toast("RING THREADED! +" + SP.TUNING.scoreRing, 1800);
        }
      }
    }
  }
  // ---------- screenshot poses (real renders of the real game) ----------
  function poseShot(name) {
    buildPlaneMesh(); makeBeacon();
    if (name === "cover") {
      selRoute = 0;
      flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[0], SP.daySeed());
      flight.pos.set(118, 132, 46); flight.heading = Math.atan2(420 - 118, -260 - 46);
      flight.pitch = 0.03; flight.roll = 0.2; gearAnim = 0; flight.speed = 47; flight.throttle = 0.68;
      flight.parcelsLeft = 6; flight.phase = "flight"; flight.onGround = false;
      score = 0; dropIndex = 0;
      refreshStack();
      mode = "title"; camMode = "chase";
      // rear-side 3/4 chase, close: Cargo 07 big in the open band between
      // title and panel, fox + red scarf + parcel bay readable, nose and
      // gaze along the flight direction, never at the camera
      const aheadC = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
      const sideC = new THREE.Vector3(aheadC.z, 0, -aheadC.x);
      camPos.copy(flight.pos).addScaledVector(aheadC, -27)
        .addScaledVector(sideC, 16); camPos.y = flight.pos.y + 9.5;
      emitTrail(flight.pos.clone().addScaledVector(aheadC, -10), aheadC.clone().multiplyScalar(-1), 60, 3.4);
      camLook.copy(flight.pos).addScaledVector(aheadC, 10)
        .addScaledVector(sideC, 3); camLook.y = flight.pos.y - 1;
      const ringC = flight.pos.clone().addScaledVector(aheadC, 235)
        .addScaledVector(sideC, 44); ringC.y = 100;
      const heroC = SP.world.rings[0];
      heroC.group.position.copy(ringC); heroC.pos.copy(ringC);
      heroC.group.rotation.y = flight.heading; heroC.heading = flight.heading;
      // background ring cluster read as giant grey hoops: keep only hero
      for (const r of SP.world.rings) if (r !== heroC) r.group.visible = false;
      // a parcel already falling under its parachute toward Pine Cay
      SP.parcels.drop(flight, SP.ISLANDS[1], {});
      const dropC = flight.pos.clone().addScaledVector(aheadC, 82)
        .addScaledVector(sideC, 16); dropC.y = flight.pos.y - 34;
      SP.parcels.poseFirst(dropC);
      toTitle(); // clean menu: no HUD, no banner over the title (enn)
      document.getElementById("hud").style.display = "none";
    } else if (name === "cockpit") {
      flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[4], SP.daySeed());
      const home = SP.ISLANDS[SP.ISLANDS.length - 1];
      const ra = Math.PI / 2.6;
      // aligned on the runway centreline at the threshold, low: the strip
      // fills the centre of the frame, hangar clear to the side
      flight.pos.set(home.x - Math.sin(ra) * 98, 33, home.z - Math.cos(ra) * 98);
      flight.heading = ra;
      flight.pitch = -0.19; flight.speed = 38; flight.throttle = 0.42;
      for (const r of SP.world.rings) r.group.visible = false;
      flight.parcelsLeft = 0; dropIndex = flight.route.drops.length;
      flight.phase = "flight"; flight.onGround = false; flight.gearDown = true;
      score = 6840; dropsDone = 5; dropsScored = 4;
      SP.world.setTimeOfDay("dawn");
      scene.background.set(0x9fd4ee); scene.fog.color.set(0xf7c98b);
      refreshStack();
      mode = "flight"; camMode = "cockpit";
      SP.hud.showScreen("flight");
      SP.hud.update(flight, "LAND!", score);
      document.getElementById("mission").textContent = "LAND!";
      for (const id of ["gauges", "scoreBox", "hint", "compass"])
        document.getElementById(id).style.display = "none";
    } else if (name === "ring") {
      flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[1], SP.daySeed());
      const wm = SP.ISLANDS[3];
      flight.pos.set(wm.x - 95, 112, wm.z + 120);
      flight.heading = Math.atan2(wm.x + 60 - flight.pos.x, wm.z - 80 - flight.pos.z);
      flight.pitch = 0.02; flight.roll = 0.52; flight.speed = 55; flight.throttle = 0.74;
      flight.parcelsLeft = 5; dropIndex = 1; dropsDone = 1; dropsScored = 1;
      flight.phase = "flight"; flight.onGround = false; flight.gearDown = false; gearAnim = 0;
      flight.wind.speed = 6; flight.wind.gustNow = 2;
      score = 3120;
      refreshStack();
      // place a hero ring right ahead of the nose, between the windmills
      const ahead = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
      const ringPos = flight.pos.clone().addScaledVector(ahead, 68); ringPos.y = 112;
      const hero = SP.world.rings[0];
      hero.group.position.copy(ringPos); hero.pos.copy(ringPos);
      hero.group.rotation.y = flight.heading; hero.heading = flight.heading;
      for (const r of SP.world.rings) if (r !== hero) r.group.visible = false;
      mode = "flight"; camMode = "chase";
      camPos.copy(flight.pos).addScaledVector(ahead, -24); camPos.y += 8; camPos.x -= 6;
      emitTrail(flight.pos.clone().addScaledVector(ahead, -10), ahead.clone().multiplyScalar(-1), 60, 3.4);
      camLook.copy(flight.pos);
      SP.hud.showScreen("flight");
      SP.hud.update(flight, "DROP!", score);
    } else if (name === "delivered") {
      flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[0], SP.daySeed());
      const home = SP.ISLANDS[SP.ISLANDS.length - 1];
      const ra2 = home.runwayAngle;
      flight.pos.set(home.x - Math.sin(ra2) * 34, SP.world.groundHeight(home.x, home.z) + 4.7,
        home.z - Math.cos(ra2) * 34);
      flight.heading = ra2; flight.speed = 0; flight.throttle = 0;
      flight.parcelsLeft = 0; flight.onGround = true; flight.phase = "flight";
      flight.gearDown = true; gearAnim = 1;
      skiSpray(18, 90); skiSpray(10, 60); // touchdown snow spray, frozen
      dropIndex = 3; dropsDone = 3; dropsScored = 3; ringsPassed = 2;
      score = 9240;
      SP.world.setTimeOfDay("dawn");
      scene.background.set(0x8fd8ef); scene.fog.color.set(0xf7c98b);
      refreshStack();
      mode = "results"; camMode = "chase";
      const ahead = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
      const side = new THREE.Vector3(ahead.z, 0, -ahead.x);
      // rear-side 3/4, low and close, looking out to sea: plane big in the
      // foreground, title + stars over clean sky, no rings behind the type
      for (const r of SP.world.rings) r.group.visible = false;
      burstConfetti(flight.pos);
      camPos.copy(flight.pos).addScaledVector(ahead, -16).addScaledVector(side, 20);
      camPos.y = flight.pos.y + 9;
      camLook.copy(flight.pos).addScaledVector(ahead, 13).addScaledVector(side, -13);
      camLook.y = flight.pos.y + 7.5;
      SP.hud.showResults("DELIVERED!", 9240, 3, "3/3 PARCELS · 2 RINGS");
    }
  }
  function poseModel(view) {
    buildPlaneMesh(); makeBeacon();
    flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[0], SP.daySeed());
    const isl = SP.ISLANDS[0];
    flight.pos.set(isl.x, SP.world.groundHeight(isl.x, isl.z) + 4.7, isl.z);
    flight.heading = Math.PI / 2.6; flight.phase = "flight"; flight.onGround = true;
    flight.gearDown = true; gearAnim = 1; flight.parcelsLeft = 14; flight.throttle = 0.55;
    refreshStack();
    mode = "title"; camMode = "chase";
    const fwd = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
    if (view === "front") camPos.copy(flight.pos).addScaledVector(fwd, 44).add(new THREE.Vector3(0, 7, 0));
    else if (view === "side") camPos.copy(flight.pos).addScaledVector(side, 46).add(new THREE.Vector3(0, 6, 0));
    else if (view === "top") camPos.copy(flight.pos).add(new THREE.Vector3(0.1, 62, 0.1));
    else if (view === "game") {
      flight.pos.y += 95; flight.onGround = false; flight.speed = 48;
      camPos.copy(flight.pos).addScaledVector(fwd, -40).addScaledVector(side, 10);
      camPos.y += 12.5;
    } else camPos.copy(flight.pos).addScaledVector(fwd, -36).addScaledVector(side, 17)
      .add(new THREE.Vector3(0, 11, 0)); // chase rear-side 3/4
    camLook.copy(flight.pos); camLook.y += 1;
    document.getElementById("hud").style.display = "none";
    document.getElementById("title").style.display = "none";
  }
  // ---------- main loop ----------
  let last = performance.now(), simT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.05, (now - last) / 1000) * FAST;
    last = now;
    if (now < hitStopUntil) dt *= 0.12; // hit-stop slows sim, never eats input
    simT += dt;
    if (mode === "flight" && flight && !SHOT) {
      const prevPos = flight.pos.clone();
      SP.flight.step(flight, readInput(), dt, simT, flightCb);
      if (freeFlight) flight.fuel = 999; // free flight never runs dry
      checkRings(prevPos);
      SP.hud.update(flight, missionText(), score);
      document.body.dataset.state = JSON.stringify({ mode: mode, score: score,
        parcels: flight.parcelsLeft, speed: Math.round(flight.speed),
        fuel: Math.round(flight.fuel), stall: flight.stall,
        onGround: flight.onGround, crashed: flight.crashed,
        x: Math.round(flight.pos.x), y: Math.round(flight.pos.y),
        z: Math.round(flight.pos.z), heading: +flight.heading.toFixed(3),
        drops: dropsDone, scored: dropsScored, rings: ringsPassed });
      SP.sound.setFlight(flight.throttle, flight.speed, !flight.onGround);
      if (flight.damage >= 100 && !flight.crashed) {
        flight.crashed = true; flightCb.onCrash();
      }
    }
    if (flight && mode !== "flight") {
      document.body.dataset.state = JSON.stringify({ mode: mode, score: score,
        plane: SP.PLANES[selPlane].id, phase: flight.phase,
        parcels: flight.parcelsLeft, onGround: flight.onGround,
        x: Math.round(flight.pos.x), y: Math.round(flight.pos.y), z: Math.round(flight.pos.z) });
    }
    if (flight) {
      // title backdrop: gentle autopilot circle so the cover scene lives
      if (mode === "title" && !SHOT) {
        flight.heading += dt * 0.11;
        flight.pos.x += Math.sin(flight.heading) * 34 * dt;
        flight.pos.z += Math.cos(flight.heading) * 34 * dt;
        flight.pos.y = 118 + Math.sin(simT * 0.5) * 7;
        flight.roll = -0.32; flight.speed = 44;
      }
      syncPlaneMesh(dt, simT);
      updateCamera(SHOT ? 1 : dt, simT);
    }
    updateSpray(SHOT ? 0 : dt);
    updateJuice(SHOT ? 0.016 : dt);
    if (flight && mode === "flight") { // HUD projector on the next target
      const isl = currentTarget();
      const tp = new THREE.Vector3(isl.x, SP.world.groundHeight(isl.x, isl.z) + 34, isl.z);
      const dist = Math.round(flight.pos.distanceTo(tp));
      const v = tp.clone().project(camera);
      const behind = v.z > 1;
      const px = THREE.MathUtils.clamp((v.x * 0.5 + 0.5) * window.innerWidth, 70, window.innerWidth - 70);
      const py = THREE.MathUtils.clamp((-v.y * 0.5 + 0.5) * window.innerHeight, 90, window.innerHeight - 90);
      const show = !behind && flight.phase !== "takeoff" && (meta.equipped.hud || SHOT === "cockpit");
      SP.hud.setProjector(px, py, meta.equipped.hud || SHOT === "cockpit"
        ? isl.name.toUpperCase() + " · " + dist + "M" : "", show);
      if (cockpit && cockpit.userData.projector)
        cockpit.userData.projector.visible = !!(meta.equipped.hud || SHOT === "cockpit");
    } else SP.hud.setProjector(0, 0, "", false);
    SP.parcels.update(SHOT ? 0 : dt, simT, flight ? flight.wind : { dir: 0, speed: 3, gustNow: 0 });
    SP.world.update(SHOT ? 0.016 : dt, simT,
      flight ? flight.wind : { dir: 0, speed: 3, gustNow: 0 },
      flight ? flight.pos : null);
    renderer.render(scene, camera);
  }
  // deterministic test hooks (threejs-game-skills: bot/scripted playtest)
  window.__SKYPOST = {
    state: function () {
      return { mode: mode, camMode: camMode, score: score,
        dropsDone: dropsDone, dropsScored: dropsScored, rings: ringsPassed,
        parcelsLeft: flight ? flight.parcelsLeft : null,
        speed: flight ? flight.speed : null, fuel: flight ? flight.fuel : null,
        pos: flight ? [flight.pos.x, flight.pos.y, flight.pos.z] : null,
        heading: flight ? flight.heading : null, stall: flight ? flight.stall : null,
        onGround: flight ? flight.onGround : null, crashed: flight ? flight.crashed : null,
        phase: flight ? flight.phase : null, gearDown: flight ? flight.gearDown : null,
        liftRating: flight ? flight.liftRating : null,
        plane: SP.PLANES[selPlane].id, planeName: SP.PLANES[selPlane].name,
        islands: SP.ISLANDS.length, routes: SP.ROUTES.length,
        parcelsTotal: SP.ROUTES.reduce(function (a, r) { return a + r.drops.length; }, 0),
        ringsTotal: SP.world.rings.length, planes: SP.PLANES.length,
        freeFlight: freeFlight, coins: meta.coins, stamps: meta.stamps,
        upgrades: meta.upgrades, equipped: meta.equipped, paint: meta.paint,
        best: meta.best };
    },
    start: startRoute, drop: doDrop,
    setFlight: function (patch) { Object.assign(flight, patch); },
    flight: function () { return flight; }
  };
  SP.plane.loadCargo().then(function () {
    if (SHOT === "model") poseModel(params.get("view") || "chase");
    else if (SHOT) poseShot(SHOT); else toTitle();
    requestAnimationFrame(frame);
  });
})();
