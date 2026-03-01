/**
 * Caimen Chembox — systems/GasDiffusionSystem.js
 *
 * Brownian-style diffusion and buoyancy movement for gas-state cells.
 * Runs after TemperatureSystem each tick.
 *
 * Behaviour overview
 * ──────────────────
 * Each gas cell independently decides each tick whether to move, and if so,
 * where.  The decision is driven by two per-material properties:
 *
 *   diffusionRate  — probability (0–1) the cell even attempts to move this tick
 *   upwardBias     — of the moves it attempts, the fraction aimed upward
 *                    vs. a random lateral/downward direction
 *
 * Property fallbacks to global constants if not defined on the material:
 *   diffusionRate  → PHYSICS.GAS_MOVE_CHANCE   (0.85)
 *   upwardBias     → PHYSICS.GAS_UPWARD_BIAS    (0.75)
 *
 * Per-material tuning (already in materials.js):
 *   H₂  : upwardBias 0.95, diffusionRate 0.9  — lightest element, shoots up
 *   CO₂ : upwardBias 0.30, diffusionRate 0.6  — heavier, drifts and pools
 *
 * Target cell eligibility
 * ───────────────────────
 *   Empty cell   →  swap (gas expands into vacuum)
 *   Gas cell     →  swap (gases mix freely — no density gate here,
 *                        DensitySystem handles stratification separately)
 *   Liquid/Solid →  blocked (gas cannot displace condensed matter)
 *
 * Iteration order: top-to-bottom (y = 0 → height−1).
 * A gas cell that swaps *upward* moves into an already-processed row and
 * won't be re-evaluated this tick — preventing runaway upward cascade.
 * A cell that swaps *downward* or sideways lands in an unprocessed row/column;
 * the FLAG.UPDATED guard on the destination ensures it doesn't move again.
 *
 * Architecture: no imports from other systems.  Reads grid.material[],
 * grid.state[], grid.flags[].  Writes via grid.swap() only — the swap
 * atomically marks both cells FLAG.UPDATED.
 *
 * Phase 7.7 addition:
 *   setAirGrid(airGrid) wires in the AirGrid for a secondary wind-nudge pass.
 *   After the main diffusion scan, each gas cell samples local air velocity
 *   from the AirGrid and may receive an additional displacement. This is
 *   additive — the primary GAS_MOVE_CHANCE / upwardBias logic is unchanged.
 */

import { MAT_EMPTY, STATE, PHYSICS, FLAG } from '../utils/constants.js';

// Lateral and downward cardinal offsets (dx, dy) used when the gas does NOT
// go upward.  Excludes [0, -1] (up) since that is handled by the upward path.
// Defined as a module-level constant to avoid re-creating the array each tick.
const NON_UP_OFFSETS = [
  [ 1,  0],   // right
  [-1,  0],   // left
  [ 0,  1],   // down
];

export class GasDiffusionSystem {

  constructor() {
    /** @type {import('../core/AirGrid.js').AirGrid|null} */
    this._airGrid = null;
    // Alternate X scan direction each tick to prevent left-side gas bulge.
    this._scanFlip = false;
  }

  /**
   * Wire in the AirGrid for secondary wind-nudge influence (Phase 7.7).
   * Safe to call before or after system registration.
   *
   * @param {import('../core/AirGrid.js').AirGrid} airGrid
   */
  setAirGrid(airGrid) {
    this._airGrid = airGrid;
  }

  /**
   * Run one tick of gas diffusion across the entire grid.
   *
   * @param {import('../core/Grid.js').Grid}                             grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  update(grid, registry) {
    // Alternate X scan direction each tick to counteract the left-bulge that
    // arises from always writing gas-gas swaps left-to-right. When flipped,
    // rightmost cells are evaluated first, giving symmetric edge spreading.
    const W = grid.width;
    const H = grid.height;
    const flip = this._scanFlip;
    this._scanFlip = !this._scanFlip;

    for (let y = 0; y < H; y++) {
      for (let xi = 0; xi < W; xi++) {
        const x = flip ? (W - 1 - xi) : xi;
        this._updateCell(grid, registry, x, y);
      }
    }
  }

  // ── Cell logic ──────────────────────────────────────────────────────────────

  /**
   * Attempt to move one gas cell at (x, y).
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} x
   * @param {number} y
   */
  _updateCell(grid, registry, x, y) {
    const i = grid.index(x, y);

    // Only process gas-state cells
    if (grid.state[i] !== STATE.GAS) return;

    // Safety check: state should imply non-empty, but guard anyway
    if (grid.material[i] === MAT_EMPTY) return;

    // Skip if already moved this tick (could have been swapped into this cell
    // by an earlier gas-gas swap in the same row scan)
    if (grid.isUpdated(i)) return;

    // ── Per-material parameters ─────────────────────────────────────────────
    const def = registry.get(grid.material[i]);
    const diffusionRate = def?.diffusionRate ?? PHYSICS.GAS_MOVE_CHANCE;
    const upwardBias    = def?.upwardBias    ?? PHYSICS.GAS_UPWARD_BIAS;

    // Roll against diffusion rate — gases don't move every tick
    if (Math.random() > diffusionRate) return;

    // ── Direction selection — ordered candidates with empty-first targeting ──
    //
    // Phase 7.9 rev2: Two problems caused gas to clump at boundaries:
    //   1. Gas-gas swaps don't actually spread a cloud — two stuck cells just
    //      trade positions. Only moves into EMPTY space create real expansion.
    //   2. Left/right order was deterministic, causing asymmetric wall-packing.
    //
    // Fix: build an ordered candidate list (same as before), then do a two-phase
    // scan — first pass accepts only EMPTY targets, second pass allows gas-gas
    // swaps as a fallback. This means a gas cell at the ceiling will always take
    // the sideways-into-empty path rather than churning with its neighbour.
    const candidates = [];

    if (Math.random() < upwardBias) {
      candidates.push([0, -1]);                             // preferred: up
      // Randomise left/right so edge-spreading is symmetric
      if (Math.random() < 0.5) candidates.push([-1, 0], [1, 0]);
      else                      candidates.push([ 1, 0], [-1, 0]);
      candidates.push([0, 1]);                              // last resort: down
    } else {
      const shuffled = [...NON_UP_OFFSETS].sort(() => Math.random() - 0.5);
      candidates.push(...shuffled);
      candidates.push([0, -1]);
    }

    // Pass 1: prefer empty cells — true gas expansion, avoids wall-churn
    for (const [cdx, cdy] of candidates) {
      const tx = x + cdx, ty = y + cdy;
      if (tx < 0 || tx >= grid.width || ty < 0 || ty >= grid.height) continue;
      if (grid.material[grid.index(tx, ty)] === MAT_EMPTY) {
        grid.swap(x, y, tx, ty);
        return;
      }
    }

    // Pass 2: allow gas-gas swaps only when no empty neighbour was found
    for (const [cdx, cdy] of candidates) {
      const tx = x + cdx, ty = y + cdy;
      if (tx < 0 || tx >= grid.width || ty < 0 || ty >= grid.height) continue;
      const j = grid.index(tx, ty);
      if (grid.state[j] === STATE.GAS && !grid.isUpdated(j)) {
        grid.swap(x, y, tx, ty);
        return;
      }
    }
    // No valid move found — cell stays put. Correct behaviour.
  }
}
