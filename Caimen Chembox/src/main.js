/**
 * Caimen Chembox — main.js  (Phase 7 — complete)
 *
 * All UI modules now live in /ui. main.js owns only:
 *   1. Instantiation order (load-bearing — see comments below)
 *   2. Cross-module wiring (Inspector ↔ Tools, Inspector ↔ ReactionLog)
 *   3. The zoom toggle (pure CSS feature, not a UI module)
 *   4. The Phase 4 verification seed (scenario system replaces in Phase 8)
 *
 * UI responsibility split:
 *   Palette.js      — left panel, material buttons, search filter
 *   Tools.js        — canvas mouse events, tool/brush controls, HUD coords/temp
 *   Inspector.js    — right panel cell data, reaction-possible list, edu panel
 *   ReactionLog.js  — reaction event log, deduplication, CLR button
 *   HUD.js          — pause/step/clear/speed controls, tick counter
 */

import { Grid }               from './core/Grid.js';
import { Engine }             from './core/Engine.js';
import { SimulationLoop }     from './core/SimulationLoop.js';
import { AirGrid }            from './core/AirGrid.js';
import { NuclearGrid }        from './core/NuclearGrid.js';
import { MaterialRegistry }   from './materials/MaterialRegistry.js';
import { GRID_WIDTH, GRID_HEIGHT, PRESSURE, NUCLEAR } from './utils/constants.js';
import { ReactionEngine }     from './reactions/ReactionEngine.js';
import { EffectsRegistry }    from './reactions/EffectsRegistry.js';
import { REACTIONS }          from './data/reactions.js';
import { GravitySystem }      from './systems/GravitySystem.js';
import { DensitySystem }      from './systems/DensitySystem.js';
import { TemperatureSystem }  from './systems/TemperatureSystem.js';
import { DissolveSystem }     from './systems/DissolveSystem.js';
import { MolarSystem }        from './systems/MolarSystem.js';
import { GasDiffusionSystem } from './systems/GasDiffusionSystem.js';
import { CombustionSystem }   from './systems/CombustionSystem.js';
import { PressureSystem }     from './systems/PressureSystem.js';
import { NuclearSystem }      from './systems/NuclearSystem.js';
import { Renderer }           from './render/Renderer.js';
import { EffectsLayer }       from './render/EffectsLayer.js';

// Phase 7 — All UI modules
import { Palette }     from './ui/Palette.js';
import { Tools }       from './ui/Tools.js';
import { Inspector }   from './ui/Inspector.js';
import { ReactionLog } from './ui/ReactionLog.js';
import { HUD }         from './ui/HUD.js';

document.addEventListener('DOMContentLoaded', () => {
  console.log('[Chembox] Phase 7 boot — all UI modules live');

  // 1. Material Registry — must come first, everything downstream reads it
  const registry = new MaterialRegistry();
  console.log(`[Chembox] MaterialRegistry: ${registry.count} materials loaded`);

  // 2. Reaction engine — loaded before Engine so reactions are ready on tick 1
  const reactionEngine = new ReactionEngine(registry);
  reactionEngine.load(REACTIONS);

  const fx = new EffectsRegistry();
  fx.registerDefaults(); // stubs overwritten by EffectsLayer below

  reactionEngine.addEventListener('reaction', ({ detail }) => {
    fx.triggerAll(detail.reaction.effects, detail.x, detail.y);
  });

  // 3. Core engine
  const grid   = new Grid(GRID_WIDTH, GRID_HEIGHT);
  const engine = new Engine(grid, registry, reactionEngine);

  // 4. Physics systems — registration order is load-bearing
  //    Gravity before Density; GasDiffusion last so buoyancy doesn't fight gravity
  engine.registerSystem(new GravitySystem());
  engine.registerSystem(new DensitySystem());
  const temperatureSystem = new TemperatureSystem();
  engine.registerSystem(temperatureSystem);
  engine.registerSystem(new DissolveSystem());     // Phase 7.6 — after Temperature, before GasDiffusion

  // Phase 7.9.3: MolarSystem — registered immediately after DissolveSystem so
  // concentration transfers made in DissolveSystem are visible to MolarSystem
  // in the same tick.
  const molarSystem = new MolarSystem();
  engine.registerSystem(molarSystem);
  const gasDiffusionSystem = new GasDiffusionSystem();
  engine.registerSystem(gasDiffusionSystem);
  // Phase 7.5: CombustionSystem after GasDiffusion so gas has moved before fire spreads
  const combustionSystem = new CombustionSystem();
  engine.registerSystem(combustionSystem);

  // Phase 7.7: AirGrid + PressureSystem — registered LAST so diffusion and
  // combustion injection are both complete before the pressure field updates.
  const airGrid        = new AirGrid(GRID_WIDTH, GRID_HEIGHT, PRESSURE.GRID_SCALE);
  const pressureSystem = new PressureSystem(airGrid);

  combustionSystem.setPressureField(airGrid);          // activates existing injection stub
  gasDiffusionSystem.setAirGrid(airGrid);              // secondary wind-nudge on gas particles
  temperatureSystem.setAirGrid(airGrid);               // pressure-accelerated heat diffusion

  engine.registerSystem(pressureSystem);               // last in chain before nuclear

  // Phase 9.7.5: NuclearGrid + NuclearSystem — registered after PressureSystem
  // so that all pressure field updates are complete before nuclear events fire.
  // NuclearGrid runs at the same downscale as AirGrid (PRESSURE.GRID_SCALE = 4).
  const nuclearGrid   = new NuclearGrid(GRID_WIDTH, GRID_HEIGHT, PRESSURE.GRID_SCALE);
  const nuclearSystem = new NuclearSystem(nuclearGrid);

  nuclearSystem.setAirGrid(airGrid);   // pre-wired for Phase 9.7.7 fission blasts

  engine.registerSystem(nuclearSystem);                // ALWAYS last — after PressureSystem
  engine.setNuclearGrid(nuclearGrid);                  // exposes getNuclearAt() to Tools / HUD

  console.log('[Chembox] Phase 9.7.7c — Depleted Plutonium, fission cooldown, water shielding, RAD glow overlay.');

  console.log('[Chembox] Physics systems: Gravity, Density, Temperature, Dissolve, Molar, GasDiffusion, Combustion, Pressure, Nuclear');

  // 5. Renderer + EffectsLayer
  //    EffectsLayer overwrites the EffectsRegistry stub handlers
  const simCanvas = document.getElementById('sim-canvas');
  const fxCanvas  = document.getElementById('fx-canvas');

  const renderer = new Renderer(simCanvas, grid, registry);
  const fxLayer  = new EffectsLayer(fxCanvas, reactionEngine, fx);

  // Phase 9.7.7d: wire fission event callback so NuclearSystem notifies
  // EffectsLayer each time a cell fissions.  Called at grid coords; EffectsLayer
  // converts internally to canvas pixel coords via toCx/toCy.
  nuclearSystem.setFissionCallback((x, y) => fxLayer.spawnFissionDetonation(x, y));

  // Phase 7.8: give renderer access to AirGrid for pressure-map mode
  renderer.setAirGrid(airGrid);

  // Phase 7.9.3: give renderer access to MolarSystem for concentration tinting
  renderer.setMolarSystem(molarSystem);

  // Phase 9.7.6: give renderer access to NuclearGrid for radiation overlay tint
  renderer.setNuclearGrid(nuclearGrid);

  // Phase 9.7.7c: give renderer the glow-canvas for soft radiation bloom in NORM view
  renderer.setGlowCanvas(document.getElementById('glow-canvas'));

  // Phase 7.8: give engine access to AirGrid for blast tool
  engine.setAirGrid(airGrid);

  // Phase 7.8: pressure-blast reaction effect — injected radially around the
  // reaction site in air-grid space. Slots into existing Phase 5 event chain.
  fx.register('pressure-blast', (x, y) => {
    const radius = PRESSURE.REACTION_BLAST_RADIUS;
    const peak   = PRESSURE.REACTION_BLAST_AMOUNT;
    const ax = airGrid.toAirX(x);
    const ay = airGrid.toAirY(y);
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > radius) continue;
        airGrid.inject(ax + dx, ay + dy, peak * (1 - dist / radius));
      }
    }
  });

  // 6. Simulation loop
  const loop = new SimulationLoop(engine, renderer);

  // ── Phase 7 UI modules ───────────────────────────────────────────────────

  // Palette — builds material buttons from registry, wires search filter
  new Palette(
    document.getElementById('palette-categories'),
    registry,
    engine
  );

  // Inspector — right panel; receives REACTIONS to compute "possible reactions"
  // without importing from /reactions directly
  const inspector = new Inspector(
    document.getElementById('inspector-panel'),
    engine,
    REACTIONS
  );

  // Tools — canvas pointer events, tool/brush controls, HUD coords/temp
  const tools = new Tools(simCanvas, engine);

  // Cross-wire: Tools probe → Inspector panel
  // Tools._probe() logs to console; we extend it here to also drive the panel.
  // Both modules stay unaware of each other — the join lives only in main.js.
  const originalProbe = tools._probe.bind(tools);
  tools._probe = (gx, gy) => {
    originalProbe(gx, gy);
    inspector.probe(gx, gy);
  };

  // ReactionLog — reaction event list with dedup, CLR button
  const log = new ReactionLog(
    document.getElementById('reaction-log-entries'),
    reactionEngine
  );

  // Cross-wire: log entry click → Inspector education panel
  log.onEntryClick(reaction => inspector.showReaction(reaction));

  // Cross-wire: Inspector reaction item click → reserved for Phase 8
  inspector.onReactionClick((_reaction) => {
    // Phase 8: challenge evaluation, log highlighting, etc.
  });

  // 7.4.5 — Live probe temperature readout: update Inspector each tick
  engine.onTick(() => inspector.tick(engine));

  // HUD — pause/step/clear/speed controls, tick counter
  // Constructed after loop so the pause button can't fire before loop.start()
  new HUD(loop, engine);

  // ── Phase 7.8: View-mode buttons ─────────────────────────────────────────
  // NORM / HEAT / PRES toggle. Each click activates its mode in the renderer.
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderer.setViewMode(btn.dataset.view);
    });
  });

  // ── Zoom toggle ──────────────────────────────────────────────────────────
  // Pure CSS — not a UI module. Classes toggled on the container drive the
  // canvas CSS dimensions. Tools._canvasToGrid() uses getBoundingClientRect()
  // so coordinate mapping stays correct at any zoom with no extra code.
  const btnZoom         = document.getElementById('btn-zoom');
  const zoomLabel       = document.getElementById('zoom-label');
  const canvasContainer = document.getElementById('canvas-container');
  const canvasFrame     = document.getElementById('canvas-frame');
  let   zoomed          = false;

  btnZoom.addEventListener('click', () => {
    zoomed = !zoomed;
    canvasContainer.classList.toggle('zoomed', zoomed);
    canvasFrame.classList.toggle('zoomed',     zoomed);
    btnZoom.classList.toggle('active',         zoomed);
    btnZoom.setAttribute('aria-pressed', zoomed);
    btnZoom.title         = zoomed ? '1× (click to zoom out)' : '1.75× Zoom';
    zoomLabel.textContent = zoomed ? '1.75×' : '1×';

    if (!zoomed) {
      // Return to unzoomed — scroll reset not needed (overflow:hidden at 1×)
    } else {
      // Auto-centre the zoomed canvas in the scrollable frame.
      // A rAF deferral lets the CSS resize complete before we measure.
      requestAnimationFrame(() => {
        canvasFrame.scrollLeft = (canvasFrame.scrollWidth  - canvasFrame.clientWidth)  / 2;
        canvasFrame.scrollTop  = (canvasFrame.scrollHeight - canvasFrame.clientHeight) / 2;
      });
    }
  });

  // ── Phase 4 verification seed ────────────────────────────────────────────
  // Pre-loads all 6 reaction scenarios. Phase 8 replaces this with the
  // scenario/challenge system.
  const waterDef = registry.getByKey('WATER');
  const naclDef  = registry.getByKey('NACL');
  const hclDef   = registry.getByKey('HCL');
  const naohDef  = registry.getByKey('NAOH');
  const caco3Def = registry.getByKey('CACO3');
  const h2o2Def  = registry.getByKey('H2O2');
  const mno2Def  = registry.getByKey('MNO2');
  const agno3Def = registry.getByKey('AGNO3');
  const znDef    = registry.getByKey('ZN');
  const cuso4Def = registry.getByKey('CUSO4');

  const midY = Math.floor(GRID_HEIGHT / 2);

  for (let x = 20; x < 280; x++) {
    for (let dy = 0; dy <= 2; dy++) {
      grid.set(x, midY + dy, waterDef.id, waterDef.defaultState, waterDef.spawnTemp, 1.0);
    }
  }

  // 1. Neutralisation
  for (let x = 25; x < 55; x++) {
    grid.set(x, midY - 3, hclDef.id,  hclDef.defaultState,  hclDef.spawnTemp,  1.0);
    grid.set(x, midY - 4, hclDef.id,  hclDef.defaultState,  hclDef.spawnTemp,  1.0);
  }
  for (let x = 55; x < 85; x++) {
    grid.set(x, midY - 3, naohDef.id, naohDef.defaultState, naohDef.spawnTemp, 1.0);
    grid.set(x, midY - 4, naohDef.id, naohDef.defaultState, naohDef.spawnTemp, 1.0);
  }

  // 2. Acid–Carbonate
  for (let x = 100; x < 125; x++) {
    grid.set(x, midY - 3, hclDef.id, hclDef.defaultState, hclDef.spawnTemp, 1.0);
  }
  for (let y = midY - 10; y < midY - 3; y++) {
    for (let dx = 0; dx < 5; dx++) {
      grid.set(108 + dx, y, caco3Def.id, caco3Def.defaultState, caco3Def.spawnTemp, 1.0);
    }
  }

  // 3. Metal–Acid
  for (let x = 138; x < 163; x++) {
    grid.set(x, midY - 3, hclDef.id, hclDef.defaultState, hclDef.spawnTemp, 1.0);
  }
  for (let y = midY - 9; y < midY - 2; y++) {
    for (let dx = 0; dx < 4; dx++) {
      grid.set(146 + dx, y, znDef.id, znDef.defaultState, znDef.spawnTemp, 1.0);
    }
  }

  // 4. Catalytic Decomp
  for (let x = 175; x < 200; x++) {
    grid.set(x, midY - 3, h2o2Def.id, h2o2Def.defaultState, h2o2Def.spawnTemp, 1.0);
    grid.set(x, midY - 4, h2o2Def.id, h2o2Def.defaultState, h2o2Def.spawnTemp, 1.0);
  }
  for (let y = midY - 8; y < midY - 3; y++) {
    for (let dx = 0; dx < 3; dx++) {
      grid.set(185 + dx, y, mno2Def.id, mno2Def.defaultState, mno2Def.spawnTemp, 1.0);
    }
  }

  // 5. Precipitation
  for (let x = 210; x < 225; x++) {
    grid.set(x, midY - 3, naclDef.id, naclDef.defaultState, naclDef.spawnTemp, 1.0);
  }
  for (let y = midY - 12; y < midY - 4; y++) {
    for (let dx = 0; dx < 3; dx++) {
      grid.set(215 + dx, y, agno3Def.id, agno3Def.defaultState, agno3Def.spawnTemp, 1.0);
    }
  }

  // 6. Displacement Redox
  for (let x = 237; x < 265; x++) {
    grid.set(x, midY - 3, cuso4Def.id, cuso4Def.defaultState, cuso4Def.spawnTemp, 1.0);
    grid.set(x, midY - 4, cuso4Def.id, cuso4Def.defaultState, cuso4Def.spawnTemp, 1.0);
  }
  for (let y = midY - 9; y < midY - 3; y++) {
    for (let dx = 0; dx < 4; dx++) {
      grid.set(247 + dx, y, znDef.id, znDef.defaultState, znDef.spawnTemp, 1.0);
    }
  }

  // Start
  loop.start();

  console.log('[Chembox] Phase 7.8 complete — Heat map, Pressure map, Blast tool, reaction pressure waves.');
  console.log(`[Chembox] Grid: ${GRID_WIDTH}×${GRID_HEIGHT} = ${grid.size.toLocaleString()} cells`);
  console.log('[Chembox] Reactions:', REACTIONS.map(r => r.id).join(', '));
  console.log('[Chembox] Effects registered:', fx.registeredEffects.join(', '));
  console.log('[Chembox] UI: Palette, Tools, Inspector, ReactionLog, HUD — all live.');
  console.log('[Chembox] Right-click any cell to probe it. Click log entries for chemistry detail.');
});
