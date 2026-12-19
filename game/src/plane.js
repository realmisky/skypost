// Aircraft + fox pilot — one job: build the chunky mail plane (TRELLIS
// silhouette bar: fat fuselage, big wings, fox head and scarf read at 25%
// thumbnail). Parcel stack sits visibly on the wings and shrinks per drop.
SP.plane = (function () {
  const P = SP.PALETTE;
  function box(w, h, d, mat, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = true;
    return m;
  }
  function buildFox(scarfColor) {
    const fox = new THREE.Group();
    const orange = SP.flatMat(P.fox), cream = SP.flatMat(P.cream),
      dark = SP.flatMat(0x3a2a20);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, 1), orange);
    head.castShadow = true; fox.add(head);
    const muzzle = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.9, 8), cream);
    muzzle.rotation.x = Math.PI / 2.15; muzzle.position.set(0, -0.35, 1.55);
    fox.add(muzzle);
    const nose = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), dark);
    nose.position.set(0, -0.18, 2.45); fox.add(nose);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.7, 6), orange);
      ear.position.set(side * 0.95, 1.55, -0.15); ear.rotation.z = -side * 0.28;
      ear.castShadow = true; fox.add(ear);
      const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.8, 6), dark);
      earTip.position.set(side * 1.18, 2.15, -0.15); earTip.rotation.z = -side * 0.28;
      fox.add(earTip);
      // goggles: brass rims + dark glass, pushed up on the forehead
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.16, 8, 16),
        SP.flatMat(0xb08a3e, { roughness: 0.4 }));
      rim.position.set(side * 0.62, 0.72, 1.28); fox.add(rim);
      const glass = new THREE.Mesh(new THREE.CircleGeometry(0.46, 16),
        new THREE.MeshBasicMaterial({ color: 0x1d3a4a }));
      glass.position.set(side * 0.62, 0.72, 1.3); fox.add(glass);
      const eye = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), dark);
      eye.position.set(side * 0.62, 0.28, 1.42); fox.add(eye);
      const cheek = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 0), cream);
      cheek.position.set(side * 0.95, -0.62, 0.75); cheek.scale.set(1, 0.8, 1);
      fox.add(cheek);
    }
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.5, 2.4, 10),
      SP.flatMat(P.teal, { map: SP.textures.woodLight }));
    body.position.y = -2.1; fox.add(body);
    // scarf: segmented ribbon animated in the slipstream
    const scarfMat = SP.flatMat(scarfColor || P.gold, { side: THREE.DoubleSide });
    const scarfSegs = [];
    let parent = fox, px = 0, py = -1.15, pz = -0.7;
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Group();
      seg.position.set(px, py, pz);
      const cloth = box(1.5 - i * 0.14, 0.22, 1.7, scarfMat, 0, 0, -0.85);
      seg.add(cloth); parent.add(seg);
      scarfSegs.push(seg);
      parent = seg; px = 0; py = 0; pz = -1.65;
    }
    const collar = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.42, 8, 16), scarfMat);
    collar.rotation.x = Math.PI / 2.3; collar.position.y = -1.2;
    fox.add(collar);
    fox.userData.scarfSegs = scarfSegs;
    return fox;
  }

  // Snow Jet no.5 (enn choice): white-cyan sleek jet, delta wing, twin
  // glow engines, fox in bubble canopy facing flight direction.
  function buildJet(paint) {
    const g = new THREE.Group();
    const accent = paint ? paint.color : 0x19b8d6; // hangar paint, cosmetic
    const white = SP.flatMat(0xf4fbff), cyan = SP.flatMat(accent),
      dark = SP.flatMat(0x22384a);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 0.7, 14.5, 14), white);
    body.rotation.x = Math.PI / 2; body.castShadow = true; g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.5, 5.2, 14), cyan);
    nose.rotation.x = Math.PI / 2; nose.position.z = 9.4; nose.castShadow = true; g.add(nose);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.05, 10, 14, 1, true),
      SP.flatMat(accent, { side: THREE.DoubleSide }));
    stripe.rotation.x = Math.PI / 2; stripe.position.set(0, 0.62, 0.6);
    stripe.scale.set(1.001, 1, 0.3); g.add(stripe);
    // bubble canopy + fox pilot, gaze forward
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.7, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0x9fe4ff, transparent: true,
        opacity: 0.45, roughness: 0.15, metalness: 0.1 }));
    canopy.position.set(0, 1.55, 2.6); canopy.scale.set(0.92, 0.78, 1.55); g.add(canopy);
    const fox = buildFox(paint && paint.id !== "cyan" ? paint.color : null);
    fox.position.set(0, 1.85, 2.4); fox.scale.setScalar(0.98);
    g.add(fox);
    // delta wings swept back, cyan tips
    for (const sx of [-1, 1]) {
      const shape = new THREE.Shape();
      shape.moveTo(0, 2.6); shape.lineTo(sx * 10.5, -3.4); shape.lineTo(sx * 10.5, -5.2);
      shape.lineTo(0, -4.4); shape.closePath();
      const wing = new THREE.Mesh(new THREE.ExtrudeGeometry(shape,
        { depth: 0.38, bevelEnabled: false }), white);
      wing.rotation.x = Math.PI / 2; wing.position.set(0, -0.35, 0.4);
      wing.castShadow = true; g.add(wing);
      const tip = box(2.2, 0.44, 2.0, cyan, sx * 9.6, -0.32, -3.9); g.add(tip);
      // twin glow engines under wings
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.1, 4.6, 12), dark);
      eng.rotation.x = Math.PI / 2; eng.position.set(sx * 4.6, -1.25, -2.6);
      eng.castShadow = true; g.add(eng);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.82, 16),
        new THREE.MeshBasicMaterial({ color: 0x66f2ff }));
      glow.position.set(sx * 4.6, -1.25, -4.95); glow.rotation.y = Math.PI; g.add(glow);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.62, 3.4, 10),
        new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.75 }));
      flame.rotation.x = -Math.PI / 2; flame.position.set(sx * 4.6, -1.25, -6.6); g.add(flame);
      // ski gear for snow
      const ski = box(0.7, 0.28, 5.2, cyan, sx * 2.1, -3.1, 1.6); g.add(ski);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.6, 6), dark);
      leg.position.set(sx * 2.1, -1.9, 1.6); g.add(leg);
    }
    // tail fin cyan + horizontal tail
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0); finShape.lineTo(3.4, 0.3); finShape.lineTo(2.2, 4.4);
    finShape.lineTo(0.2, 4.2); finShape.closePath();
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape,
      { depth: 0.36, bevelEnabled: false }), cyan);
    fin.rotation.y = Math.PI / 2; fin.position.set(0.18, 0.7, -7.6);
    fin.castShadow = true; g.add(fin);
    g.add(box(8.6, 0.34, 2.4, white, 0, 0.5, -6.9));
    // parcel stack on wing roots — shrinks per drop (the hook, drawn)
    const parcelMat = SP.flatMat(0xffffff, { map: SP.textures.parcel });
    const stack = new THREE.Group(); const slots = [];
    const positions = [[-3.2,0.85,0.2],[3.2,0.85,0.2],[-5.6,0.85,-1.2],[5.6,0.85,-1.2],
      [-3.2,2.95,0.2],[3.2,2.95,0.2],[-4.4,0.85,-0.5],[4.4,0.85,-0.5],
      [-4.4,2.95,-0.5],[4.4,2.95,-0.5],[0,1.7,-4.6],[0,1.7,-6.2],
      [-1.9,0.85,1.4],[1.9,0.85,1.4]];
    for (const p of positions) {
      const parcel = box(2.4, 2.0, 2.4, parcelMat, p[0], p[1], p[2]);
      stack.add(parcel); slots.push(parcel);
    }
    g.add(stack);
    const prop = new THREE.Group(); // jet: no prop, keep interface
    g.userData = { prop: prop, fox: fox, stackSlots: slots, gear: null };
    return g;
  }
  function build(planeDef, paint) {
    if (planeDef.id === "jet") return buildJet(paint);
    const g = new THREE.Group();
    const red = SP.flatMat(P.red), creamWing = SP.flatMat(0xffffff, { map: SP.textures.wing }),
      dark = SP.flatMat(0x333333), wood = SP.flatMat(P.wood, { map: SP.textures.wood });
    const isMono = planeDef.id === "mono", isTwin = planeDef.id === "twin";
    const fat = isMono ? 0.82 : isTwin ? 1.22 : 1.0;
    // fuselage: fat teardrop from lathe-like stacked spheres + cylinder
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.9 * fat, 0.85 * fat, 13.5, 14), red);
    body.rotation.x = Math.PI / 2; body.castShadow = true; g.add(body);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.95 * fat, 14, 12), red);
    nose.position.z = 6.4; nose.scale.z = 0.85; nose.castShadow = true; g.add(nose);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1.9 * fat, 14, 12), red);
    belly.position.set(0, -0.25, 1.2); belly.scale.set(1, 0.94, 1.7); g.add(belly);
    // cream cheatline stripe
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.94 * fat, 1.2 * fat, 9, 14, 1, true),
      SP.flatMat(P.cream, { side: THREE.DoubleSide }));
    stripe.rotation.x = Math.PI / 2; stripe.position.set(0, 0.55, 0.4);
    stripe.scale.set(1.001, 1, 0.32); g.add(stripe);
    // cockpit opening + fox pilot (head tracks the next ring: LimboAI)
    const cockpitRim = new THREE.Mesh(new THREE.TorusGeometry(1.55 * fat, 0.34, 8, 18), wood);
    cockpitRim.rotation.x = Math.PI / 2; cockpitRim.position.set(0, 1.72 * fat, -0.6);
    g.add(cockpitRim);
    const fox = buildFox();
    fox.position.set(0, 2.75 * fat, -0.6);
    fox.scale.setScalar(1.12);
    g.add(fox);
    // wings
    const span = isMono ? 21 : isTwin ? 24 : 19;
    const chord = isMono ? 3.4 : 4.1;
    function wing(y, z, s, c) {
      const w = box(s, 0.42, c, creamWing, 0, y, z);
      // red tips
      const tipL = box(2.6, 0.46, c, red, -s / 2 + 1.3, y, z);
      const tipR = box(2.6, 0.46, c, red, s / 2 - 1.3, y, z);
      g.add(w, tipL, tipR);
      return w;
    }
    if (isMono) {
      wing(0.9, 2.2, span, chord);
    } else {
      wing(3.6, 2.4, span, chord);            // top wing
      wing(-0.9, 2.4, span * 0.92, chord);    // bottom wing
      for (const sx of [-1, 1]) for (const zz of [1.1, 3.7]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 4.7, 6), wood);
        strut.position.set(sx * span * 0.36, 1.35, zz);
        strut.rotation.z = sx * 0.1; g.add(strut);
      }
      const cabane = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 2.4, 6), wood);
      cabane.position.set(-1.1, 2.7, 2.4); cabane.rotation.z = 0.5; g.add(cabane);
      const cabane2 = cabane.clone(); cabane2.position.x = 1.1; cabane2.rotation.z = -0.5;
      g.add(cabane2);
    }
    if (isTwin) { // twin booms + twin tails
      for (const sx of [-1, 1]) {
        const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.4, 11, 8), red);
        boom.rotation.x = Math.PI / 2; boom.position.set(sx * 5.6, 0.6, -2.5);
        g.add(boom);
      }
    }
    // tail
    const tailSpan = isTwin ? 13 : 8.4;
    const hTail = box(tailSpan, 0.36, 2.9, creamWing, 0, 0.55, -6.6);
    g.add(hTail);
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0); finShape.lineTo(3.1, 0.4); finShape.lineTo(2.5, 3.6);
    finShape.lineTo(0.4, 3.9); finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.36, bevelEnabled: false });
    const finOffsets = isTwin ? [-5.6, 5.6] : [0];
    for (const fx of finOffsets) {
      const fin = new THREE.Mesh(finGeo, red);
      fin.rotation.y = Math.PI / 2;
      fin.position.set(fx + 0.18, 0.6, -8.1);
      fin.castShadow = true; g.add(fin);
    }
    // propeller: two blades + translucent disc, spins with throttle
    const prop = new THREE.Group();
    for (const a of [0, Math.PI / 2]) {
      const blade = box(0.85, 7.6, 0.22, wood, 0, 0, 0);
      blade.rotation.z = a; prop.add(blade);
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(3.9, 28),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16,
        side: THREE.DoubleSide, depthWrite: false }));
    prop.add(disc);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.9, 12), SP.flatMat(P.gold));
    spinner.rotation.x = Math.PI / 2; spinner.position.z = 0.7; prop.add(spinner);
    prop.position.z = 8.35;
    g.add(prop);
    // landing gear
    const gear = new THREE.Group();
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 3.4, 6), dark);
      leg.position.set(sx * 1.9, -2.6, 3.4); leg.rotation.z = sx * 0.42; gear.add(leg);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.8, 14), dark);
      wheel.rotation.z = Math.PI / 2; wheel.position.set(sx * 2.75, -4.15, 3.4);
      wheel.castShadow = true; gear.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.9, 10), SP.flatMat(P.gold));
      hub.rotation.z = Math.PI / 2; hub.position.copy(wheel.position); gear.add(hub);
      const spat = box(1.1, 1.7, 3.4, red, sx * 2.75, -3.55, 3.4); gear.add(spat);
    }
    const tailWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.45, 10), dark);
    tailWheel.rotation.z = Math.PI / 2; tailWheel.position.set(0, -1.35, -6.4);
    gear.add(tailWheel);
    g.add(gear);
    // parcel stack on the wings — the hook, drawn: it shrinks every drop
    const parcelMat = SP.flatMat(0xffffff, { map: SP.textures.parcel });
    const stack = new THREE.Group();
    const slots = [];
    const wingY = isMono ? 1.35 : -0.42;
    const positions = [
      [-4.6, wingY + 1.05, 2.4], [4.6, wingY + 1.05, 2.4],
      [-7.4, wingY + 1.05, 2.4], [7.4, wingY + 1.05, 2.4],
      [-4.6, wingY + 3.15, 2.4], [4.6, wingY + 3.15, 2.4],
      [-6.0, wingY + 1.05, 2.4], [6.0, wingY + 1.05, 2.4],
      [-6.0, wingY + 3.15, 2.4], [6.0, wingY + 3.15, 2.4],
      [0, 2.2, -3.6], [0, 2.2, -5.4], [-2.9, wingY + 1.05, 2.4], [2.9, wingY + 1.05, 2.4]
    ];
    for (const p of positions) {
      const parcel = box(2.5, 2.1, 2.5, parcelMat, p[0], p[1], p[2]);
      parcel.rotation.y = (p[0] * 7 % 1) * 0.3;
      stack.add(parcel); slots.push(parcel);
    }
    g.add(stack);
    g.userData = { prop: prop, fox: fox, stackSlots: slots, gear: gear };
    return g;
  }
  // cockpit interior: lit gauge panel, yoke, windshield frame, nose ahead.
  // Fixed contract (camera-systems): instruments always readable.
  function buildCockpit() {
    const g = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.3, 0.5),
      new THREE.MeshBasicMaterial({ map: SP.textures.panel }));
    panel.position.set(0, -2.05, -3.9); panel.rotation.x = -0.16;
    g.add(panel);
    const dashTop = box(6.4, 0.35, 1.5, SP.flatMat(0x4a3421, { map: SP.textures.wood }), 0, -0.88, -3.8);
    g.add(dashTop);
    // needle meshes over the six gauges, driven by flight state
    const needles = [];
    for (let i = 0; i < 6; i++) {
      const pivot = new THREE.Group();
      const needle = box(0.05, 0.5, 0.05, new THREE.MeshBasicMaterial({ color: 0xc1272d }), 0, 0.22, 0);
      pivot.add(needle);
      pivot.position.set(-2.42 + i * 0.97, -1.92, -3.62);
      g.add(pivot); needles.push(pivot);
    }
    const yoke = new THREE.Group();
    const yokeRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.16, 8, 20),
      SP.flatMat(0x4a3421, { map: SP.textures.wood }));
    yoke.add(yokeRing);
    const yokeHub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), SP.flatMat(P.gold));
    yoke.add(yokeHub);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.8, 8), SP.flatMat(0x333333));
    column.rotation.x = Math.PI / 2.4; column.position.set(0, -0.5, 0.7); yoke.add(column);
    yoke.position.set(0, -2.45, -2.2); yoke.scale.setScalar(0.82);
    g.add(yoke);
    // windshield frame posts
    for (const sx of [-1, 1]) {
      const post = box(0.2, 3.8, 0.2, SP.flatMat(P.red), sx * 2.75, 0.75, -3.9);
      post.rotation.z = sx * 0.22; g.add(post);
    }
    const header = box(5.8, 0.32, 0.3, SP.flatMat(P.red), 0, 2.55, -3.9);
    g.add(header);
    // nose + prop disc visible over the dash
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.7, 14, 12), SP.flatMat(P.red));
    nose.position.set(0, -1.85, -8.2); nose.scale.set(1, 0.82, 1.5); g.add(nose);
    const propDisc = new THREE.Mesh(new THREE.CircleGeometry(3.6, 28),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13,
        side: THREE.DoubleSide, depthWrite: false }));
    propDisc.position.set(0, -1.6, -10.2); g.add(propDisc);
    g.userData = { needles: needles, yoke: yoke, propDisc: propDisc };
    return g;
  }
  return { build: build, buildCockpit: buildCockpit, buildFox: buildFox };
})();
