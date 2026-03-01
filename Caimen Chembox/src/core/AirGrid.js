/**
 * Caimen Chembox — core/AirGrid.js  (Phase 7.9.1)
 *
 * A separate low-resolution grid that stores air pressure (scalar), wind
 * velocity (vector), vorticity (curl scalar), and a solid-cell mask.
 * Runs at 1/PRESSURE.GRID_SCALE the particle resolution.
 *
 * New in 7.9.1:
 *   prevPressure — previous-tick pressure for the 2D wave equation
 *   solid        — Uint8Array; 1 = solid blocker. Rebuilt each tick.
 *   vorticity    — Float32Array, curl of velocity (dVy/dx - dVx/dy).
 *                  Used by vorticity confinement to preserve swirls.
 */

export class AirGrid {

  constructor(particleWidth, particleHeight, scale = 4) {
    this.scale  = scale;
    this.width  = Math.ceil(particleWidth  / scale);   // 75
    this.height = Math.ceil(particleHeight / scale);   // 50
    const size  = this.width * this.height;
    this.size   = size;  // stored for O(1) access in tight loops

    this.pressure     = new Float32Array(size);
    this.prevPressure = new Float32Array(size);
    this.velocityX    = new Float32Array(size);
    this.velocityY    = new Float32Array(size);
    this.vorticity    = new Float32Array(size);
    this.solid        = new Uint8Array(size);
    this.waveEnergy   = new Float32Array(size);  // EMA of pressure² — phase 9.7.4
  }

  index(ax, ay)    { return ay * this.width + ax; }
  inBounds(ax, ay) { return ax >= 0 && ay >= 0 && ax < this.width && ay < this.height; }
  toAirX(px)       { return Math.floor(px / this.scale); }
  toAirY(py)       { return Math.floor(py / this.scale); }

  inject(ax, ay, amount) {
    if (!this.inBounds(ax, ay)) return;
    this.pressure[this.index(ax, ay)] += amount;
  }

  /** Partial reset — zeroes wind/vorticity/solid but preserves pressure history. */
  clearWind() {
    this.velocityX.fill(0);
    this.velocityY.fill(0);
    this.vorticity.fill(0);
    this.solid.fill(0);
  }

  /** Full reset — clears all buffers including pressure history. */
  clearAll() {
    this.pressure.fill(0);
    this.prevPressure.fill(0);
    this.waveEnergy.fill(0);
    this.clearWind();
  }

  /** Legacy alias — delegates to clearAll(). */
  clear() { this.clearAll(); }

  /**
   * Returns the wave energy EMA at air-space coordinates (ax, ay).
   * Convenience accessor for Engine and Tools.
   * @param {number} ax
   * @param {number} ay
   * @returns {number}
   */
  getWaveEnergy(ax, ay) {
    return this.inBounds(ax, ay) ? this.waveEnergy[this.index(ax, ay)] : 0;
  }
}
