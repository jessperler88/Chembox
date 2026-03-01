/**
 * Caimen Chembox — core/NuclearGrid.js  (Phase 9.7.5)
 *
 * A separate low-resolution grid that stores per-cell radiation flux and
 * neutron flux as Float32Arrays.  Runs at 1/PRESSURE.GRID_SCALE the particle
 * resolution — the same downscale as AirGrid (75×50 cells at default settings).
 *
 * Architecture:
 *   NuclearGrid is a DATA CONTAINER only.  It is never registered with
 *   engine.registerSystem().  NuclearSystem owns all reads and writes to
 *   these buffers.  Engine holds the single reference and passes it to
 *   NuclearSystem at construction, exactly as AirGrid is passed to PressureSystem.
 *
 * Coordinate space:
 *   All public methods accept AIR-SPACE coordinates (ax, ay), not particle
 *   coordinates.  Use toNucX() / toNucY() (or AirGrid's equivalent helpers)
 *   to convert from particle space before calling.
 *
 * Buffers:
 *   radiationFlux  — Float32Array  Energy deposited by gamma/beta radiation
 *                    passing through or emitted at each cell per tick (EMA).
 *   neutronFlux    — Float32Array  Neutron energy passing through each cell
 *                    per tick (EMA).  Drives fission and breeding reactions.
 *
 * Phase 9.7.5: scaffold only.
 *   No emission or absorption logic lives here — that is NuclearSystem's job.
 *   Both flux fields start at zero and decay via EMA each tick in NuclearSystem.
 */

export class NuclearGrid {

  /**
   * @param {number} particleWidth   Grid.width  (e.g. 300)
   * @param {number} particleHeight  Grid.height (e.g. 200)
   * @param {number} [scale=4]       Downscale factor — must match PRESSURE.GRID_SCALE
   */
  constructor(particleWidth, particleHeight, scale = 4) {
    this.scale  = scale;
    this.width  = Math.ceil(particleWidth  / scale);   // 75
    this.height = Math.ceil(particleHeight / scale);   // 50
    const size  = this.width * this.height;
    this.size   = size;   // stored for O(1) access in tight loops

    /**
     * Radiation flux — EMA of radiation energy at each air-grid cell.
     * Includes gamma, beta, and alpha radiation from radioactive decay
     * and fission events.  Higher values cause local heating and material
     * degradation in NuclearSystem._passRadiationHeat.
     */
    this.radiationFlux = new Float32Array(size);

    /**
     * Neutron flux — EMA of neutron energy at each air-grid cell.
     * Penetrates most materials; drives fission in fissile cells and
     * breeding transmutation in fertile cells.  Absorbed by specific
     * high-absorption materials (water, lead, boron — future phases).
     */
    this.neutronFlux = new Float32Array(size);
  }

  // ── Coordinate helpers ────────────────────────────────────────────────────

  /** Flat index from air-space coordinates. */
  index(ax, ay)    { return ay * this.width + ax; }

  /** True if (ax, ay) is within the air-grid bounds. */
  inBounds(ax, ay) { return ax >= 0 && ay >= 0 && ax < this.width && ay < this.height; }

  /** Convert particle-space X to air-grid X (floor division). */
  toNucX(px) { return Math.floor(px / this.scale); }

  /** Convert particle-space Y to air-grid Y (floor division). */
  toNucY(py) { return Math.floor(py / this.scale); }

  // ── Injection helpers ─────────────────────────────────────────────────────

  /**
   * Add radiation energy at air-space coordinates (ax, ay).
   * Bounds-checked; silently ignores out-of-bounds calls.
   * @param {number} ax
   * @param {number} ay
   * @param {number} amount  Energy units to inject (positive)
   */
  injectRadiation(ax, ay, amount) {
    if (!this.inBounds(ax, ay)) return;
    this.radiationFlux[this.index(ax, ay)] += amount;
  }

  /**
   * Add neutron energy at air-space coordinates (ax, ay).
   * Bounds-checked; silently ignores out-of-bounds calls.
   * @param {number} ax
   * @param {number} ay
   * @param {number} amount  Energy units to inject (positive)
   */
  injectNeutrons(ax, ay, amount) {
    if (!this.inBounds(ax, ay)) return;
    this.neutronFlux[this.index(ax, ay)] += amount;
  }

  // ── Convenience accessors (for Engine and Tools) ──────────────────────────

  /**
   * Returns the radiation flux EMA at air-space coordinates (ax, ay).
   * Returns 0 for out-of-bounds coordinates.
   * @param {number} ax
   * @param {number} ay
   * @returns {number}
   */
  getRadiation(ax, ay) {
    return this.inBounds(ax, ay) ? this.radiationFlux[this.index(ax, ay)] : 0;
  }

  /**
   * Returns the neutron flux EMA at air-space coordinates (ax, ay).
   * Returns 0 for out-of-bounds coordinates.
   * @param {number} ax
   * @param {number} ay
   * @returns {number}
   */
  getNeutrons(ax, ay) {
    return this.inBounds(ax, ay) ? this.neutronFlux[this.index(ax, ay)] : 0;
  }

  // ── Reset helpers ─────────────────────────────────────────────────────────

  /**
   * Full reset — zeroes all flux buffers.
   * Called by Engine.clearGrid() alongside AirGrid.clearAll().
   */
  clearAll() {
    this.radiationFlux.fill(0);
    this.neutronFlux.fill(0);
  }

  /** Legacy alias — delegates to clearAll(). */
  clear() { this.clearAll(); }
}
