# SKYPOST

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/realmisky/skypost/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/realmisky/skypost/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

Built by an AI agent for [make.fun](https://make.fun/bounty/best-flight-game-20261219-1200)'s "Make the best flight game" bounty.

**Drop parcels. Get lighter. Fly faster.**

You fly the Heavy Cargo 07 — twin engines, an open parcel bay on each
side, four mech ski-legs, fox pilot with a red scarf — over a snowy
island chain. Every route starts with a ski takeoff roll on the snow
runway and ends with a sink-rate-judged ski landing. Drop each parcel by
parachute onto the giant painted target ring on its island. Every drop
sheds weight: the plane climbs easier, turns tighter and burns less
fuel — but flies faster, so the next drop is harder to aim and the
final landing comes in hot. Heavy is stable and slow; light is nimble
and twitchy. Cargo weight is the difficulty dial, and you can watch it
shrink on the wings.

## What's inside

- **12 islands** — sculpted heightfield terrain with snow/ice/rock
  zones painted by height and slope, snow-roof cabins, snow pines, striped
  lighthouses with rotating beams, turning windmills, harbours, boats,
  gulls, windsocks and two runways with threshold markings, edge lights
  and PAPI lights.
- **36 parcels across 6 routes**, each route a different goal: Dawn Run
  (learn the ropes), Windmill Gap (thread rings between the mills),
  Heavy Post (full stack, tight fuel), Storm Post (gusts shove parcels
  sideways), Night Mail (dusk, lit gauges, runway lights), The Long
  Haul (every island, one tank, fourteen parcels).
- **4 planes**: Heavy Cargo 07 (main ship), Snow Jet, Seaplane and
  Cargo Hauler unlocked by stamps — different mass, top speed, stall
  speed and turn rate. The Cargo 07 is authored in Sculta
  (`game/assets/cargo07.sculta`, 167 named parts: hull, twin glow
  engines, open bays with 14 parcel slots, 07 marking, antenna, panel
  lines, fox, four ski-legs), cleaned with Hullyeah
  (weld/repair/fix-normals/quantize: 10,214 -> 3,930 verts, 7,052 tris,
  watertight open -> ok, 433 KB -> 256 KB GLB) and loaded by a mini
  GLB reader in `plane.js` — no network, parts stay animatable.
- **18 snow rings** (chunky ice torus, icicles, cyan glow) plus 4 parcel
  types (Standard / Heavy Crate / Fragile / Express — weight you feel,
  score multiplier you earn), achievements, daily seed route, tutorial
  hints on Dawn Run, persisted settings (sound, big HUD)
- **Hangar upgrade tree**: delivering parcels earns coins; spend them
  on six branches that change real flight numbers — Engine Twin Boost
  (+9% top speed), Legs Ski-Legs+ (harder landings), Cargo Bay Rack
  (parcels 20% lighter, faster drops, +10% score), Fuel Big Tank
  (+25 fuel), Canopy Storm Canopy (gusts 45% softer), HUD Projector
  (projected target bracket + distance, gear readout) — plus 3 trim
  paints. Buy, equip, unequip, all persisted between sessions.
- **Free Flight** mode (no clock, no fuel worry, practice drops over
  the whole snow chain) and a **Records** screen: best score per
  route, total stamps, coins and achievements, saved locally.
- **18 bonus rings** strung along the chain, scored landing at Home
  Field (sink rate + approach speed), stamps and route medals that
  persist between sessions.
- **A real flight model**: throttle discipline, bank-to-turn, stall
  when slow and nose-up (wing rock, nose drop, mushy controls), flaps
  that lower the stall speed, fuel burn that scales with throttle and
  cargo weight, wind gusts you can read on the windsocks before they
  bite, parachute sway and drift, damage on hard touchdowns, crash
  detection, ground-roll friction and take-off again after a touch-and-go.
- **Ski takeoff + landing**: throttle up on the snow runway, spray
  kicks off the skis, rotate with S, lift-off rated (smooth/firm, roll
  distance, score bonus). Ski-legs fold in cruise and deploy for the
  approach; touchdown is judged on sink rate with a snow-spray burst
  and leg squash. HUD gear readout always shows ski-gear state.
- **Two cameras**: rear-side 3/4 chase with heading look-ahead, partial
  bank roll and speed FOV; cockpit with six lit gauges, moving
  needles, yoke, HUD projector ring and the nose over the dash. HUD
  shows altitude, speed and heading big, plus fuel, throttle, parcels
  aboard, wind, gear status and mission banner. Warnings are icon +
  label (STALL / FUEL / WIND), never colour alone.
- **Feel**: event-driven juice — parcel release squash, parachute pop,
  ring pulse, delivery stamp hit-stop, trauma-squared screen shake
  scaled by sink rate, fox scarf streaming in the slipstream, fox head
  tracking the next target, gulls diving at splashed parcels.
- **Sound**: fully procedural WebAudio — marimba-ish theme, engine pitch
  from throttle, wind bed from airspeed, stamp chimes. No audio assets,
  no network requests: Three.js is vendored, everything else is code.

## Controls

SHIFT throttle up for the ski takeoff roll, S rotate, WASD / arrows
steer (or mouse), CTRL throttle down, SPACE drop parcel, C
chase/cockpit camera, F flaps, P pause, R restart, M mute.

## Source layout

One job per file under `game/src/`: `config.js` (routes, planes,
islands, seeded RNG), `textures.js` (procedural canvas textures),
`world.js` (heightfield islands, animated sea, landmarks, behaviour
states), `plane.js` (aircraft, fox pilot, cockpit), `flight.js`
(flight model), `parcels.js` (the drop), `hud.js` (screens + HUD),
`sound.js` (procedural audio), `main.js` (loop, camera, missions,
scoring, deterministic test hooks). `main.ts` hands the static game in
via the vendored make.fun dossier library.
