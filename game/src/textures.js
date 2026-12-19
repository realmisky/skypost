// Procedural canvas textures (Material Maker technique: node-noise style
// wood / rock / grass speckle / wing fabric — no flat-colour surfaces, no
// external assets). One palette family across every material.
SP.textures = (function () {
  function canvas(w, h) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    return [c, c.getContext("2d")];
  }
  function tex(c, rx, ry) {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx || 1, ry || 1);
    t.anisotropy = 4;
    return t;
  }
  function speckle(ctx, w, h, colors, n, rMin, rMax, rand) {
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = colors[(rand() * colors.length) | 0];
      const r = rMin + rand() * (rMax - rMin);
      ctx.beginPath();
      ctx.arc(rand() * w, rand() * h, r, 0, 6.283);
      ctx.fill();
    }
  }
  const rand = SP.rng(1234567);
  // wing fabric: cream with red stripes + rib stitching
  function wingFabric() {
    const [c, x] = canvas(256, 256);
    x.fillStyle = "#fff3d6"; x.fillRect(0, 0, 256, 256);
    x.fillStyle = "#c1272d"; x.fillRect(0, 0, 256, 34); x.fillRect(0, 222, 256, 34);
    x.strokeStyle = "rgba(160,120,70,.55)"; x.lineWidth = 3;
    for (let i = 0; i <= 256; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke(); }
    speckle(x, 256, 256, ["rgba(220,190,140,.5)", "rgba(255,255,255,.6)"], 500, 1, 3, rand);
    return tex(c);
  }
  function woodPlanks(base, dark) {
    const [c, x] = canvas(256, 256);
    x.fillStyle = base; x.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 42) {
      x.fillStyle = dark; x.fillRect(0, y, 256, 4);
      for (let i = 0; i < 26; i++) {
        x.strokeStyle = "rgba(70,45,25," + (0.12 + rand() * 0.2) + ")";
        x.lineWidth = 1.6; x.beginPath();
        const yy = y + 5 + rand() * 34;
        x.moveTo(0, yy); x.bezierCurveTo(80, yy + rand() * 6 - 3, 170, yy + rand() * 6 - 3, 256, yy);
        x.stroke();
      }
    }
    return tex(c, 2, 2);
  }
  function grassTex() {
    const [c, x] = canvas(256, 256);
    x.fillStyle = "#58b368"; x.fillRect(0, 0, 256, 256);
    speckle(x, 256, 256, ["#3d9450", "#6fc97e", "#8fd694", "#2f7d40"], 2600, 1, 4, rand);
    x.strokeStyle = "rgba(47,125,64,.7)"; x.lineWidth = 1.4;
    for (let i = 0; i < 700; i++) {
      const px = rand() * 256, py = rand() * 256;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + rand() * 4 - 2, py - 5 - rand() * 5); x.stroke();
    }
    return tex(c, 6, 6);
  }
  function rockTex() {
    const [c, x] = canvas(256, 256);
    x.fillStyle = "#8a7f72"; x.fillRect(0, 0, 256, 256);
    speckle(x, 256, 256, ["#6f6459", "#a29584", "#7d7163", "#b8ab98"], 900, 3, 14, rand);
    x.strokeStyle = "rgba(60,52,44,.5)"; x.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      x.beginPath();
      let px = rand() * 256, py = rand() * 256; x.moveTo(px, py);
      for (let j = 0; j < 4; j++) { px += rand() * 40 - 20; py += rand() * 40 - 20; x.lineTo(px, py); }
      x.stroke();
    }
    return tex(c, 3, 3);
  }
  function roofTex() {
    const [c, x] = canvas(128, 128);
    x.fillStyle = "#b5502f"; x.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      x.fillStyle = "rgba(0,0,0,.22)"; x.fillRect(0, y + 12, 128, 4);
      x.fillStyle = "rgba(255,220,190,.25)"; x.fillRect(0, y, 128, 3);
    }
    return tex(c, 2, 2);
  }
  // painted target ring: concentric red/white, giant and readable
  function targetTex() {
    const [c, x] = canvas(512, 512);
    const rings = ["#c1272d", "#ffffff", "#c1272d", "#ffffff", "#ffd166"];
    for (let i = 0; i < rings.length; i++) {
      x.fillStyle = rings[i];
      x.beginPath(); x.arc(256, 256, 256 - i * 52, 0, 6.283); x.fill();
    }
    x.fillStyle = "#c1272d";
    x.beginPath(); x.arc(256, 256, 34, 0, 6.283); x.fill();
    x.fillStyle = "#ffffff"; x.font = "900 44px Trebuchet MS"; x.textAlign = "center";
    x.fillText("POST", 256, 118);
    speckle(x, 512, 512, ["rgba(90,70,40,.18)"], 500, 1, 4, rand);
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  }
  // runway: asphalt, threshold bars, centreline, numbers
  function runwayTex() {
    const [c, x] = canvas(256, 1024);
    x.fillStyle = "#3c4650"; x.fillRect(0, 0, 256, 1024);
    speckle(x, 256, 1024, ["#46525e", "#333d47", "#525f6c"], 2200, 1, 3, rand);
    x.fillStyle = "#ffffff";
    x.fillRect(10, 0, 8, 1024); x.fillRect(238, 0, 8, 1024);
    for (let i = 0; i < 6; i++) x.fillRect(28 + i * 36, 26, 20, 110);       // threshold
    for (let i = 0; i < 6; i++) x.fillRect(28 + i * 36, 1024 - 136, 20, 110);
    for (let y = 200; y < 860; y += 92) x.fillRect(120, y, 16, 52);          // centreline
    x.font = "900 74px Trebuchet MS"; x.textAlign = "center";
    x.fillText("09", 128, 250);
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  }
  // parcel cardboard with tape cross + stamp (Pixelorama-style crisp icon)
  function parcelTex() {
    const [c, x] = canvas(128, 128);
    x.fillStyle = "#c99a5e"; x.fillRect(0, 0, 128, 128);
    speckle(x, 128, 128, ["#b98a4f", "#dbb075"], 300, 1, 3, rand);
    x.fillStyle = "#8a5a30"; x.fillRect(56, 0, 16, 128); x.fillRect(0, 56, 128, 16);
    x.fillStyle = "#fff3d6"; x.fillRect(78, 12, 38, 30);
    x.fillStyle = "#c1272d"; x.font = "900 17px Trebuchet MS"; x.textAlign = "center";
    x.fillText("AIR", 97, 33);
    return tex(c);
  }
  // cockpit instrument panel: six lit gauges (drawn once, needles are 3D)
  function panelTex() {
    const [c, x] = canvas(1024, 384);
    x.fillStyle = "#26313a"; x.fillRect(0, 0, 1024, 384);
    speckle(x, 1024, 384, ["#2e3c46", "#1e282f"], 700, 1, 3, rand);
    const gauges = [
      ["AIRSPEED", "KT"], ["ALTITUDE", "FT"], ["HEADING", "DEG"],
      ["FUEL", "%"], ["CLIMB", "FPM"], ["RPM", "x100"]
    ];
    gauges.forEach(function (g, i) {
      const cx = 112 + i * 160, cy = 168, r = 72;
      const grad = x.createRadialGradient(cx, cy, 8, cx, cy, r);
      grad.addColorStop(0, "#fff8e6"); grad.addColorStop(1, "#e8d9b0");
      x.fillStyle = "#10161b"; x.beginPath(); x.arc(cx, cy, r + 9, 0, 6.283); x.fill();
      x.fillStyle = grad; x.beginPath(); x.arc(cx, cy, r, 0, 6.283); x.fill();
      x.strokeStyle = "#26313a"; x.lineWidth = 3;
      for (let a = 0; a < 12; a++) {
        const t = a / 12 * 6.283;
        x.beginPath();
        x.moveTo(cx + Math.sin(t) * (r - 14), cy - Math.cos(t) * (r - 14));
        x.lineTo(cx + Math.sin(t) * (r - 4), cy - Math.cos(t) * (r - 4));
        x.stroke();
      }
      x.fillStyle = "#c1272d"; x.beginPath(); x.arc(cx, cy, 7, 0, 6.283); x.fill();
      x.fillStyle = "#26313a"; x.font = "900 21px Trebuchet MS"; x.textAlign = "center";
      x.fillText(g[0], cx, cy + 42);
      x.font = "700 16px Trebuchet MS"; x.fillText(g[1], cx, cy + 62);
      // warm lamp glow so gauges read as lit, not drawn
      const lamp = x.createRadialGradient(cx, cy - r - 16, 2, cx, cy - r - 16, 40);
      lamp.addColorStop(0, "rgba(255,214,120,.95)"); lamp.addColorStop(1, "rgba(255,214,120,0)");
      x.fillStyle = lamp; x.beginPath(); x.arc(cx, cy - r - 16, 40, 0, 6.283); x.fill();
    });
    x.fillStyle = "#ffd166"; x.font = "900 30px Trebuchet MS"; x.textAlign = "center";
    x.fillText("SKYPOST AIR MAIL", 512, 352);
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  }
  return {
    wing: wingFabric(), wood: woodPlanks("#9a6a42", "#6f4a2a"),
    woodLight: woodPlanks("#c9a06a", "#96703f"), grass: grassTex(),
    rock: rockTex(), roof: roofTex(), target: targetTex(),
    runway: runwayTex(), parcel: parcelTex(), panel: panelTex()
  };
})();
SP.mat = function (color, opts) {
  const o = opts || {};
  return new THREE.MeshLambertMaterial(Object.assign({ color: color }, o));
};
SP.flatMat = function (color, opts) { // flat-shaded low-poly family
  const o = opts || {};
  return new THREE.MeshStandardMaterial(Object.assign(
    { color: color, flatShading: true, roughness: 0.92, metalness: 0.0 }, o));
};
