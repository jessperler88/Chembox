/**
 * Caimen Chembox — systems/GravitySystem.js
 *
 * Core falling-sand physics. Handles movement for SOLID and LIQUID cells.
 * GAS cells are intentionally skipped here — GasDiffusionSystem owns them.
 *
 * Iteration order is load-bearing:
 *   - Bottom-to-top (y = height-2 → 0): a cell that falls into the row
 *     below will not be re-processed in the same tick, preventing same-tick
 *     cascade (the classic falling-sand double-move bug).
 *   - Per-row x-direction is randomly chosen each row: prevents the
 *     permanent rightward bias that appears when you always iterate x=0→width.
 *
 * Architecture rule: this system has no knowledge of any other system.
 * It only calls grid.swap(), grid.isEmpty(), grid.isUpdated(), and reads
 * grid.material[], grid.state[], grid.flags[].
 * Density comparisons read from registry — passed in via update(grid, registry).
 */

import { MAT_EMPTY, STATE, PHYSICS, FLAG } from '../utils/constants.js';

export class GravitySystem {

  /**
   * Run one tick of gravity across the entire grid.
   * Called by Engine.step() after grid.clearFlags().
   *
   * @param {import('../core/Grid.js').Grid} grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  update(grid, registry) {
    // Process from the second-to-last row upward.
    // Row height-1 is the floor — cells there can't fall further.
    for (let y = grid.height - 2; y >= 0; y--) {

      // Randomise horizontal scan direction each row.
      // This is the single most effective bias-prevention measure.
      const leftFirst = Math.random() < 0.5;

      for (let xi = 0; xi < grid.width; xi++) {
        const x = leftFirst ? xi : (grid.width - 1 - xi);
        this._updateCell(grid, registry, x, y);
      }
    }
  }

  // ── Cell dispatch ──────────────────────────────────────────────────────────

  /**
   * Decide what to do with a single cell at (x, y).
   * @param {object} grid
   * @param {object} registry
   * @param {number} x
   * @param {number} y
   */
  _updateCell(grid, registry, x, y) {
    const i = grid.index(x, y);

    // Empty — nothing to do
    if (grid.material[i] === MAT_EMPTY) return;

    // Already moved or reacted this tick — don't double-process
    if (grid.isUpdated(i)) return;

    const state = grid.state[i];

    if (state === STATE.SOLID)  this._updateSolid(grid, registry, x, y, i);
    else if (state === STATE.LIQUID) this._updateLiquid(grid, registry, x, y, i);
    // STATE.GAS and STATE.DISSOLVED: not handled here
  }

  // ── Solid movement ─────────────────────────────────────────────────────────

  /**
   * Solid cells behave like powder/sand:
   *   1. Try to fall straight down.
   *   2. If blocked, try diagonal-down-left or diagonal-down-right (random order).
   *
   * Wall-class materials (isWallMaterial: true) are gravity-immune while in
   * STATE.SOLID — they stay pinned until melted or shattered (phase 9.7.4).
   *
   * A solid can only move into a truly empty cell — it does not displace liquids.
   * (DensitySystem handles solid-through-liquid settling after gravity runs.)
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} x
   * @param {number} y
   * @param {number} i  flat index of (x, y)
   */
  _updateSolid(grid, registry, x, y, i) {
    // Wall-class materials are gravity-immune while in SOLID state — they are
    // intended as structural/reactor blocks that don't flow.
    //
    // EXCEPTION (Phase 9.7.7d fix): if a wall-class cell is floating in mid-air
    // (i.e. the cell directly below it is empty and in-bounds), allow gravity
    // to pull it down.  This handles the melt→flow→refreeze case: Pu melts,
    // flows laterally as LIQUID (no isWallMaterial check in _updateLiquid),
    // then temperature drops, TemperatureSystem re-solidifies it in the new
    // position.  Without this exception the cell hangs permanently at the flow
    // position because _updateSolid returned immediately.
    //
    // Supported wall cells (with a non-empty cell below) still return early —
    // the isEmpty() check is O(1) and adds no measurable cost.
    const def = registry.get(grid.material[i]);
    if (def?.isWallMaterial) {
      const belowY = y + 1;
      // At the floor row (y = height-1) belowY is out of bounds — inBounds
      // returns false so we return early; the cell is on the floor and correct.
      if (!grid.inBounds(x, belowY) || !grid.isEmpty(x, belowY)) return;
      // Cell is unsupported — fall through to standard solid gravity below.
    }

    const below = y + 1;

    // 1. Straight down
    if (grid.isEmpty(x, below)) {
      grid.swap(x, y, x, below);
      return;
    }

    // 2. Diagonal — randomise which side is tried first
    const tryLeftFirst = Math.random() < 0.5;
    const diagA = tryLeftFirst ? x - 1 : x + 1;
    const diagB = tryLeftFirst ? x + 1 : x - 1;

    if (grid.isEmpty(diagA, below)) {
      grid.swap(x, y, diagA, below);
      return;
    }

    if (grid.isEmpty(diagB, below)) {
      grid.swap(x, y, diagB, below);
    }
    // If all three are blocked the cell stays put — no action needed
  }

  // ── Liquid movement ────────────────────────────────────────────────────────

  /**
   * Liquid cells flow like water:
   *   1. Try straight down.
   *   2. Try diagonal-down-left / diagonal-down-right (random order).
   *   3. Try spreading sideways up to PHYSICS.LIQUID_SPREAD cells in each
   *      direction (random order). Stops at the first obstruction.
   *
   * At each step, a liquid can:
   *   - Move into an empty cell (always allowed).
   *   - Displace a lighter liquid (density check via registry).
   *
   * A liquid never displaces a solid or gas via this method —
   * DensitySystem handles cross-state density sorting after gravity.
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} x
   * @param {number} y
   * @param {number} i  flat index
   */
  _updateLiquid(grid, registry, x, y, i) {
    const matId   = grid.material[i];
    const density = registry.get(matId)?.density ?? 1.0;
    const below   = y + 1;

    // 1. Straight down — empty or displace lighter liquid
    if (this._canLiquidMove(grid, registry, x, below, density)) {
      grid.swap(x, y, x, below);
      return;
    }

    // 2. Diagonal down — random order
    const tryLeftFirst = Math.random() < 0.5;
    const diagA = tryLeftFirst ? x - 1 : x + 1;
    const diagB = tryLeftFirst ? x + 1 : x - 1;

    if (this._canLiquidMove(grid, registry, diagA, below, density)) {
      grid.swap(x, y, diagA, below);
      return;
    }

    if (this._canLiquidMove(grid, registry, diagB, below, density)) {
      grid.swap(x, y, diagB, below);
      return;
    }

    // 3. Lateral spread — scan outward in random order, stop at first wall
    const spreadLeft  = tryLeftFirst; // reuse the coin-flip for consistency
    const maxSpread   = PHYSICS.LIQUID_SPREAD;

    if (this._spreadLateral(grid, registry, x, y, -1, maxSpread, density)) return;
    if (this._spreadLateral(grid, registry, x, y,  1, maxSpread, density)) return;
    // Liquid is fully contained — stays put
  }

  /**
   * Attempt to spread a liquid one step in the given horizontal direction (dx).
   * Scans up to maxDist cells in that direction; stops at the first cell
   * it cannot enter. Returns true if the liquid moved.
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} x       source x
   * @param {number} y       source y
   * @param {number} dx      direction: -1 (left) or +1 (right)
   * @param {number} maxDist maximum cells to scan
   * @param {number} density source cell density
   * @returns {boolean}
   */
  _spreadLateral(grid, registry, x, y, dx, maxDist, density) {
    for (let d = 1; d <= maxDist; d++) {
      const nx = x + dx * d;

      if (!grid.inBounds(nx, y)) break;             // hit a wall
      if (!this._canLiquidMove(grid, registry, nx, y, density)) break;

      // Can we enter? Only swap at the furthest reachable cell for
      // smoother flow — keep scanning to find the farthest open spot.
      // If this is the last reachable cell, swap here.
      const nextNx = x + dx * (d + 1);
      const nextBlocked = !grid.inBounds(nextNx, y) ||
                          !this._canLiquidMove(grid, registry, nextNx, y, density);

      if (nextBlocked || d === maxDist) {
        grid.swap(x, y, nx, y);
        return true;
      }
    }
    return false;
  }

  /**
   * Returns true if a liquid with the given density can move into cell (tx, ty).
   * Conditions:
   *   - Cell is empty, OR
   *   - Cell contains a liquid that is strictly lighter than the mover.
   *
   * Out-of-bounds is handled by grid.isEmpty() returning false and
   * grid.getState() returning STATE.SOLID, so no explicit bounds check needed.
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} tx       target x
   * @param {number} ty       target y
   * @param {number} density  moving cell's density
   * @returns {boolean}
   */
  _canLiquidMove(grid, registry, tx, ty, density) {
    if (grid.isEmpty(tx, ty)) return true;

    // Can only displace another liquid, never a solid or gas
    if (grid.getState(tx, ty) !== STATE.LIQUID) return false;

    const targetMatId  = grid.getMaterial(tx, ty);
    const targetDef    = registry.get(targetMatId);
    const targetDensity = targetDef?.density ?? 1.0;

    // Strictly greater — equal-density liquids don't displace each other
    return density > targetDensity;
  }
}
