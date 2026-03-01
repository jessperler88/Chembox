/**
 * Caimen Chembox — systems/MolarSystem.js  (Phase 7.9.3)
 *
 * Manages molar concentration for aqueous solutions. Operates on cells where:
 *   grid.state  === STATE.LIQUID
 *   material tags include 'aqueous'
 *   grid.soluteId > 0        (has a dissolved species)
 *
 * Responsibilities:
 *   1. Molarity diffusion   — concentrated aqueous cells share with adjacent
 *                             dilute aqueous cells of the same soluteId.
 *   2. Precipitation        — if concentration > material.saturationMolarity,
 *                             probabilistically spawn the solid crystal form.
 *   3. Tint feedback        — writes a normalised scale (0–1) into a public
 *                             map that Renderer.js reads to colour-shift cells.
 *
 * Public API (consumed by Renderer and ReactionEngine):
 *   getConcentration(x, y) → number   mol/L at that cell (0 if non-aqueous)
 *   getSoluteId(x, y)      → number   material ID of dissolved species (0 = none)
 *   getTintScale(i)        → number   0–1 for colour intensity (0 = clear, 1 = saturated)
 *
 * Architecture rules:
 *   - update(grid, registry) is the only entry point for the engine.
 *   - Does not import from any other system.
 *   - Reads grid.soluteId and grid.concentration; writes both.
 *   - Precipitation calls grid.set() (never flat-index).
 */

import { MAT_EMPTY, STATE, MOLAR } from '../utils/constants.js';

export class MolarSystem {

  constructor() {
    // Public tint scale buffer — indexed by flat cell index.
    // Renderer reads this after each tick to tint aqueous cells.
    // Allocated lazily on first update() so we don't need the grid size at
    // construction time.
    this._tintScale = null;
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * Returns the molar concentration (mol/L) at a cell.
   * Returns 0 for non-aqueous or empty cells.
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  getConcentration(grid, x, y) {
    if (!grid.inBounds(x, y)) return 0;
    const i = grid.index(x, y);
    if (grid.soluteId[i] === 0) return 0;
    return grid.concentration[i];
  }

  /**
   * Returns the dissolved species material ID at (x, y). 0 = none.
   * @param {import('../core/Grid.js').Grid} grid
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  getSoluteId(grid, x, y) {
    if (!grid.inBounds(x, y)) return 0;
    return grid.soluteId[grid.index(x, y)];
  }

  /**
   * Returns the tint intensity for the flat cell index (0–1).
   * 0 = no tint (no solute or very dilute); 1 = full saturation colour.
   * @param {number} i  flat cell index
   * @returns {number}
   */
  getTintScale(i) {
    if (!this._tintScale) return 0;
    return this._tintScale[i] ?? 0;
  }

  // ── Engine entry point ─────────────────────────────────────────────────────

  /**
   * @param {import('../core/Grid.js').Grid} grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  update(grid, registry) {
    const size = grid.size;
    const W    = grid.width;
    const H    = grid.height;

    // Lazy-allocate tint buffer
    if (!this._tintScale || this._tintScale.length !== size) {
      this._tintScale = new Float32Array(size);
    } else {
      this._tintScale.fill(0);
    }

    for (let i = 0; i < size; i++) {
      const mat = grid.material[i];
      if (mat === MAT_EMPTY) continue;
      if (grid.state[i] !== STATE.LIQUID) continue;

      const soluteId = grid.soluteId[i];
      if (soluteId === 0) continue;   // no dissolved species — not a molar cell

      const def       = registry.get(mat);
      const soluteDef = registry.get(soluteId);
      if (!def || !soluteDef) continue;

      const conc   = grid.concentration[i];
      const satMol = soluteDef.saturationMolarity ?? MOLAR.MAX_MOLARITY;

      // ── 1. Tint feedback ──────────────────────────────────────────────────
      // Normalise against saturation molarity so tint reaches full colour
      // at the precipitation threshold, not at MAX_MOLARITY.
      this._tintScale[i] = Math.min(1, conc / Math.max(0.1, satMol));

      // ── 2. Precipitation ──────────────────────────────────────────────────
      // If concentration exceeds saturation, there's a chance each tick of
      // spawning the solid crystal form of the solute.
      if (conc > satMol && soluteDef.precipitateKey) {
        if (Math.random() < MOLAR.PRECIP_CHANCE) {
          const precipDef = registry.getByKey(soluteDef.precipitateKey);
          if (precipDef) {
            const x = i % W;
            const y = Math.floor(i / W);

            // Try to place the precipitate in an adjacent empty cell first;
            // fall back to the current cell (displacing the solution).
            const neighbours = grid.cardinalNeighbours(x, y);
            let placed = false;
            for (const nb of neighbours) {
              if (nb.mat === MAT_EMPTY) {
                grid.set(nb.x, nb.y, precipDef.id, precipDef.defaultState,
                         grid.temperature[i], 1.0);
                placed = true;
                break;
              }
            }
            if (!placed) {
              // Overwrite the solution cell with the precipitate
              grid.set(x, y, precipDef.id, precipDef.defaultState,
                       grid.temperature[i], 1.0);
            }

            // Reduce concentration by the molarIncrement equivalent
            const decrement = soluteDef.molarIncrement ?? MOLAR.DEFAULT_INCREMENT;
            grid.concentration[i] = Math.max(0, conc - decrement);
          }
        }
      }

      // ── 3. Molarity diffusion ──────────────────────────────────────────────
      // Concentrated cells share molarity with adjacent dilute aqueous cells
      // that carry the same soluteId (or have none yet).
      if (conc <= 0) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      const neighbours = grid.cardinalNeighbours(x, y);

      for (const nb of neighbours) {
        if (nb.mat === MAT_EMPTY) continue;
        if (grid.state[nb.i] !== STATE.LIQUID) continue;

        const nbDef = registry.get(nb.mat);
        if (!nbDef?.tags?.includes('aqueous')) continue;

        // Accept diffusion into cells with no solute or the same solute
        const nbSolute = grid.soluteId[nb.i];
        if (nbSolute !== 0 && nbSolute !== soluteId) continue;

        const nbConc = grid.concentration[nb.i];
        const diff   = conc - nbConc;
        if (diff <= 0) continue;   // already at or above our concentration

        const transfer = diff * MOLAR.DIFFUSION_RATE * 0.5;
        if (transfer < 0.001) continue;

        // Transfer concentration and set soluteId on the recipient if needed
        grid.concentration[i]    -= transfer;
        grid.concentration[nb.i] += transfer;
        if (nbSolute === 0) {
          grid.soluteId[nb.i] = soluteId;
        }
      }
    }
  }
}
