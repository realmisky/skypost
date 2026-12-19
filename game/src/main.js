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
  let trauma = 0, hitStopUntil = 0, stampSquash = 0;
  let targetBeacon = null, guideArrow = null;
  const camPos = new THREE.Vector3(-330, 165, 300);
  const camLook = new THREE.Vector3(0, 90, 0);
  const keys = {};
  let mouseSteer = { x: 0, y: 0, active: false };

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
    if (freeFlight) return "FREE FLIGHT — EXPLORE THE SNOW CHAIN";
    if (dropIndex < flight.route.drops.length) {
      const isl = currentTarget();
      const d = Math.round(flight.pos.distanceTo(new THREE.Vector3(isl.x, flight.pos.y, isl.z)));
      const pt = SP.PARCEL_TYPES[dropIndex % SP.PARCEL_TYPES.length];
      return "DROP " + pt.name.toUpperCase() + " " + dropsDone + "/" + flight.route.drops.length +
        " · " + isl.name.toUpperCase() + " " + d + "M";
    }
    return "ALL PARCELS AWAY — LAND AT HOME FIELD RUNWAY";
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
    SP.hud.toast(freeFlight ? "FREE FLIGHT — NO CLOCK, NO FUEL WORRY" :
      route.name.toUpperCase() + " — " + route.drops.length + " PARCELS", 2600);
    if (SP.PLANES[selPlane].id === "jet") unlock("snow-jet");
    if (route.id === "dawn") { // guided tutorial hints, first route
      setTimeout(function () { if (mode === "flight") SP.hud.toast("STEER WITH WASD — FOLLOW THE GOLD BEAM", 2600); }, 3000);
      setTimeout(function () { if (mode === "flight") SP.hud.toast("PRESS SPACE OVER THE RED RING TO DROP", 2600); }, 7000);
      setTimeout(function () { if (mode === "flight") SP.hud.toast("LIGHTER = FASTER. LAND AT HOME FIELD LAST", 2600); }, 11000);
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
    if (stamps === 3) SP.sound.stamp();
  }
  // ---------- event juice (game-feel: feedback from events, not polling) ----------
  const flightCb = {
    onStall: function () { SP.sound.stall(); trauma = Math.min(1, trauma + 0.22); },
    onFuelOut: function () { SP.hud.toast("FUEL EMPTY — GLIDE!", 2600); },
    onTakeoff: function () { SP.hud.toast("AIRBORNE!", 1200); },
    onTouchdown: function (info) {
      trauma = Math.min(1, trauma + Math.min(0.85, info.sink / 22)); // sink-scaled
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
        SP.hud.toast(label + " +" + landing.toLocaleString("en-US"), 2800);
        SP.sound.stamp();
        setTimeout(function () {
          unlock("full-route"); if (info.sink < 2.2) unlock("greased");
          finishRoute("DELIVERED!", label + " at Home Field. The fox waves from the cockpit.");
        }, 2400);
      } else if (info.onRunway) {
        SP.hud.toast("TOUCHDOWN — THROTTLE UP TO FLY AGAIN", 2400);
      } else if (info.hard) {
        SP.hud.toast("HARD TOUCHDOWN — DAMAGE " + Math.round(flight.damage) + "%", 2400);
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
      (meta.equipped.rack ? 0.5 : 1); // Quick Rack upgrade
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
          res.score = Math.round(res.score * pType.scoreMul * (meta.equipped.rack ? 1.1 : 1));
          score += res.score; dropsScored++;
          if (res.label === "BULLSEYE!") unlock("bullseye");
          SP.sound.stamp();
          hitStopUntil = performance.now() + 90; // stamp hit-stop, real-time restore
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
      cockpit.scale.setScalar(0.92);
      cockpit.position.copy(camera.position);
      cockpit.quaternion.copy(camera.quaternion);
      planeMesh.visible = false;
      // needles + yoke from flight state
      const n = cockpit.userData.needles;
      const vals = [f.speed / 95, f.pos.y / 520, SP.flight.headingDeg(f) / 360,
        f.fuel / 100, THREE.MathUtils.clamp(f.sinkRate / 30 + 0.5, 0, 1), f.throttle];
      vals.forEach(function (v, i) { n[i].rotation.z = 2.35 - THREE.MathUtils.clamp(v, 0, 1) * 4.7; });
      cockpit.userData.yoke.rotation.z = -f.roll * 0.9;
      cockpit.userData.yoke.position.y = -1.9 + f.pitch * 0.5;
    } else {
      cockpit.visible = false;
      planeMesh.visible = true;
      const back = mode === "title" ? 40 : 40;
      const up = mode === "title" ? 10 : 12.5;
      // look-ahead: frame the next target before the plane arrives
      _desired.copy(f.pos).addScaledVector(_fwd, -back);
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
    fox.userData.scarfSegs.forEach(function (seg, i) {
      seg.rotation.x = Math.sin(t * 9 - i * 1.1) * 0.16 * (0.4 + f.speed / 70);
      seg.rotation.y = Math.sin(t * 6.3 - i) * 0.14;
    });
    const target = currentTarget();
    const toTarget = Math.atan2(target.x - f.pos.x, target.z - f.pos.z) - f.heading;
    const wrapped = Math.atan2(Math.sin(toTarget), Math.cos(toTarget));
    fox.rotation.y += (THREE.MathUtils.clamp(wrapped, -0.7, 0.7) - fox.rotation.y) *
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
      guideArrow.visible = mode === "flight" && !SHOT;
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
      flight.pitch = 0.03; flight.roll = -0.3; flight.speed = 47; flight.throttle = 0.68;
      flight.parcelsLeft = 3;
      score = 0; dropIndex = 0;
      refreshStack();
      mode = "title"; camMode = "chase";
      // rear-side 3/4 chase: jet + fox face the flight direction, never
      // the camera; close enough that the parcel stack reads at thumbnail
      camPos.set(flight.pos.x - Math.sin(flight.heading) * 27 - 13, 140,
        flight.pos.z - Math.cos(flight.heading) * 27 + 5);
      camLook.copy(flight.pos); camLook.x += 34; camLook.y -= 13; camLook.z -= 30;
      // a parcel already falling under its parachute toward Palm Cay
      SP.parcels.drop(flight, SP.ISLANDS[1], {});
      SP.parcels.poseFirst(new THREE.Vector3(272, 96, -118));
      toTitle(); // clean menu: no HUD, no banner over the title (enn)
      document.getElementById("hud").style.display = "none";
    } else if (name === "cockpit") {
      flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[4], SP.daySeed());
      const home = SP.ISLANDS[SP.ISLANDS.length - 1];
      const ra = Math.PI / 2.6;
      flight.pos.set(home.x - Math.sin(ra) * 235, 63, home.z - Math.cos(ra) * 235);
      flight.heading = ra;
      flight.pitch = -0.07; flight.speed = 38; flight.throttle = 0.42;
      flight.parcelsLeft = 0; dropIndex = flight.route.drops.length;
      score = 6840; dropsDone = 5; dropsScored = 4;
      SP.world.setTimeOfDay("dawn");
      scene.background.set(0x9fd4ee); scene.fog.color.set(0xf7c98b);
      refreshStack();
      mode = "flight"; camMode = "cockpit";
      SP.hud.showScreen("flight");
      SP.hud.update(flight, "LAND — HOME FIELD RUNWAY AHEAD", score);
      document.getElementById("mission").textContent = "LAND — RUNWAY AHEAD";
      for (const id of ["gauges", "scoreBox", "hint", "compass"])
        document.getElementById(id).style.display = "none";
    } else if (name === "ring") {
      flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[1], SP.daySeed());
      const wm = SP.ISLANDS[3];
      flight.pos.set(wm.x - 95, 112, wm.z + 120);
      flight.heading = Math.atan2(wm.x + 60 - flight.pos.x, wm.z - 80 - flight.pos.z);
      flight.pitch = 0.02; flight.roll = 0.52; flight.speed = 55; flight.throttle = 0.74;
      flight.parcelsLeft = 3; dropIndex = 1; dropsDone = 1; dropsScored = 1;
      flight.wind.speed = 6; flight.wind.gustNow = 2;
      score = 3120;
      refreshStack();
      // place a hero ring right ahead of the nose, between the windmills
      const ahead = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
      const ringPos = flight.pos.clone().addScaledVector(ahead, 68); ringPos.y = 112;
      const hero = SP.world.rings[0];
      hero.group.position.copy(ringPos); hero.pos.copy(ringPos);
      hero.group.rotation.y = flight.heading; hero.heading = flight.heading;
      mode = "flight"; camMode = "chase";
      camPos.copy(flight.pos).addScaledVector(ahead, -42); camPos.y += 13; camPos.x -= 9;
      camLook.copy(flight.pos);
      SP.hud.showScreen("flight");
      SP.hud.update(flight, "DROP 1/4 · WINDMILL GAP · WIND 12 KT", score);
    } else if (name === "delivered") {
      flight = SP.flight.create(SP.PLANES[0], SP.ROUTES[0], SP.daySeed());
      const home = SP.ISLANDS[SP.ISLANDS.length - 1];
      const ra2 = home.runwayAngle;
      flight.pos.set(home.x - Math.sin(ra2) * 34, SP.world.groundHeight(home.x, home.z) + 5.6,
        home.z - Math.cos(ra2) * 34);
      flight.heading = ra2; flight.speed = 0; flight.throttle = 0;
      flight.parcelsLeft = 0; flight.onGround = true;
      dropIndex = 3; dropsDone = 3; dropsScored = 3; ringsPassed = 2;
      score = 9240;
      SP.world.setTimeOfDay("dawn");
      scene.background.set(0x8fd8ef); scene.fog.color.set(0xf7c98b);
      refreshStack();
      mode = "results"; camMode = "chase";
      const ahead = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
      const side = new THREE.Vector3(ahead.z, 0, -ahead.x);
      camPos.copy(flight.pos).addScaledVector(ahead, 24).addScaledVector(side, 27);
      camPos.y = flight.pos.y + 9;
      camLook.copy(flight.pos); camLook.y += 6; camLook.x -= 30; camLook.z += 12;
      SP.hud.showResults("DELIVERED!", 9240, 3,
        "GREASED IT at Home Field. The fox waves from the cockpit." +
        "<br>Parcels on target 3/3 · Rings 2 · Fuel left 41%");
    }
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
  if (SHOT) poseShot(SHOT); else toTitle();
  requestAnimationFrame(frame);
})();
