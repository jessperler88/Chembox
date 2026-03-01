/**
 * Caimen Chembox — systems/TemperatureSystem.js
 *
 * Thermal diffusion and temperature-driven state changes.
 * Runs after DensitySystem each tick.
 *
 * Two passes per tick:
 *
 *   Pass 1 — Diffusion
 *     Accumulates temperature deltas into a write buffer (so reads and writes
 *     are decoupled — diffusion is order-independent). Each non-empty cell
 *     exchanges heat with each of its cardinal neighbours proportionally to
 *     their temperature difference and the material's thermalConductivity.
 *     After all pairs are processed the buffer is flushed to grid.temperature[].
 *     Values are clamped to [TEMP.MIN, TEMP.MAX].
 *
 *   Pass 2 — State changes
 *     Checks each non-empty cell against its material's boilingPoint and
 *     freezingPoint and transitions its state when thresholds are crossed:
 *       temp >  boilingPoint  →  STATE.GAS      (boiling / sublimation)
 *       temp <  freezingPoint →  STATE.SOLID     (freezing / solidification)
 *       between the two       →  defaultState    (melting / condensing back)
 *     Only applied where physically sensible — gases below their boiling point
 *     condense to LIQUID, liquids above boiling point vaporise, etc.
 *
 * Architecture: no imports from other systems. Reads grid.material[],
 * grid.temperature[], grid.state[]. Writes grid.temperature[], grid.state[].
 * Never calls grid.swap(). Never calls grid.clearFlags().
 */

import { MAT_EMPTY, STATE, TEMP, PHYSICS, PRESSURE, WALL_MATERIAL } from '../utils/constants.js';

export class TemperatureSystem {

  /**
   * The delta buffer is allocated once and reused every tick to avoid
   * per-tick Float32Array allocations (60 k × 4 bytes = 240 kB on the heap).
   * Lazily initialised on first update() so we don't need the grid size at
   * construction time.
   *
   * @type {Float32Array|null}
   */
  _delta = null;

  /**
   * Optional AirGrid reference for pressure-accelerated heat diffusion
   * (Phase 7.7). Wired via setAirGrid() in main.js. Null = no coupling.
   *
   * @type {import('../core/AirGrid.js').AirGrid|null}
   */
  _airGrid = null;

  /**
   * Wire in the AirGrid so high-pressure regions accelerate heat diffusion.
   * Call from main.js after constructing both systems.
   *
   * @param {import('../core/AirGrid.js').AirGrid} airGrid
   */
  setAirGrid(airGrid) {
    this._airGrid = airGrid;
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Run one tick of temperature simulation across the entire grid.
   *
   * Three passes per tick (phase 9.7.4 adds Pass 0):
   *   Pass 0 — Wall heating: active Heat Plate tiles inject heat into neighbours.
   *   Pass 1 — Diffusion: temperature spreads between adjacent cells.
   *   Pass 2 — State changes: phase transitions driven by boiling/freezing points.
   *
   * @param {import('../core/Grid.js').Grid}                         grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  update(grid, registry) {
    this._ensureDeltaBuffer(grid);
    this._passWallHeating(grid, registry);   // phase 9.7.4 — injects heat before diffusion spreads it
    this._passDiffusion(grid, registry);
    this._passStateChanges(grid, registry);
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  // ── Pass 0: Wall heating (Phase 9.7.4) ─────────────────────────────────────

  /**
   * Active Heat Plate tiles (isHeatPlate: true) inject a fixed amount of heat
   * into each orthogonal neighbour per tick, capped at heatPlateCap (175 °C).
   * The plate only operates while in STATE.SOLID — once melted or destroyed
   * it loses its isWallMaterial flag and this pass skips it.
   *
   * Design note: we write directly to grid.temperature[] here (not through
   * the delta buffer) because heat injection must be available to diffusion
   * in the same tick. Writing via delta would cause a one-tick lag.
   *
   * @param {object} grid
   * @param {object} registry
   */
  _passWallHeating(grid, registry) {
    const output = WALL_MATERIAL.HEAT_PLATE_OUTPUT_PER_TICK;
    const dirs   = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const i = grid.index(x, y);
        if (grid.material[i] === MAT_EMPTY) continue;
        if (grid.state[i] !== STATE.SOLID) continue;

        const def = registry.get(grid.material[i]);
        if (!def?.isHeatPlate) continue;

        const cap = def.heatPlateCap ?? 175;  // °C ceiling for regulated output

        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (!grid.inBounds(nx, ny)) continue;
          const ni = grid.index(nx, ny);
          if (grid.material[ni] === MAT_EMPTY) continue;
          // Clamp so the plate heats cells UP TO the cap, never past it
          if (grid.temperature[ni] < cap) {
            grid.temperature[ni] = Math.min(grid.temperature[ni] + output, cap);
          }
        }
      }
    }
  }

  /**
   * Lazily allocate (or reallocate) the delta buffer to match grid size.
   * In practice the grid never changes size during a run, so this only fires
   * once.
   *
   * @param {object} grid
   */
  _ensureDeltaBuffer(grid) {
    const needed = grid.width * grid.height;
    if (this._delta === null || this._delta.length !== needed) {
      this._delta = new Float32Array(needed);
    }
  }

  // ── Pass 1: Diffusion ───────────────────────────────────────────────────────

  /**
   * Accumulate temperature deltas using a write buffer, then flush.
   *
   * For every non-empty cell we compute the heat flow to each of its cardinal
   * neighbours that are also non-empty.  We use the *source* cell's
   * thermalConductivity as the rate multiplier — heat leaves a conductor
   * quickly regardless of the material it is touching.  This is a simplification
   * but keeps the data model clean (no per-pair lookup table).
   *
   * @param {object} grid
   * @param {object} registry
   */
  _passDiffusion(grid, registry) {
    const delta = this._delta;
    const rate  = PHYSICS.TEMP_DIFFUSION_RATE;

    // Zero the buffer
    delta.fill(0);

    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const i = grid.index(x, y);

        // Skip empty cells — they have no material to conduct heat
        if (grid.material[i] === MAT_EMPTY) continue;

        const tempI = grid.temperature[i];
        const def   = registry.get(grid.material[i]);
        const conductivity = def?.thermalConductivity ?? 0.1;

        // Phase 7.7 — pressure-accelerated diffusion: high-pressure air (from
        // nearby fire/plasma) makes heat spread faster. Capped at 2× the base
        // rate so it enhances without overwhelming normal conduction.
        let effectiveRate = rate;
        if (this._airGrid) {
          const ax = this._airGrid.toAirX(x);
          const ay = this._airGrid.toAirY(y);
          if (this._airGrid.inBounds(ax, ay)) {
            const localPressure = this._airGrid.pressure[this._airGrid.index(ax, ay)];
            // clamp to [0, 1] before scaling — negative pressure (vacuum) does not slow diffusion
            const pScale = Math.min(1, Math.max(0, localPressure * 0.01));
            effectiveRate = rate * (1 + pScale);
          }
        }

        // Iterate over in-bounds cardinal neighbours
        const neighbours = grid.cardinalNeighbours(x, y);
        for (const nb of neighbours) {
          if (nb.mat === MAT_EMPTY) continue;

          const tempDiff = tempI - grid.temperature[nb.i];

          // Only transfer heat if there is a difference — avoids tiny FP drift
          if (tempDiff === 0) continue;

          // Heat flow: positive → heat leaves cell i, enters nb
          const flow = effectiveRate * conductivity * tempDiff;

          delta[i]    -= flow;
          delta[nb.i] += flow;
        }
      }
    }

    // Flush deltas — clamp to physical limits
    const minT = TEMP.MIN;
    const maxT = TEMP.MAX;
    const total = grid.width * grid.height;

    for (let i = 0; i < total; i++) {
      if (grid.material[i] === MAT_EMPTY) continue;

      let newTemp = grid.temperature[i] + delta[i];

      // Hard clamp — absolute zero floor, safety ceiling
      if (newTemp < minT) newTemp = minT;
      if (newTemp > maxT) newTemp = maxT;

      grid.temperature[i] = newTemp;
    }

    // Ambient decay — hot cells bleed heat toward ambient even without
    // neighbours. Prevents heat from lingering indefinitely after a reaction.
    const AMBIENT = TEMP.AMBIENT;
    const DECAY   = 0.0012; // fraction of excess per tick
    for (let i = 0; i < total; i++) {
      if (grid.material[i] === MAT_EMPTY) continue;
      const t = grid.temperature[i];
      if (t > AMBIENT) {
        grid.temperature[i] = t - (t - AMBIENT) * DECAY;
      }
    }
  }

  // ── Pass 2: State changes ───────────────────────────────────────────────────

  /**
   * Examine each non-empty cell and transition its state when the cell's
   * temperature crosses the material's boilingPoint or freezingPoint.
   *
   * Transition table:
   *   temp > boilingPoint   →  GAS        (regardless of current state)
   *   temp < freezingPoint  →  SOLID      (regardless of current state)
   *   otherwise             →  defaultState from the material definition
   *                            (handles melting back to liquid, condensation
   *                             back from gas, etc.)
   *
   * The `defaultState` fallback keeps transitions reversible — a material
   * that melted back into its natural state when the heat source is removed
   * feels physically satisfying.
   *
   * We skip DISSOLVED cells intentionally: a dissolved species inside an
   * aqueous cell inherits the host cell's temperature but its physical form
   * is determined by the solvent, not its own phase diagram.
   *
   * @param {object} grid
   * @param {object} registry
   */
  _passStateChanges(grid, registry) {
    const total = grid.width * grid.height;

    for (let i = 0; i < total; i++) {
      const mat = grid.material[i];
      if (mat === MAT_EMPTY) continue;

      // Leave DISSOLVED species alone — host cell governs their state
      if (grid.state[i] === STATE.DISSOLVED) continue;

      const def = registry.get(mat);
      if (!def) continue;

      // Skip materials without phase data — some conceptual materials
      // (catalysts, indicators) shouldn't spontaneously change phase
      if (def.boilingPoint === undefined || def.freezingPoint === undefined) continue;

      const temp = grid.temperature[i];
      let   newState;

      if (temp > def.boilingPoint) {
        newState = STATE.GAS;
      } else if (temp < def.freezingPoint) {
        newState = STATE.SOLID;
      } else {
        // Between phase thresholds — restore natural state
        // This covers: condensation (GAS → LIQUID), melting (SOLID → LIQUID)
        newState = def.defaultState ?? STATE.SOLID;
      }

      // Only write if changed — avoids dirtying the typed array needlessly
      if (grid.state[i] !== newState) {
        grid.state[i] = newState;
      }
    }
  }
}
