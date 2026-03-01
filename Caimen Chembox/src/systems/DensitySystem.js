/**
 * Caimen Chembox — systems/DensitySystem.js
 *
 * Density-driven cell settling. Runs *after* GravitySystem each tick.
 *
 * Purpose:
 *   GravitySystem handles the fast downward movement of cells into empty space.
 *   DensitySystem handles the slow separation of non-empty cell pairs where a
 *   denser material sits above a lighter one — causing it to sink through.
 *
 *   This produces emergent behaviours:
 *     - Dense solids (precipitates) sinking through lighter liquids.
 *     - Heavy liquids (e.g. H₂O₂, dense salts dissolved) settling below water.
 *     - Light gases (CO₂, H₂) pooling or rising relative to heavier gases.
 *
 * Iteration order:
 *   Top-to-bottom (y = 0 → height-2). This is the *opposite* of GravitySystem.
 *   A cell that swaps downward is now in the next row to be processed, so it
 *   won't be re-evaluated in the same tick — prevents same-tick cascade.
 *
 * Architecture rule: this system has no knowledge of any other system.
 * It only calls grid.swap(), grid.isUpdated(), reads grid.material[],
 * grid.state[], grid.flags[], and queries density from the registry.
 */

import { MAT_EMPTY, FLAG } from '../utils/constants.js';

export class DensitySystem {

  /**
   * Run one tick of density settling across the entire grid.
   * Called by Engine.step() after GravitySystem has run.
   *
   * @param {import('../core/Grid.js').Grid} grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  update(grid, registry) {
    // Iterate top-to-bottom so a sinking cell lands in an already-processed
    // row and does not get evaluated again this tick.
    for (let y = 0; y < grid.height - 1; y++) {
      for (let x = 0; x < grid.width; x++) {
        this._updateCell(grid, registry, x, y);
      }
    }
  }

  // ── Cell logic ─────────────────────────────────────────────────────────────

  /**
   * Check whether the cell at (x, y) should swap with the cell directly below.
   *
   * Swap conditions (all must be true):
   *   1. This cell is non-empty.
   *   2. The cell below is non-empty (GravitySystem owns the empty-space fall).
   *   3. Neither cell has already been moved this tick (FLAG.UPDATED).
   *   4. This cell's density is strictly greater than the cell below's density.
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} x
   * @param {number} y
   */
  _updateCell(grid, registry, x, y) {
    const i = grid.index(x, y);

    // Skip empty cells — nothing to settle
    if (grid.material[i] === MAT_EMPTY) return;

    // Skip if already moved or reacted this tick
    if (grid.isUpdated(i)) return;

    const below = y + 1;
    const j = grid.index(x, below);

    // Skip if the cell below is empty — GravitySystem handles that case
    if (grid.material[j] === MAT_EMPTY) return;

    // Skip if the cell below was already moved this tick
    if (grid.isUpdated(j)) return;

    // Read densities from registry — default 1.0 if missing
    const defAbove    = registry.get(grid.material[i]);
    const densityAbove = defAbove?.density ?? 1.0;
    const densityBelow = registry.get(grid.material[j])?.density ?? 1.0;

    // Wall-class solid materials are gravity/density immune while solid —
    // they must not sink through liquids even if denser. (Phase 9.7.4)
    if (defAbove?.isWallMaterial) return;

    // Only swap if the upper cell is strictly denser than the lower cell.
    // Equal densities do not swap — avoids unnecessary churn between
    // same-material cells and prevents infinite oscillation.
    if (densityAbove > densityBelow) {
      grid.swap(x, y, x, below);
    }
  }
}
