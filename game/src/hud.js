// HUD + screens — one job: DOM interface. game-ui-ux rules: anchored
// layout at 1280x800 reference, screen stack (only top screen takes input),
// warnings are icon + label never colour alone, important text >= 28px.
SP.hud = (function () {
  const $ = function (id) { return document.getElementById(id); };
  let toastTimer = null, lastParcels = -1, lastScore = -1;
  const stack = ["title"]; // screen stack, top takes input
  function showScreen(name) {
    for (const s of ["title", "results", "pause", "hangar", "records"])
      $(s).classList.toggle("on", s === name);
    $("hud").style.display = (name === "flight" || name === "pause") ? "block" : "none";
    if (name !== "flight") { stack.length = 0; stack.push(name); }
    else { stack.length = 0; stack.push("flight"); }
    const focusTarget = { title: "startBtn", results: "againBtn", pause: "resumeBtn",
      hangar: "hangarClose", records: "recordsClose" }[name];
    if (focusTarget) { const el = $(focusTarget); if (el) el.focus({ preventScroll: true }); }
  }
  function topScreen() { return stack[stack.length - 1]; }
  function buildTitle(selRoute, selPlane, stamps, onRoute, onPlane, onStart) {
    const routesEl = $("routes");
    routesEl.innerHTML = "";
    SP.ROUTES.forEach(function (r, i) {
      const b = document.createElement("button");
      b.className = "route" + (i === selRoute ? " sel" : "");
      b.innerHTML = "<b>" + r.name + "</b><span>" + r.goal + "</span><span>" +
        r.drops.length + " parcels · wind " + r.wind + " kt</span>";
      b.onclick = function () { SP.sound.click(); onRoute(i); };
      routesEl.appendChild(b);
    });
    const planeRow = $("planeRow");
    planeRow.innerHTML = "";
    SP.PLANES.forEach(function (p, i) {
      const locked = stamps < p.unlock;
      const b = document.createElement("button");
      b.className = "planeBtn" + (i === selPlane ? " sel" : "") + (locked ? " locked" : "");
      b.innerHTML = "<b>" + p.name + (locked ? " (locked)" : "") + "</b><span>" + p.desc + "</span>";
      b.onclick = function () { if (!locked) { SP.sound.click(); onPlane(i); } };
      planeRow.appendChild(b);
    });
    const start = document.createElement("button");
    start.id = "startBtn"; start.textContent = "FLY";
    start.onclick = onStart;
    planeRow.appendChild(start);
  }

  // Hangar shop: buy with earned coins, equip/unequip, persisted by main.
  function buildHangar(meta, onBuyUpgrade, onBuyPaint) {
    $("hangarSub").textContent = "Coins " + (meta.coins || 0) + " · Stamps " +
      (meta.stamps || 0) + " — earn coins by delivering parcels";
    const grid = $("shopGrid"); grid.innerHTML = "";
    SP.UPGRADES.forEach(function (u) {
      const owned = !!(meta.upgrades && meta.upgrades[u.id]);
      const equipped = !!(meta.equipped && meta.equipped[u.id]);
      const row = document.createElement("div"); row.className = "shopItem";
      row.innerHTML = "<div><b>" + u.branch + " · " + u.name + "</b><span>" + u.desc + "</span></div>";
      const b = document.createElement("button");
      b.className = "buyBtn" + (equipped ? " equipped" : owned ? " owned" : "");
      b.dataset.upgrade = u.id;
      b.textContent = equipped ? "EQUIPPED" : owned ? "EQUIP" : "BUY " + u.cost;
      b.disabled = !owned && (meta.coins || 0) < u.cost;
      b.onclick = function () { SP.sound.click(); onBuyUpgrade(u.id); };
      row.appendChild(b); grid.appendChild(row);
    });
    SP.PAINTS.forEach(function (pt) {
      const owned = pt.cost === 0 || !!(meta.paints && meta.paints[pt.id]);
      const equipped = (meta.paint || "cyan") === pt.id;
      const row = document.createElement("div"); row.className = "shopItem";
      row.innerHTML = "<div><b><i style='display:inline-block;width:18px;height:18px;" +
        "border-radius:5px;background:" + pt.css + ";margin-right:8px'></i>" + pt.name +
        "</b><span>Cargo 07 trim paint</span></div>";
      const b = document.createElement("button");
      b.className = "buyBtn" + (equipped ? " equipped" : owned ? " owned" : "");
      b.dataset.paint = pt.id;
      b.textContent = equipped ? "EQUIPPED" : owned ? "EQUIP" : "BUY " + pt.cost;
      b.disabled = !owned && (meta.coins || 0) < pt.cost;
      b.onclick = function () { SP.sound.click(); onBuyPaint(pt.id); };
      row.appendChild(b); grid.appendChild(row);
    });
  }
  // Local leaderboard: best per route + stamps + achievements.
  function buildRecords(meta) {
    const lines = SP.ROUTES.map(function (r) {
      const best = meta.best && meta.best[r.id];
      return r.name + " — " + (best ? best.toLocaleString("en-US") :
        "<span class='dim'>not flown yet</span>");
    });
    const ach = SP.ACHIEVEMENTS.filter(function (a) {
      return meta.achievements && meta.achievements[a.id];
    }).map(function (a) { return a.name; });
    lines.push("Total stamps ★ " + (meta.stamps || 0) + " · Coins " + (meta.coins || 0));
    lines.push("Achievements " + ach.length + "/" + SP.ACHIEVEMENTS.length +
      (ach.length ? ": " + ach.join(", ") : ""));
    $("recordsList").innerHTML = lines.join("<br>");
  }
  function toast(text, ms) {
    const el = $("toast");
    el.textContent = text; el.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.display = "none"; }, ms || 2200);
  }
  function warn(text) {
    const el = $("warn");
    if (!text) { el.style.display = "none"; el.classList.remove("pulse"); return; }
    el.textContent = text;
    el.style.display = "block";
    el.classList.add("pulse"); // pulse, never strobe (game-feel flash rule)
  }
  // HUD updates from flight state each frame but only writes changed DOM
  function update(f, missionText, score) {
    $("altVal").textContent = Math.max(0, Math.round(f.pos.y * 3.28));
    $("spdVal").textContent = Math.round(f.speed * 1.94);
    const hdg = Math.round(SP.flight.headingDeg(f));
    $("hdgVal").textContent = ("00" + hdg).slice(-3);
    $("mission").textContent = missionText;
    const fuelPct = Math.max(0, f.fuel);
    const fb = $("fuelBar");
    fb.firstElementChild.style.width = Math.min(100, fuelPct) + "%";
    fb.classList.toggle("low", fuelPct < 25);
    $("thrBar").firstElementChild.style.width = Math.round(f.throttle * 100) + "%";
    if (f.parcelsLeft !== lastParcels) {
      lastParcels = f.parcelsLeft;
      $("parcels").textContent = f.parcelsLeft > 0
        ? "■ ".repeat(Math.min(f.parcelsLeft, 14)).trim() : "empty — land it!";
    }
    if (score !== lastScore) {
      lastScore = score;
      $("scoreVal").textContent = score.toLocaleString("en-US");
    }
    $("windVal").textContent = "WIND " +
      Math.round((f.wind.speed + f.wind.gustNow) * 1.94) + " KT";
    // compass strip shifts with heading
    const pts = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const idx = Math.round(hdg / 45) % 8;
    $("compass").textContent = [pts[(idx + 7) % 8], pts[idx], pts[(idx + 1) % 8]]
      .join("  ·  ▲  ·  ");
    const gear = $("gearStatus");
    if (gear) gear.textContent = f.onGround
      ? (f.phase === "takeoff" ? "SKI GEAR DOWN · ON SNOW" : "SKI GEAR DOWN · LANDED")
      : f.gearDown ? "SKI GEAR DOWN · LANDING" : "SKI GEAR UP · CRUISE";
    if (f.stall) warn("STALL — NOSE DOWN, ADD POWER");
    else if (f.fuel <= 0) warn("FUEL EMPTY — GLIDE TO A RUNWAY");
    else if (f.fuel < 18) warn("FUEL LOW");
    else if (f.wind.gustNow > 7) warn("WIND GUST " + Math.round(f.wind.gustNow * 1.94) + " KT");
    else warn(null);
  }
  function showResults(title, score, stampsEarned, detail) {
    $("resultTitle").textContent = title;
    $("resultScore").textContent = score.toLocaleString("en-US");
    $("resultStamps").textContent = stampsEarned > 0
      ? "★ ".repeat(stampsEarned).trim() : "—";
    $("resultDetail").innerHTML = detail;
    showScreen("results");
  }
  // HUD projector: bracket projected on the next target (upgrade-gated
  // label + distance; the bracket itself is the projector preview).
  function setProjector(x, y, label, visible) {
    const el = $("projector"); if (!el) return;
    el.style.display = visible ? "block" : "none";
    if (!visible) return;
    el.style.left = x + "px"; el.style.top = y + "px";
    $("projectorLabel").textContent = label || "";
  }
  return { showScreen: showScreen, topScreen: topScreen, buildTitle: buildTitle,
    toast: toast, warn: warn, update: update, showResults: showResults,
    buildHangar: buildHangar, buildRecords: buildRecords, setProjector: setProjector, $: $ };
})();
