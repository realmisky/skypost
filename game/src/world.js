// World building — one job: the island chain the camera always frames.
// Terrain3D technique: sculpted heightfield islands, sand/grass/rock zones
// painted by height + slope (vertex colours). GodotOceanWaves technique:
// sum-of-sines sea + foam ring at shorelines + sun specular path.
// LimboAI technique: named behaviour states for gulls, boats, windsocks.
SP.world = (function () {
  const P = SP.PALETTE;
  const group = new THREE.Group();
  const animated = { windmills: [], windsocks: [], gulls: [], boats: [],
    clouds: [], rings: [], lighthouseBeams: [], foam: [] };
  let sea = null, seaBase = null, sunLight = null, hemi = null;

  function islandHeight(isl, dx, dz) {
    const d = Math.sqrt(dx * dx + dz * dz) / isl.r;
    if (d >= 1.25) return -6;
    const fall = Math.max(0, 1 - d * d);
    let h = isl.h * 1.9 * Math.pow(fall, 1.2);
    h += Math.sin(dx * 0.045 + isl.x) * Math.cos(dz * 0.05) * 3.4 * fall; // sculpt noise
    if (isl.kind === "peak") h += isl.h * 0.9 * Math.pow(Math.max(0, 1 - d * 1.7), 2);
    if (isl.kind === "runway") h = Math.min(h, isl.h * 1.05 + 2); // flat airfield top
    else { // flat painted-target plateau at the centre so the ring sits clean
      const plateau = isl.h * 1.72;
      const t = Math.min(1, Math.max(0, (d - 0.34) / 0.24));
      h = plateau * (1 - t) + h * t;
    }
    return h - 2.5;
  }
  function groundHeight(x, z) {
    let best = -4;
    for (const isl of SP.ISLANDS) {
      const dx = x - isl.x, dz = z - isl.z;
      if (Math.abs(dx) > isl.r * 1.4 || Math.abs(dz) > isl.r * 1.4) continue;
      best = Math.max(best, islandHeight(isl, dx, dz));
    }
    return best;
  }
  function buildIsland(isl, rand) {
    const seg = 44, size = isl.r * 2.5;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cSand = new THREE.Color(P.sand), cGrass = new THREE.Color(P.grass),
      cGrassD = new THREE.Color(P.grassDark), cRock = new THREE.Color(P.rock),
      c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i), lz = pos.getZ(i);
      const h = islandHeight(isl, lx, lz);
      pos.setY(i, h);
      const slope = Math.abs(islandHeight(isl, lx + 6, lz) - h) +
                    Math.abs(islandHeight(isl, lx, lz + 6) - h);
      if (h < 1.6) c.copy(cSand);
      else if (slope > 3.4 || h > isl.h * 1.05) c.copy(cRock);
      else c.copy(rand() < 0.5 ? cGrass : cGrassD).lerp(cGrass, rand() * 0.6);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: 0.85
    }));
    mesh.position.set(isl.x, 0, isl.z);
    mesh.receiveShadow = true;
    group.add(mesh);
    // foam ring where sea meets shore (GodotOceanWaves foam)
    const foam = new THREE.Mesh(
      new THREE.RingGeometry(isl.r * 0.94, isl.r * 1.13, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }));
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(isl.x, 0.35, isl.z);
    group.add(foam); animated.foam.push(foam);
    return mesh;
  }
  function box(w, h, d, mat, x, y, z, ry) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); if (ry) m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
  function house(x, z, rand) {
    const g = new THREE.Group();
    const y = groundHeight(x, z);
    const wallCols = [0xfff3d6, 0xffe3c2, 0xd8f3ff, 0xffe8ec];
    const body = box(15, 11, 13.5, SP.flatMat(wallCols[(rand() * 4) | 0], { map: SP.textures.woodLight }), 0, 5.5, 0);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(12.4, 7.5, 4),
      SP.flatMat(0xeaf6ff));
    roof.position.y = 14.4; roof.rotation.y = Math.PI / 4; roof.castShadow = true;
    const door = box(3.2, 5.6, 0.4, SP.flatMat(P.wood), 0, 2.8, 6.9);
    const winMat = new THREE.MeshBasicMaterial({ color: 0xffdf8a });
    const w1 = box(2.7, 2.7, 0.3, winMat, -4, 6.2, 6.9), w2 = box(2.7, 2.7, 0.3, winMat, 4, 6.2, 6.9);
    g.add(body, roof, door, w1, w2);
    g.position.set(x, y, z); g.rotation.y = rand() * 6.28;
    group.add(g);
  }
  function tree(x, z, rand) {
    const g = new THREE.Group();
    const y = groundHeight(x, z);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 5, 6),
      SP.flatMat(P.wood, { map: SP.textures.wood }));
    trunk.position.y = 2.5; trunk.castShadow = true;
    g.add(trunk);
    // snow pine: stacked faceted tiers, white snow caps (Terrain3D zones)
    for (let i = 0; i < 3; i++) {
      const s = 5.2 - i * 1.25;
      const tier = new THREE.Mesh(new THREE.ConeGeometry(s, 5.4, 8),
        SP.flatMat(i % 2 ? 0x1e6b5a : 0x2a8568));
      tier.position.y = 6.2 + i * 3.1; tier.castShadow = true; g.add(tier);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(s * 0.62, 2.6, 8),
        SP.flatMat(0xffffff));
      cap.position.y = 8.3 + i * 3.1; g.add(cap);
    }
    g.position.set(x, y, z);
    const sc = 0.85 + rand() * 0.7; g.scale.set(sc, sc, sc);
    group.add(g);
  }
  function lighthouse(isl) {
    const g = new THREE.Group();
    const x = isl.x + isl.r * 0.42, z = isl.z - isl.r * 0.3;
    const y = groundHeight(x, z);
    for (let i = 0; i < 5; i++) {
      const segm = new THREE.Mesh(
        new THREE.CylinderGeometry(4.6 - i * 0.45, 5.1 - i * 0.45, 7, 12),
        SP.flatMat(i % 2 ? P.red : P.white));
      segm.position.y = 3.5 + i * 7; segm.castShadow = true;
      g.add(segm);
    }
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 3.6, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
    lamp.position.y = 37; g.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 3.4, 10), SP.flatMat(P.red));
    cap.position.y = 40.4; g.add(cap);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(9, 90, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.16,
        depthWrite: false, side: THREE.DoubleSide }));
    beam.rotation.z = Math.PI / 2.25; beam.position.set(38, 34, 0);
    const beamPivot = new THREE.Group(); beamPivot.add(beam); beamPivot.position.y = 3;
    g.add(beamPivot); animated.lighthouseBeams.push(beamPivot);
    g.position.set(x, y, z);
    group.add(g);
  }
  function windmill(x, z, rand) {
    const g = new THREE.Group();
    const y = groundHeight(x, z);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.2, 26, 8),
      SP.flatMat(P.cream, { map: SP.textures.woodLight }));
    tower.position.y = 13; tower.castShadow = true; g.add(tower);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(4.6, 5, 8),
      SP.flatMat(0xffffff, { map: SP.textures.roof }));
    cap.position.y = 28.4; g.add(cap);
    const sails = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      const spar = box(0.7, 17, 0.7, SP.flatMat(P.wood), 0, 8.5, 0);
      const cloth = box(4.6, 13, 0.25, SP.flatMat(P.cream, { map: SP.textures.wing }), 2.6, 9.5, 0.2);
      arm.add(spar, cloth); arm.rotation.z = i * Math.PI / 2;
      sails.add(arm);
    }
    sails.position.set(0, 25, 4.6);
    g.add(sails);
    g.position.set(x, y, z); g.rotation.y = rand() * 6.28;
    group.add(g);
    animated.windmills.push({ sails: sails, speed: 0.7 + rand() * 0.5 });
  }
  function windsock(x, z) {
    const g = new THREE.Group();
    const y = groundHeight(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 13, 6), SP.flatMat(0xdddddd));
    pole.position.y = 6.5; g.add(pole);
    const sock = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const segm = new THREE.Mesh(new THREE.CylinderGeometry(1.5 - i * 0.3, 1.2 - i * 0.3, 3, 8, 1, true),
        SP.flatMat(i % 2 ? P.white : 0xff7b2e, { side: THREE.DoubleSide }));
      segm.rotation.z = Math.PI / 2; segm.position.x = 1.8 + i * 2.9;
      sock.add(segm);
    }
    sock.position.y = 12.6; g.add(sock);
    g.position.set(x, y, z);
    group.add(g);
    animated.windsocks.push(sock);
  }
  function targetRing(isl) {
    // giant painted target on every island (the drop goal, readable from afar)
    const y = groundHeight(isl.x, isl.z) + 0.55;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(SP.TUNING.targetRadius, 40),
      new THREE.MeshLambertMaterial({ map: SP.textures.target }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(isl.x, y, isl.z);
    disc.receiveShadow = true;
    group.add(disc);
    isl.targetY = y;
    // flag poles around it so the ring reads in 3D, not just as paint
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 6.283;
      const px = isl.x + Math.cos(a) * (SP.TUNING.targetRadius + 4);
      const pz = isl.z + Math.sin(a) * (SP.TUNING.targetRadius + 4);
      const py = groundHeight(px, pz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 11, 6), SP.flatMat(P.white));
      pole.position.set(px, py + 5.5, pz); group.add(pole);
      const flag = box(4.4, 2.2, 0.2, SP.flatMat(i % 2 ? P.red : P.teal), px + 2.2, py + 9.8, pz, -a);
      group.add(flag);
    }
  }
  function runway(isl) {
    const y = groundHeight(isl.x, isl.z) + 0.7;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(34, 250),
      new THREE.MeshLambertMaterial({ map: SP.textures.runway }));
    strip.rotation.x = -Math.PI / 2; strip.rotation.z = Math.PI / 2.6;
    strip.position.set(isl.x, y, isl.z);
    strip.receiveShadow = true;
    group.add(strip);
    isl.runwayY = y; isl.runwayAngle = Math.PI / 2.6;
    // edge + PAPI lights, lit for Night Mail
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffdf8a });
    const dirx = Math.sin(isl.runwayAngle), dirz = Math.cos(isl.runwayAngle);
    for (let i = -5; i <= 5; i++) {
      for (const side of [-19, 19]) {
        const lx = isl.x + dirx * i * 24 + dirz * side;
        const lz = isl.z + dirz * i * 24 - dirx * side;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), lightMat);
        bulb.position.set(lx, groundHeight(lx, lz) + 1.6, lz);
        group.add(bulb);
      }
    }
    const papiCols = [0xff4444, 0xff4444, 0xffffff, 0xffffff];
    papiCols.forEach(function (col, i) {
      const lx = isl.x - dirx * 78 + dirz * (24 + i * 5);
      const lz = isl.z - dirz * 78 - dirx * (24 + i * 5);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 8),
        new THREE.MeshBasicMaterial({ color: col }));
      bulb.position.set(lx, groundHeight(lx, lz) + 2, lz);
      group.add(bulb);
    });
    // hangar + post office building
    const hx = isl.x + 98, hz = isl.z - 34, hy = groundHeight(hx, hz); // clear of the strip + sightlines
    const hangar = box(34, 15, 26, SP.flatMat(P.teal, { map: SP.textures.wood }), hx, hy + 7.5, hz, 0.4);
    const hRoof = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 35, 12, 1, false, 0, Math.PI),
      SP.flatMat(P.red));
    hRoof.rotation.z = Math.PI / 2; hRoof.rotation.y = 0.4;
    hRoof.position.set(hx, hy + 15, hz); hRoof.castShadow = true;
    group.add(hangar, hRoof);
    windsock(isl.x - 48, isl.z + 58);
  }
  function airRing(x, y, z, heading) {
    const g = new THREE.Group();
    // snow ring: chunky ice torus, snow cap, icicles, cyan glow (enn choice)
    const R = SP.TUNING.ringRadius;
    const torus = new THREE.Mesh(new THREE.TorusGeometry(R, R * 0.16, 20, 64),
      new THREE.MeshStandardMaterial({ color: 0xd6f2ff, roughness: 0.18, metalness: 0.05,
        emissive: 0x1f8fc4, emissiveIntensity: 0.42 }));
    g.add(torus);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, R * 0.055, 12, 64),
      new THREE.MeshBasicMaterial({ color: 0x7feaff }));
    rim.position.z = R * 0.13; g.add(rim);
    const rimBack = rim.clone(); rimBack.position.z = -R * 0.13; g.add(rimBack);
    // snow sparkle drifting in a band around the ice
    const spN = 90, spPos = new Float32Array(spN * 3);
    for (let i = 0; i < spN; i++) {
      const a = i / spN * 6.283 + (i % 7) * 0.09, rr = R + ((i * 37) % 11) - 5;
      spPos[i * 3] = Math.cos(a) * rr; spPos[i * 3 + 1] = Math.sin(a) * rr;
      spPos[i * 3 + 2] = ((i * 53) % 13) - 6;
    }
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute("position", new THREE.BufferAttribute(spPos, 3));
    g.add(new THREE.Points(spGeo, new THREE.PointsMaterial({ color: 0xffffff,
      size: 1.15, transparent: true, opacity: 0.9, depthWrite: false })));
    for (let i = 0; i < 12; i++) { // snow lumps + icicles, no dark tabs
      const a = i / 12 * 6.283;
      const lump = new THREE.Mesh(new THREE.SphereGeometry(3.1, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff }));
      lump.position.set(Math.cos(a) * R, Math.sin(a) * R + 2.6, 0);
      lump.scale.y = 0.6; g.add(lump);
      if (Math.sin(a) > 0.3) {
        const ice = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5, 7),
          SP.flatMat(0xeaf9ff));
        ice.rotation.x = Math.PI;
        ice.position.set(Math.cos(a) * R, Math.sin(a) * R - 5, 0); g.add(ice);
      }
    }
    g.position.set(x, y, z);
    g.rotation.y = heading;
    group.add(g);
    const ring = { group: g, pos: new THREE.Vector3(x, y, z), heading: heading, passed: false, pulse: 0 };
    animated.rings.push(ring);
    return ring;
  }
  function gull(rand) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), SP.flatMat(P.white));
    body.scale.set(1, 0.75, 1.9); g.add(body);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.8, 6), SP.flatMat(0xffb03a));
    beak.rotation.x = Math.PI / 2; beak.position.z = 3.4; g.add(beak);
    const wings = [];
    for (const side of [-1, 1]) {
      const wing = box(7.5, 0.28, 2.2, SP.flatMat(P.white), side * 4.4, 0.5, 0);
      const pivot = new THREE.Group(); pivot.add(wing); g.add(pivot);
      wings.push({ pivot: pivot, side: side });
    }
    group.add(g);
    // LimboAI-style states: circle -> dive (at a splashed parcel) -> climb
    animated.gulls.push({ g: g, wings: wings, state: "circle",
      cx: 0, cz: 0, r: 60 + rand() * 90, h: 70 + rand() * 60,
      phase: rand() * 6.28, speed: 0.14 + rand() * 0.1, diveTarget: null, t: 0 });
  }
  function boat(x, z, rand) {
    const g = new THREE.Group();
    const hull = box(7, 3.4, 20, SP.flatMat(P.red, { map: SP.textures.wood }), 0, 1.6, 0);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(3.5, 8, 4), SP.flatMat(P.red));
    bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.position.set(0, 1.6, 13);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 17, 6), SP.flatMat(P.wood));
    mast.position.y = 10; g.add(hull, bow, mast);
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0); sailShape.lineTo(0, 14); sailShape.lineTo(8.5, 1); sailShape.closePath();
    const sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape),
      SP.flatMat(P.cream, { side: THREE.DoubleSide, map: SP.textures.wing }));
    sail.position.set(0.4, 3.4, 0); g.add(sail);
    g.position.set(x, 0.4, z);
    group.add(g);
    animated.boats.push({ g: g, heading: rand() * 6.28, speed: 3 + rand() * 3, phase: rand() * 6.28 });
  }
  function cloud(x, y, z, rand) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
    const n = 4 + (rand() * 3 | 0);
    for (let i = 0; i < n; i++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(13 + rand() * 15, 0), mat);
      puff.position.set(i * 17 - n * 8, rand() * 6, (rand() - 0.5) * 18);
      puff.scale.y = 0.55;
      g.add(puff);
    }
    g.position.set(x, y, z);
    group.add(g);
    animated.clouds.push(g);
  }
  function buildSea() {
    const geo = new THREE.PlaneGeometry(12000, 8600, 110, 76);
    geo.rotateX(-Math.PI / 2);
    seaBase = geo.attributes.position.array.slice();
    sea = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
      color: P.sea, specular: 0xbfeaff, shininess: 90,
      flatShading: true, transparent: true, opacity: 0.96
    }));
    sea.position.set(2100, 0, -760);
    group.add(sea);
  }
  function build(scene) {
    const rand = SP.rng(20261219);
    hemi = new THREE.HemisphereLight(0xcdf2ff, 0x3d7a5a, 0.95);
    scene.add(hemi);
    sunLight = new THREE.DirectionalLight(0xfff2d0, 1.65);
    sunLight.position.set(600, 900, 350);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.left = -420; sunLight.shadow.camera.right = 420;
    sunLight.shadow.camera.top = 420; sunLight.shadow.camera.bottom = -420;
    sunLight.shadow.camera.far = 2600;
    scene.add(sunLight); scene.add(sunLight.target);
    // sun disc + sky dome gradient feel via fog + background
    const sun = new THREE.Mesh(new THREE.CircleGeometry(120, 32),
      new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false }));
    sun.position.set(5200, 1500, -4200); sun.lookAt(2000, 200, -700);
    group.add(sun);
    buildSea();
    for (const isl of SP.ISLANDS) {
      buildIsland(isl, rand);
      if (isl.kind === "runway") runway(isl); else targetRing(isl);
      if (isl.kind === "lighthouse") lighthouse(isl);
      if (isl.kind === "windmills") {
        windmill(isl.x - isl.r * 0.45, isl.z + isl.r * 0.2, rand);
        windmill(isl.x + isl.r * 0.5, isl.z - isl.r * 0.35, rand);
      }
      const houses = isl.kind === "harbour" ? 9 : isl.kind === "houses" ? 6 : 3;
      for (let i = 0; i < houses; i++) {
        const a = rand() * 6.28, d = isl.r * (0.45 + rand() * 0.38);
        const hx = isl.x + Math.cos(a) * d, hz = isl.z + Math.sin(a) * d;
        if (groundHeight(hx, hz) > 2.5) house(hx, hz, rand);
      }
      for (let i = 0; i < 16; i++) {
        const a = rand() * 6.28, d = isl.r * (0.3 + rand() * 0.6);
        const tx = isl.x + Math.cos(a) * d, tz = isl.z + Math.sin(a) * d;
        let clear = Math.hypot(tx - isl.x, tz - isl.z) > SP.TUNING.targetRadius + 16;
        if (isl.kind === "runway") { // keep the strip and its sightlines clear
          const ra = isl.runwayAngle || 0;
          const across = (tx - isl.x) * Math.cos(ra) - (tz - isl.z) * Math.sin(ra);
          clear = Math.abs(across) > 52;
        }
        if (groundHeight(tx, tz) > 2 && clear) tree(tx, tz, rand);
      }
      if (isl.kind !== "runway") windsock(isl.x + isl.r * 0.55, isl.z + isl.r * 0.45);
    }
    // 18 bonus air rings strung along the chain between islands
    for (let i = 0; i < SP.ISLANDS.length - 1; i++) {
      const a = SP.ISLANDS[i], b = SP.ISLANDS[i + 1];
      const heading = Math.atan2(b.x - a.x, b.z - a.z);
      airRing((a.x + b.x) / 2, 105 + (i % 3) * 26, (a.z + b.z) / 2, heading);
      if (i % 2 === 0) airRing(a.x + (b.x - a.x) * 0.28, 78 + (i % 4) * 18,
        a.z + (b.z - a.z) * 0.28, heading);
    }
    // trim/pad to exactly 18
    while (animated.rings.length > 18) {
      const r = animated.rings.pop(); group.remove(r.group);
    }
    for (let i = 0; i < 14; i++) {
      const isl = SP.ISLANDS[i % SP.ISLANDS.length];
      gull(rand);
      const gl = animated.gulls[animated.gulls.length - 1];
      gl.cx = isl.x; gl.cz = isl.z;
    }
    boat(300, 260, rand); boat(1050, -420, rand); boat(2100, -300, rand);
    boat(2900, -1150, rand); boat(3800, -820, rand);
    for (let i = 0; i < 26; i++)
      cloud(-500 + rand() * 5600, 240 + rand() * 190, -2400 + rand() * 3200, rand);
    scene.add(group);
  }
  function setTimeOfDay(mode) {
    // one lighting language, three moods (threejs director: continuity)
    if (mode === "dusk") {
      sunLight.color.set(0xffb36b); sunLight.intensity = 1.25;
      hemi.intensity = 0.62;
    } else if (mode === "dawn") {
      sunLight.color.set(0xffd9a0); sunLight.intensity = 1.45; hemi.intensity = 0.85;
    } else if (mode === "storm") {
      sunLight.color.set(0xdfe8ee); sunLight.intensity = 1.1; hemi.intensity = 0.8;
    } else {
      sunLight.color.set(0xfff2d0); sunLight.intensity = 1.65; hemi.intensity = 0.95;
    }
  }
  function update(dt, t, wind, planePos) {
    // sea: Gerstner-lite sum of sines, height follows wind state
    if (sea) {
      const pos = sea.geometry.attributes.position;
      const amp = 0.55 + wind.speed * 0.09;
      for (let i = 0; i < pos.count; i++) {
        const x = seaBase[i * 3], z = seaBase[i * 3 + 2];
        pos.setY(i, Math.sin(x * 0.021 + t * 1.25) * amp +
                    Math.cos(z * 0.017 + t * 0.9) * amp * 0.8 +
                    Math.sin((x + z) * 0.008 + t * 0.55) * amp * 0.6);
      }
      pos.needsUpdate = true;
      sea.geometry.computeVertexNormals();
    }
    for (const f of animated.foam) {
      const s = 1 + Math.sin(t * 1.4 + f.position.x * 0.01) * 0.025;
      f.scale.set(s, s, 1);
      f.material.opacity = 0.38 + Math.sin(t * 1.4 + f.position.x * 0.01) * 0.14;
    }
    for (const wm of animated.windmills)
      wm.sails.rotation.z += dt * wm.speed * (0.5 + wind.speed * 0.16 + wind.gustNow * 0.1);
    for (const sock of animated.windsocks) {
      sock.rotation.y = -wind.dir + Math.PI;
      sock.rotation.z = -0.12 - Math.min(0.5, wind.speed * 0.03) +
        Math.sin(t * 6) * 0.05 * (1 + wind.gustNow * 0.2);
    }
    for (const beam of animated.lighthouseBeams) beam.rotation.y += dt * 0.55;
    for (const ring of animated.rings) {
      ring.pulse = Math.max(0, ring.pulse - dt * 1.6);
      const s = 1 + ring.pulse * 0.22 + Math.sin(t * 2.2 + ring.pos.x * 0.01) * 0.015;
      ring.group.scale.set(s, s, s);
    }
    for (const gl of animated.gulls) { // LimboAI states
      gl.t += dt;
      if (gl.state === "circle") {
        gl.phase += dt * gl.speed * 2.2;
        gl.g.position.set(gl.cx + Math.cos(gl.phase) * gl.r,
          gl.h + Math.sin(t * 1.3 + gl.phase * 3) * 4,
          gl.cz + Math.sin(gl.phase) * gl.r);
        gl.g.rotation.y = -gl.phase;
        gl.g.rotation.z = 0.35;
      } else if (gl.state === "dive" && gl.diveTarget) {
        const to = gl.diveTarget.clone().sub(gl.g.position);
        const d = to.length();
        gl.g.position.add(to.normalize().multiplyScalar(dt * 46));
        gl.g.lookAt(gl.diveTarget);
        if (d < 14 || gl.t > 4) { gl.state = "climb"; gl.t = 0; }
      } else { // climb back to the circle
        gl.g.position.y += dt * 22;
        gl.g.rotation.z *= 0.96;
        if (gl.g.position.y > gl.h) { gl.state = "circle"; gl.t = 0; }
      }
      const flap = Math.sin(t * (gl.state === "dive" ? 2 : 9) + gl.phase * 7) * 0.55;
      for (const w of gl.wings) w.pivot.rotation.z = w.side * flap;
    }
    for (const b of animated.boats) {
      b.phase += dt;
      b.g.position.y = 0.4 + Math.sin(b.phase * 1.4) * (0.35 + wind.speed * 0.05);
      b.g.rotation.z = Math.sin(b.phase * 1.1) * 0.06;
      b.g.rotation.x = Math.cos(b.phase * 0.9) * 0.045;
      // boats turn away from the runway line (behaviour, not jitter)
      const home = SP.ISLANDS[0];
      if (Math.hypot(b.g.position.x - home.x, b.g.position.z - home.z) < 330)
        b.heading += dt * 0.5;
      b.g.position.x += Math.sin(b.heading) * b.speed * dt;
      b.g.position.z += Math.cos(b.heading) * b.speed * dt;
      b.g.rotation.y = b.heading;
    }
    for (const cl of animated.clouds) {
      cl.position.x += (wind.speed * 1.6 + 2) * dt;
      if (cl.position.x > 5400) cl.position.x = -700;
    }
    if (planePos && sunLight) { // shadow frustum follows the plane
      sunLight.position.set(planePos.x + 600, 900, planePos.z + 350);
      sunLight.target.position.copy(planePos);
    }
  }
  function gullsDiveAt(pos) {
    let sent = 0;
    for (const gl of animated.gulls) {
      if (gl.state === "circle" && gl.g.position.distanceTo(pos) < 700 && sent < 3) {
        gl.state = "dive"; gl.diveTarget = pos.clone(); gl.t = 0; sent++;
      }
    }
  }
  return { build: build, update: update, groundHeight: groundHeight,
    setTimeOfDay: setTimeOfDay, rings: animated.rings, gullsDiveAt: gullsDiveAt,
    group: group };
})();
