/**
 * Caimen Chembox — Grid.js
 *
 * The grid is the single source of truth for all simulation state.
 * It is a set of parallel TypedArray buffers — one per cell property.
 *
 * WHY parallel arrays instead of array-of-objects:
 *   A 300×200 grid is 60,000 cells. If each cell were a JS object,
 *   that's 60,000 heap allocations with GC pressure on every clear.
 *   Parallel TypedArrays keep all data contiguous in memory, which
 *   is cache-friendly and allocation-free after construction.
 *
 * Cell index: i = y * width + x
 * All systems must call grid.index(x, y) or compute it themselves.
 */

import { GRID_WIDTH, GRID_HEIGHT, MAT_EMPTY, STATE, TEMP, FLAG } from '../utils/constants.js';

export class Grid {
  /**
   * @param {number} [width]
   * @param {number} [height]
   */
  constructor(width = GRID_WIDTH, height = GRID_HEIGHT) {
    this.width  = width;
    this.height = height;
    this.size   = width * height;

    // ── Cell data buffers ─────────────────────────────────────────────────────

    /** Material ID. 0 = empty. Maps to MaterialRegistry IDs. */
    this.material = new Uint8Array(this.size);

    /**
     * Physical state of the cell.
     * Values defined in STATE enum: SOLID=0, LIQUID=1, GAS=2, DISSOLVED=3
     */
    this.state = new Uint8Array(this.size);

    /** Temperature in degrees Celsius. Float32 for smooth diffusion math. */
    this.temperature = new Float32Array(this.size);

    /**
     * Concentration (0.0–1.0).
     * Used for dissolved species strength and liquid mixing ratios.
     */
    this.concentration = new Float32Array(this.size);

    /**
     * Per-tick processing flags (bitmask).
     * Cleared to FLAG.NONE at the start of each tick.
     * Prevents a cell from being processed twice in one tick.
     */
    this.flags = new Uint8Array(this.size);

    /**
     * Velocity X/Y — repurposed by CombustionSystem for fire/plasma lifetime
     * (velocityX) and burning-solid countdown (velocityY). Not available for
     * general particle motion; use momentumX/Y instead.
     */
    this.velocityX = new Float32Array(this.size);
    this.velocityY = new Float32Array(this.size);

    /**
     * Particle momentum X/Y — carries residual velocity from pressure wave
     * interaction. Injected by PressureSystem when a particle is nudged, then
     * decayed per-tick so particles coast to a stop after the wave passes.
     * Swapped with the particle when it moves, zeroed on clear/clearAll.
     */
    this.momentumX = new Float32Array(this.size);
    this.momentumY = new Float32Array(this.size);

    /**
     * Material ID of the dissolved species in an aqueous cell (0 = none).
     * Dual-semantics with grid.concentration:
     *   - When state === LIQUID and tags includes 'aqueous':
     *       concentration = molar concentration (mol/L, 0–10)
     *       soluteId      = material ID of what is dissolved
     *   - All other states: soluteId is 0 (unused)
     * Added in Phase 7.9.3 for the molar concentration system.
     */
    this.soluteId = new Uint8Array(this.size);

    // Initialise temperatures to ambient
    this.temperature.fill(TEMP.AMBIENT);
    this.concentration.fill(1.0);
  }

  // ── Index helpers ───────────────────────────────────────────────────────────

  /**
   * Convert (x, y) to flat array index.
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  index(x, y) {
    return y * this.width + x;
  }

  /**
   * Bounds check.
   * @param {number} x
   * @param {number} y
   * @returns {boolean}
   */
  inBounds(x, y) {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  // ── Cell read helpers ───────────────────────────────────────────────────────

  /**
   * Returns true if the cell at (x, y) is empty (material === MAT_EMPTY).
   * Treats out-of-bounds as non-empty (solid wall).
   * @param {number} x
   * @param {number} y
   * @returns {boolean}
   */
  isEmpty(x, y) {
    if (!this.inBounds(x, y)) return false;
    return this.material[this.index(x, y)] === MAT_EMPTY;
  }

  /**
   * Returns true if cell has already been processed this tick.
   * @param {number} i  flat index
   * @returns {boolean}
   */
  isUpdated(i) {
    return (this.flags[i] & FLAG.UPDATED) !== 0;
  }

  /**
   * Returns the material ID at (x, y), or MAT_EMPTY if out of bounds.
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  getMaterial(x, y) {
    if (!this.inBounds(x, y)) return MAT_EMPTY;
    return this.material[this.index(x, y)];
  }

  /**
   * Returns the state at (x, y), or STATE.SOLID if out of bounds.
   * Out-of-bounds cells behave as solid walls for movement logic.
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  getState(x, y) {
    if (!this.inBounds(x, y)) return STATE.SOLID;
    return this.state[this.index(x, y)];
  }

  // ── Cell write helpers ──────────────────────────────────────────────────────

  /**
   * Spawn a material into a cell, setting material, state, temperature,
   * and concentration in one call.
   *
   * @param {number} x
   * @param {number} y
   * @param {number} materialId
   * @param {number} state          STATE enum value
   * @param {number} [temperature]  defaults to TEMP.AMBIENT
   * @param {number} [concentration] defaults to 1.0
   * @param {number} [soluteId]     dissolved species ID (0 = none)
   */
  set(x, y, materialId, state, temperature = TEMP.AMBIENT, concentration = 1.0, soluteId = 0) {
    if (!this.inBounds(x, y)) return;
    const i = this.index(x, y);
    this.material[i]      = materialId;
    this.state[i]         = state;
    this.temperature[i]   = temperature;
    this.concentration[i] = concentration;
    this.soluteId[i]      = soluteId;
  }

  /**
   * Erase a cell — set it to empty and reset all properties.
   * @param {number} x
   * @param {number} y
   */
  clear(x, y) {
    if (!this.inBounds(x, y)) return;
    const i = this.index(x, y);
    this.material[i]      = MAT_EMPTY;
    this.state[i]         = STATE.SOLID;
    this.temperature[i]   = TEMP.AMBIENT;
    this.concentration[i] = 0;
    this.flags[i]         = FLAG.NONE;
    this.velocityX[i]     = 0;
    this.velocityY[i]     = 0;
    this.momentumX[i]     = 0;
    this.momentumY[i]     = 0;
    this.soluteId[i]      = 0;
  }

  /**
   * Swap the full cell state of two positions.
   * Used by physics systems for movement and density displacement.
   * @param {number} ax
   * @param {number} ay
   * @param {number} bx
   * @param {number} by
   */
  swap(ax, ay, bx, by) {
    const ai = this.index(ax, ay);
    const bi = this.index(bx, by);

    // Swap material
    let tmp = this.material[ai];
    this.material[ai] = this.material[bi];
    this.material[bi] = tmp;

    // Swap state
    tmp = this.state[ai];
    this.state[ai] = this.state[bi];
    this.state[bi] = tmp;

    // Swap temperature
    let ftmp = this.temperature[ai];
    this.temperature[ai] = this.temperature[bi];
    this.temperature[bi] = ftmp;

    // Swap concentration
    ftmp = this.concentration[ai];
    this.concentration[ai] = this.concentration[bi];
    this.concentration[bi] = ftmp;

    // Swap velocity
    ftmp = this.velocityX[ai];
    this.velocityX[ai] = this.velocityX[bi];
    this.velocityX[bi] = ftmp;

    ftmp = this.velocityY[ai];
    this.velocityY[ai] = this.velocityY[bi];
    this.velocityY[bi] = ftmp;

    // Swap momentum so carried velocity travels with the particle
    ftmp = this.momentumX[ai];
    this.momentumX[ai] = this.momentumX[bi];
    this.momentumX[bi] = ftmp;

    ftmp = this.momentumY[ai];
    this.momentumY[ai] = this.momentumY[bi];
    this.momentumY[bi] = ftmp;

    // Swap soluteId so dissolved species travel with their solvent
    let utmp = this.soluteId[ai];
    this.soluteId[ai] = this.soluteId[bi];
    this.soluteId[bi] = utmp;

    // Mark both as updated to prevent double-processing
    this.flags[ai] |= FLAG.UPDATED;
    this.flags[bi] |= FLAG.UPDATED;
  }

  // ── Tick lifecycle ──────────────────────────────────────────────────────────

  /**
   * Clear all per-tick flags.
   * Called by Engine.tick() at the very start of each tick, before
   * any system runs. This is what prevents cells from moving twice.
   */
  clearFlags() {
    this.flags.fill(FLAG.NONE);
  }

  /**
   * Erase every cell in the grid.
   * Called by the UI clear button.
   */
  clearAll() {
    this.material.fill(MAT_EMPTY);
    this.state.fill(STATE.SOLID);
    this.temperature.fill(TEMP.AMBIENT);
    this.concentration.fill(0);
    this.flags.fill(FLAG.NONE);
    this.velocityX.fill(0);
    this.velocityY.fill(0);
    this.momentumX.fill(0);
    this.momentumY.fill(0);
    this.soluteId.fill(0);
  }

  // ── Neighbour queries ───────────────────────────────────────────────────────

  /**
   * Returns the 4 cardinal neighbours as an array of {x, y, i, mat, state} objects.
   * Out-of-bounds neighbours are omitted from the result.
   * @param {number} x
   * @param {number} y
   * @returns {Array<{x:number, y:number, i:number, mat:number, state:number}>}
   */
  cardinalNeighbours(x, y) {
    const offsets = [[0,-1],[1,0],[0,1],[-1,0]];
    const result = [];
    for (const [dx, dy] of offsets) {
      const nx = x + dx;
      const ny = y + dy;
      if (this.inBounds(nx, ny)) {
        const i = this.index(nx, ny);
        result.push({ x: nx, y: ny, i, mat: this.material[i], state: this.state[i] });
      }
    }
    return result;
  }

  /**
   * Returns all 8 neighbours (cardinal + diagonal).
   * Out-of-bounds neighbours are omitted.
   * @param {number} x
   * @param {number} y
   * @returns {Array<{x:number, y:number, i:number, mat:number, state:number}>}
   */
  allNeighbours(x, y) {
    const result = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (this.inBounds(nx, ny)) {
          const i = this.index(nx, ny);
          result.push({ x: nx, y: ny, i, mat: this.material[i], state: this.state[i] });
        }
      }
    }
    return result;
  }

  // ── Debug ───────────────────────────────────────────────────────────────────

  /**
   * Returns a summary string for a single cell — useful for console debugging.
   * @param {number} x
   * @param {number} y
   * @returns {string}
   */
  debugCell(x, y) {
    if (!this.inBounds(x, y)) return `(${x},${y}) OUT_OF_BOUNDS`;
    const i = this.index(x, y);
    const stateNames = ['SOLID', 'LIQUID', 'GAS', 'DISSOLVED'];
    return (
      `(${x},${y}) mat=${this.material[i]} ` +
      `state=${stateNames[this.state[i]] ?? '?'} ` +
      `temp=${this.temperature[i].toFixed(1)}°C ` +
      `conc=${this.concentration[i].toFixed(2)} ` +
      `flags=${this.flags[i].toString(2).padStart(4,'0')}`
    );
  }
}
