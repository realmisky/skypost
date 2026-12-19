// SKYPOST config — routes, planes, islands, palette. One job: data.
// Deterministic seeded RNG (threejs-game-skills: seeded wind/gust/daily route).
window.SP = window.SP || {};
SP.PALETTE = {
  sky: 0x79cfee, horizon: 0xcdf2ff, sea: 0x1595b8, seaDeep: 0x0b6e94,
  sand: 0xf6e3ae, grass: 0x58b368, grassDark: 0x3d9450, rock: 0x8a7f72,
  red: 0xc1272d, cream: 0xfff3d6, teal: 0x0b7ea4, wood: 0x9a6a42,
  roof: 0xb5502f, white: 0xffffff, gold: 0xffd166, fox: 0xe87c2e
};
SP.rng = function (seed) { // mulberry32
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
SP.daySeed = function () {
  const d = new Date();
  return d.getFullYear() * 372 + (d.getMonth() + 1) * 31 + d.getDate();
};
// 12 islands in a chain the chase camera can always frame (camera-systems:
// never show outside the island chain). x/z in metres, r = island radius.
SP.ISLANDS = [
  { name: "Post Office Isle", x: 0,     z: 0,     r: 150, h: 16, kind: "runway" },
  { name: "Palm Cay",         x: 420,   z: -260,  r: 105, h: 13, kind: "houses" },
  { name: "Lighthouse Rock",  x: 820,   z: -120,  r: 95,  h: 22, kind: "lighthouse" },
  { name: "Windmill Isle",    x: 1180,  z: -520,  r: 125, h: 18, kind: "windmills" },
  { name: "Twin Peaks",       x: 1560,  z: -300,  r: 130, h: 30, kind: "peak" },
  { name: "Harbour Town",     x: 1900,  z: -760,  r: 140, h: 15, kind: "harbour" },
  { name: "Gull Rock",        x: 2280,  z: -560,  r: 90,  h: 20, kind: "houses" },
  { name: "Old Mill Flats",   x: 2620,  z: -1020, r: 125, h: 14, kind: "windmills" },
  { name: "Beacon Isle",      x: 3000,  z: -820,  r: 100, h: 24, kind: "lighthouse" },
  { name: "Parcel Point",     x: 3360,  z: -1280, r: 120, h: 16, kind: "houses" },
  { name: "Storm Cape",       x: 3740,  z: -1080, r: 115, h: 26, kind: "peak" },
  { name: "Home Field",       x: 4140,  z: -1520, r: 160, h: 15, kind: "runway" }
];
// 6 routes, different goals (brief criterion 2). parcels sum to 36.
SP.ROUTES = [
  { id: "dawn",   name: "Dawn Run",     goal: "3 easy drops, calm air. Learn the ropes.",
    drops: [1, 2, 3], wind: 2, gust: 0, fuel: 100, rings: 3, time: "dawn" },
  { id: "gap",    name: "Windmill Gap", goal: "Thread the rings between the turning mills.",
    drops: [3, 4, 5, 6], wind: 6, gust: 3, fuel: 100, rings: 6, time: "day" },
  { id: "heavy",  name: "Heavy Post",   goal: "Full stack, tight fuel. Drop order is everything.",
    drops: [2, 4, 6, 8, 9, 10], wind: 4, gust: 2, fuel: 62, rings: 2, time: "day" },
  { id: "storm",  name: "Storm Post",   goal: "Gusts shove your parcels sideways. Aim off.",
    drops: [5, 7, 9, 10], wind: 14, gust: 11, fuel: 95, rings: 3, time: "storm" },
  { id: "night",  name: "Night Mail",   goal: "Dusk run: lit gauges, runway lights, five drops.",
    drops: [1, 3, 5, 7, 9], wind: 5, gust: 2, fuel: 100, rings: 2, time: "dusk" },
  { id: "haul",   name: "The Long Haul", goal: "Every island, one tank, fourteen parcels.",
    drops: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 9, 7, 5], wind: 8, gust: 5, fuel: 100, rings: 2, time: "day" }
];
// 3 planes: weight is the difficulty dial, so planes differ in mass/speed.
SP.PLANES = [
  { id: "biplane", name: "Fat Biplane", desc: "Stable, forgiving, slow. The postman's friend.",
    mass: 1.0, topSpeed: 62, stall: 24, turn: 1.0, unlock: 0 },
  { id: "mono", name: "Sleek Monoplane", desc: "Fast and twitchy. Earn 6 stamps to unlock.",
    mass: 0.78, topSpeed: 82, stall: 30, turn: 1.25, unlock: 6 },
  { id: "twin", name: "Twin-Tail Hauler", desc: "Carries the sky. Earn 12 stamps to unlock.",
    mass: 1.35, topSpeed: 56, stall: 21, turn: 0.8, unlock: 12 }
];
SP.TUNING = {
  gravity: 9.8, parcelMass: 0.09, // each parcel = 9% of base mass
  dropCooldown: 0.7, ringRadius: 26, targetRadius: 34,
  scoreBullseye: 1500, scoreRing: 400, scoreLandingMax: 2000
};
