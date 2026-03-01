/**
 * Caimen Chembox — Engine.js
 *
 * The Engine owns the Grid and orchestrates all registered systems.
 * It is the single public interface through which the UI, tools, and
 * simulation loop interact with simulation state.
 *
 * Architecture rule: Engine.js is the only file the UI layer imports
 * from /core. No UI module ever imports Grid, systems, or reactions
 * directly — they go through Engine's public API.
 */

import { Grid }       from './Grid.js';
import { MAT_EMPTY, STATE, TEMP, FLAG, PRESSURE } from '../utils/constants.js';

export class Engine {
  /**
   * @param {Grid}            grid
   * @param {object}          registry    MaterialRegistry instance
   * @param {object}          reactionEngine  ReactionEngine instance (or null in Phase 1)
   */
  constructor(grid, registry, reactionEngine = null) {
    this.grid            = grid;
    this.registry        = registry;
    this.reactionEngine  = reactionEngine;

    /** @type {Array<{update: function}>} ordered list of physics systems */
    this._systems = [];

    /** Currently selected material ID for placement tools */
    this._activeMaterialId = MAT_EMPTY;

    /** Currently selected tool name */
    this._activeTool = 'brush';

    /** Brush size in grid cells (radius) */
    this._brushSize = 3;

    /** Tick counter */
    this.tick = 0;

    /** Per-tick callbacks registered by external modules (e.g. challenge mode) */
    this._tickCallbacks = [];

    /** Phase 7.8: AirGrid reference for blast tool */
    this._airGrid = null;

    /** Phase 7.9: Blast tool power — adjustable via UI slider */
    this._blastPower = null; // null = use PRESSURE.BLAST_TOOL_AMOUNT constant

    /** Phase 9.7.5: NuclearGrid reference for radiation/neutron HUD readout */
    this._nuclearGrid = null;
  }

  // ── System registration ─────────────────────────────────────────────────────

  /**
   * Register a physics system. Systems run in registration order every tick.
   * Each system must implement update(grid, registry).
   * @param {object} system
   */
  registerSystem(system) {
    this._systems.push(system);
  }

  /**
   * Provide AirGrid reference so the blast tool can inject pressure.
   * @param {import('./AirGrid.js').AirGrid} airGrid
   */
  setAirGrid(airGrid) {
    this._airGrid = airGrid;
  }

  /**
   * Provide NuclearGrid reference so the HUD can read radiation/neutron flux.
   * Called from main.js after constructing both NuclearGrid and NuclearSystem.
   * @param {import('./NuclearGrid.js').NuclearGrid} nuclearGrid
   */
  setNuclearGrid(nuclearGrid) {
    this._nuclearGrid = nuclearGrid;
  }

  /**
   * Set the blast tool power multiplier.
   * @param {number} power  Raw pressure amount (replaces PRESSURE.BLAST_TOOL_AMOUNT)
   */
  setBlastPower(power) {
    this._blastPower = power;
  }

  /**
   * Reset the outward ring radius counter so the next click starts a fresh
   * shockwave from r=1 rather than mid-burst. Call on mouseup/mouseleave.
   */
  resetBlastRing() {
    this._blastRingRadius = 0;
  }

  // ── Tick ────────────────────────────────────────────────────────────────────

  /**
   * Advance simulation by one tick.
   * Called by SimulationLoop at a fixed interval.
   */
  step() {
    this.tick++;

    // 1. Clear per-tick flags — must be first
    this.grid.clearFlags();

    // 2. Run all registered physics systems in order
    for (const system of this._systems) {
      system.update(this.grid, this.registry);
    }

    // 3. Run reaction engine (Phase 4+)
    if (this.reactionEngine) {
      this.reactionEngine.update(this.grid);
    }

    // 4. Fire per-tick callbacks (challenge mode, HUD, etc.)
    for (const cb of this._tickCallbacks) {
      cb(this);
    }
  }

  // ── Tool API (called by Tools.js and UI controls) ──────────────────────────

  /**
   * Set the active material by its numeric ID.
   * @param {number} id
   */
  setActiveMaterial(id) {
    this._activeMaterialId = id;
  }

  /**
   * Set the active tool by name.
   * @param {'brush'|'erase'|'heat'|'probe'} toolName
   */
  setActiveTool(toolName) {
    this._activeTool = toolName;
  }

  /**
   * Set brush size (radius in cells).
   * @param {number} size  1–10
   */
  setBrushSize(size) {
    this._brushSize = Math.max(1, Math.min(10, size));
  }

  /**
   * Apply the active tool at grid coordinates (gx, gy).
   * Called by Tools.js on mousedown/mousemove.
   * @param {number} gx
   * @param {number} gy
   */
  applyTool(gx, gy) {
    // Blast tool operates on the air grid — no particle-loop needed
    if (this._activeTool === 'blast') {
      this._applyBlast(gx, gy);
      return;
    }

    const r = this._brushSize;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        // Circular brush
        if (dx * dx + dy * dy > r * r) continue;
        const x = gx + dx;
        const y = gy + dy;
        if (!this.grid.inBounds(x, y)) continue;

        switch (this._activeTool) {
          case 'brush':  this._placeMaterial(x, y); break;
          case 'erase':  this.grid.clear(x, y);     break;
          case 'heat':   this._applyHeat(x, y);     break;
          case 'fire':   this._spawnFire(x, y);     break;
          case 'plasma': this._spawnPlasma(x, y);   break;
          // 'probe' is read-only — handled by Inspector.js via getCellInfo
        }
      }
    }
  }

  /**
   * Inject a continuous outward pressure ring into the AirGrid.
   *
   * Called every tick while the blast tool is held (applyTool → _applyBlast).
   * Rather than stamping a static pressure dome (which only fires once and
   * then propagates naturally), we advance a thin annular ring outward each
   * tick, injecting fresh positive pressure into the expanding band. This
   * produces a sustained, high-energy shockwave that grows as long as the
   * button is held.
   *
   * The ring radius is tracked in this._blastRingRadius per origin cell and
   * incremented each call. When the ring reaches BLAST_TOOL_RADIUS it wraps
   * back to 1 so holding the button produces repeated wave bursts.
   *
   * Pressure is injected with a Gaussian falloff across the ring band
   * (half-width = BLAST_TOOL_RING_WIDTH) so there are no hard edges.
   *
   * @param {number} gx  particle-grid X
   * @param {number} gy  particle-grid Y
   */
  _applyBlast(gx, gy) {
    if (!this._airGrid) return;
    const ag        = this._airGrid;
    const maxRadius = PRESSURE.BLAST_TOOL_RADIUS;
    const peak      = this._blastPower ?? PRESSURE.BLAST_TOOL_AMOUNT;
    const ringW     = PRESSURE.BLAST_TOOL_RING_WIDTH;
    const ax        = ag.toAirX(gx);
    const ay        = ag.toAirY(gy);

    // Advance the ring radius — one step per applyTool call (one per tick
    // while button held). Wrap at maxRadius so holding produces repeated bursts.
    if (!this._blastRingRadius) this._blastRingRadius = 1;
    const r = this._blastRingRadius;
    this._blastRingRadius = (r >= maxRadius) ? 1 : r + 1;

    // Inject into all air cells within ±ceil(ringW*2) of the ring radius.
    const scanDist = maxRadius; // scan the full radius to cover large rings
    for (let dy = -scanDist; dy <= scanDist; dy++) {
      for (let dx = -scanDist; dx <= scanDist; dx++) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        // Gaussian weight based on distance from the ring shell
        const delta = dist - r;
        const weight = Math.exp(-(delta * delta) / (ringW * ringW));
        if (weight < 0.02) continue; // skip negligible cells
        ag.inject(ax + dx, ay + dy, peak * weight);
      }
    }
  }

  /**
   * Place the active material into a single cell.
   * Respects the material's default state from the registry.
   * @param {number} x
   * @param {number} y
   */
  _placeMaterial(x, y) {
    if (this._activeMaterialId === MAT_EMPTY) return;

    // If registry is not yet wired (Phase 1 stub), place as generic solid
    let defaultState = STATE.SOLID;
    let temp         = TEMP.AMBIENT;

    if (this.registry) {
      const def = this.registry.get(this._activeMaterialId);
      if (def) {
        defaultState = def.defaultState ?? STATE.SOLID;
        temp         = def.spawnTemp    ?? TEMP.AMBIENT;

        // Wall-class materials always spawn as SOLID regardless of defaultState.
        // Their defaultState (often LIQUID) describes the molten phase, not the
        // room-temperature spawn state. TemperatureSystem would correct this on
        // the next tick, but spawning as LIQUID for one frame causes a visible
        // flow-then-freeze flicker. (Phase 9.7.4)
        if (def.isWallMaterial) defaultState = STATE.SOLID;
      }
    }

    this.grid.set(x, y, this._activeMaterialId, defaultState, temp, 1.0);
  }

  /**
   * Apply heat tool to a single cell.
   * @param {number} x
   * @param {number} y
   */
  _applyHeat(x, y) {
    const i = this.grid.index(x, y);
    const HEAT_DELTA = 30; // °C per tick while heat tool is held
    const MAX_HEAT   = TEMP.MAX;
    this.grid.temperature[i] = Math.min(
      this.grid.temperature[i] + HEAT_DELTA,
      MAX_HEAT
    );
    this.grid.flags[i] |= FLAG.HOT;
  }

  /**
   * Spawn a FIRE particle at (x, y). Sets the particle lifetime.
   * Called by applyTool when the 'fire' tool is active.
   * @param {number} x
   * @param {number} y
   */
  _spawnFire(x, y) {
    const def = this.registry.getByKey('FIRE');
    if (!def || !this.grid.inBounds(x, y)) return;
    const i = this.grid.index(x, y);
    this.grid.set(x, y, def.id, def.defaultState, def.spawnTemp, 1.0);
    this.grid.velocityX[i] = def.fireLifetime;
  }

  /**
   * Spawn a PLASMA particle at (x, y). Sets the particle lifetime.
   * Called by applyTool when the 'plasma' tool is active.
   * @param {number} x
   * @param {number} y
   */
  _spawnPlasma(x, y) {
    const def = this.registry.getByKey('PLASMA');
    if (!def || !this.grid.inBounds(x, y)) return;
    const i = this.grid.index(x, y);
    this.grid.set(x, y, def.id, def.defaultState, def.spawnTemp, 1.0);
    this.grid.velocityX[i] = def.fireLifetime;
  }

  // ── Inspector API ───────────────────────────────────────────────────────────

  /**
   * Returns a snapshot of cell data at (gx, gy) for the Inspector panel.
   * Phase 9.7.4 adds wavePressure and waveEnergy from the local air cell.
   * @param {number} gx
   * @param {number} gy
   * @returns {{
   *   x: number, y: number,
   *   materialId: number,
   *   state: number,
   *   temperature: number,
   *   concentration: number,
   *   material: object|null,
   *   wavePressure: number,
   *   waveEnergy: number
   * }}
   */
  getCellInfo(gx, gy) {
    const i   = this.grid.index(gx, gy);
    const mat = this.registry ? this.registry.get(this.grid.material[i]) : null;

    // Sample air-grid data at the cell's air-space coordinates
    let wavePressure = 0;
    let waveEnergy   = 0;
    if (this._airGrid) {
      const ax = this._airGrid.toAirX(gx);
      const ay = this._airGrid.toAirY(gy);
      if (this._airGrid.inBounds(ax, ay)) {
        const ai     = this._airGrid.index(ax, ay);
        wavePressure = this._airGrid.pressure[ai];
        waveEnergy   = this._airGrid.waveEnergy[ai];
      }
    }

    return {
      x:             gx,
      y:             gy,
      materialId:    this.grid.material[i],
      state:         this.grid.state[i],
      temperature:   this.grid.temperature[i],
      concentration: this.grid.concentration[i],
      material:      mat ?? null,
      wavePressure,   // current signed pressure at this cell's air coordinate
      waveEnergy,     // EMA of pressure² — smoother intensity readout
    };
  }

  /**
   * Lightweight accessor for the wave energy EMA at grid coordinates (gx, gy).
   * Called on every mousemove by Tools.js for the HUD hover readout — avoids
   * a full getCellInfo() registry lookup on every pointer event.
   *
   * @param {number} gx
   * @param {number} gy
   * @returns {number}  waveEnergy (EMA of pressure²), or 0 if no AirGrid
   */
  getWaveEnergyAt(gx, gy) {
    if (!this._airGrid) return 0;
    const ax = this._airGrid.toAirX(gx);
    const ay = this._airGrid.toAirY(gy);
    return this._airGrid.inBounds(ax, ay)
      ? this._airGrid.waveEnergy[this._airGrid.index(ax, ay)]
      : 0;
  }

  /**
   * Lightweight accessor for radiation and neutron flux at grid coordinates.
   * Called on every mousemove by Tools.js for the RAD HUD hover readout.
   * Returns both values so Tools.js can decide which to display without a
   * second call.
   *
   * @param {number} gx
   * @param {number} gy
   * @returns {{ radiationFlux: number, neutronFlux: number }}
   */
  getNuclearAt(gx, gy) {
    if (!this._nuclearGrid) return { radiationFlux: 0, neutronFlux: 0 };
    const nuc = this._nuclearGrid;
    const ax  = nuc.toNucX(gx);
    const ay  = nuc.toNucY(gy);
    if (!nuc.inBounds(ax, ay)) return { radiationFlux: 0, neutronFlux: 0 };
    return {
      radiationFlux: nuc.radiationFlux[nuc.index(ax, ay)],
      neutronFlux:   nuc.neutronFlux[nuc.index(ax, ay)],
    };
  }

  // ── Grid operations exposed to UI ───────────────────────────────────────────

  /**
   * Erase all cells. Called by the clear button.
   */
  clearGrid() {
    this.grid.clearAll();
    if (this._airGrid)     this._airGrid.clearAll();
    if (this._nuclearGrid) this._nuclearGrid.clearAll();
    this.tick = 0;
  }

  // ── Callback registration ───────────────────────────────────────────────────

  /**
   * Register a function to be called every tick after systems run.
   * Used by challenge mode and HUD updates.
   * @param {function} cb  Receives the engine instance as its argument.
   */
  onTick(cb) {
    this._tickCallbacks.push(cb);
  }
}
