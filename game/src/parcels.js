// Parcels — one job: the drop. Jolt technique in miniature: release with
// the plane's velocity, parachute pops open (squash), sway + wind drift,
// splash or thump on landing, scored by distance to the target ring centre.
SP.parcels = (function () {
  const P = SP.PALETTE;
  let scene = null;
  const falling = [];
  function init(s) { scene = s; }
  function buildParcel() {
    const g = new THREE.Group();
    const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.6, 3.1),
      SP.flatMat(0xffffff, { map: SP.textures.parcel }));
    boxMesh.castShadow = true;
    g.add(boxMesh);
    const chute = new THREE.Group();
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(4.8, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2.4),
      SP.flatMat(P.red, { side: THREE.DoubleSide, map: SP.textures.wing }));
    canopy.castShadow = true;
    chute.add(canopy);
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * 6.283 + 0.78;
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 4.4, 4),
        SP.flatMat(0x555555));
      line.position.set(Math.cos(a) * 1.7, -1.9, Math.sin(a) * 1.7);
      line.rotation.z = Math.cos(a) * 0.72;
      line.rotation.x = -Math.sin(a) * 0.72;
      chute.add(line);
    }
    chute.position.y = 5.2;
    chute.scale.set(0.15, 0.15, 0.15); // pops open after release
    g.add(chute);
    g.userData = { chute: chute, boxMesh: boxMesh };
    return g;
  }
  function drop(flight, targetIsland, cb) {
    const g = buildParcel();
    g.position.copy(flight.pos); g.position.y -= 3;
    scene.add(g);
    const fwd = new THREE.Vector3(Math.sin(flight.heading), 0, Math.cos(flight.heading));
    falling.push({
      g: g, vel: fwd.multiplyScalar(flight.speed * 0.92),
      vy: flight.sinkRate * 0.6, age: 0, target: targetIsland,
      swayPhase: Math.random() * 6.28, cb: cb, landed: false, squash: 0
    });
    if (cb.onRelease) cb.onRelease();
  }
  function update(dt, t, wind) {
    for (let i = falling.length - 1; i >= 0; i--) {
      const p = falling[i];
      if (p.landed) {
        // squash spring back to rest, area roughly constant (game-feel)
        p.squash += dt * 6;
        const s = 1 + Math.sin(Math.min(p.squash, Math.PI)) * 0.22 * Math.exp(-p.squash * 0.7);
        p.g.userData.boxMesh.scale.set(s, 2 - s, s);
        if (p.age > 14) { scene.remove(p.g); falling.splice(i, 1); }
        p.age += dt;
        continue;
      }
      p.age += dt;
      const chute = p.g.userData.chute;
      if (p.age > 0.45 && chute.scale.x < 1) { // parachute pop (event juice)
        const s = Math.min(1, chute.scale.x + dt * 4.5);
        chute.scale.set(s, s * (1.25 - s * 0.25), s);
        if (s >= 1 && p.cb.onChuteOpen) p.cb.onChuteOpen();
      }
      const open = chute.scale.x;
      const terminal = -26 + open * 19; // chute slows the fall to ~7 m/s
      p.vy += (terminal - p.vy) * (1 - Math.exp(-2.2 * dt));
      // horizontal: plane momentum bleeds off, wind takes over, sway swings
      const windVec = new THREE.Vector3(Math.sin(wind.dir), 0, Math.cos(wind.dir))
        .multiplyScalar((wind.speed + wind.gustNow) * 0.85 * open);
      p.vel.lerp(windVec, 1 - Math.exp(-0.8 * dt));
      const sway = Math.sin(t * 1.7 + p.swayPhase) * 2.4 * open;
      p.g.position.x += (p.vel.x + Math.cos(wind.dir) * sway) * dt;
      p.g.position.z += (p.vel.z - Math.sin(wind.dir) * sway) * dt;
      p.g.position.y += p.vy * dt;
      p.g.rotation.z = Math.sin(t * 1.7 + p.swayPhase) * 0.24 * open;
      p.g.rotation.x = Math.cos(t * 1.35 + p.swayPhase) * 0.18 * open;
      const ground = SP.world.groundHeight(p.g.position.x, p.g.position.z);
      const floorY = Math.max(ground, 0) + 1.1;
      if (p.g.position.y <= floorY) {
        p.g.position.y = floorY;
        p.landed = true; p.age = 0;
        p.g.rotation.set(0, p.g.rotation.y, 0);
        chute.scale.set(1.15, 0.25, 1.15); // canopy collapses flat
        const dx = p.g.position.x - p.target.x, dz = p.g.position.z - p.target.z;
        const dist = Math.hypot(dx, dz);
        const inSea = ground < 0.5;
        let score = 0, label = "MISSED";
        if (!inSea && dist <= SP.TUNING.targetRadius) {
          const frac = 1 - dist / SP.TUNING.targetRadius;
          score = Math.round(500 + frac * frac * (SP.TUNING.scoreBullseye - 500));
          label = dist < 9 ? "BULLSEYE!" : dist < 20 ? "ON TARGET!" : "DELIVERED!";
        } else if (!inSea && dist <= SP.TUNING.targetRadius * 1.9) {
          score = 180; label = "NEAR THE RING";
        } else if (inSea) {
          label = "SPLASH! IN THE SEA";
          SP.world.gullsDiveAt(p.g.position); // gulls dive at the splash
        }
        if (p.cb.onLanded) p.cb.onLanded({
          score: score, label: label, dist: dist, inSea: inSea,
          pos: p.g.position.clone(), island: p.target
        });
      }
    }
  }
  function clear() {
    for (const p of falling) scene.remove(p.g);
    falling.length = 0;
  }
  function poseFirst(pos) { // screenshot pose: parcel mid-fall, chute open
    if (!falling.length) return;
    const p = falling[0];
    p.g.position.copy(pos);
    p.g.userData.chute.scale.set(1.3, 1.3, 1.3);
    p.age = 2;
  }
  return { init: init, drop: drop, update: update, clear: clear, poseFirst: poseFirst,
    count: function () { return falling.length; } };
})();
