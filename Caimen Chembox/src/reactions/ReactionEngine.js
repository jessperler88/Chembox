/**
 * Caimen Chembox — reactions/ReactionEngine.js
 *
 * Evaluates data-driven reaction rules each tick and fires CustomEvents
 * consumed by the UI layer (ReactionLog) without any import back to UI code.
 *
 * Architecture contract:
 *   - extends EventTarget → UI subscribes via addEventListener('reaction', …)
 *   - called by Engine.step() after all physics systems run
 *   - reads and writes grid buffers; never imports from /systems or /ui
 *   - all reaction logic is table-driven; no hardcoded chemistry here
 *
 * Tick loop per cell A:
 *   1. Skip empty or already-reacted cells.
 *   2. For each cardinal neighbour B: skip empty or already-reacted.
 *   3. For each reaction definition, test both (A=reactantA, B=reactantB)
 *      and (A=reactantB, B=reactantA) orientations.
 *   4. Check conditions (requiresAqueous, minTemp, maxTemp).
 *   5. Roll Math.random() against reaction.rate.
 *   6. Apply: mark both REACTED, apply tempDelta, clear consumed cells,
 *      spawn products into freed slots, dispatch 'reaction' event.
 *   7. Stop checking neighbours for A once A is consumed or reacted.
 */

import { FLAG, STATE, TEMP, MAT_EMPTY } from '../utils/constants.js';

export class ReactionEngine extends EventTarget {

  /**
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  constructor(registry) {
    super();
    this._registry  = registry;
    this._reactions = [];
  }

  /**
   * Ingest reaction definitions from data/reactions.js.
   * Called once at startup from main.js.
   * @param {Array<object>} reactions
   */
  load(reactions) {
    this._reactions = reactions;
    console.log(`[ReactionEngine] ${reactions.length} reactions loaded:`,
      reactions.map(r => r.id).join(', '));
  }

  // ── Main update ─────────────────────────────────────────────────────────────

  /**
   * Run one tick of reaction evaluation.
   * Called by Engine.step() after all physics systems have run.
   * @param {import('../core/Grid.js').Grid} grid
   */
  update(grid) {
    const { width, height } = grid;

    // Cardinal neighbour offsets — module-level style, no per-call allocation
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const iA  = grid.index(x, y);
        const matA = grid.material[iA];

        if (matA === 0) continue;                        // empty
        if (grid.flags[iA] & FLAG.REACTED) continue;    // already reacted this tick

        const defA = this._registry.get(matA);
        if (!defA) continue;

        // Check all four cardinal neighbours
        const neighbours = CARDINAL_OFFSETS;
        for (let n = 0; n < 4; n++) {
          const nx = x + neighbours[n][0];
          const ny = y + neighbours[n][1];

          if (!grid.inBounds(nx, ny)) continue;

          const iB   = grid.index(nx, ny);
          const matB = grid.material[iB];

          if (matB === 0) continue;                      // empty neighbour
          if (grid.flags[iB] & FLAG.REACTED) continue;  // neighbour already reacted

          const defB = this._registry.get(matB);
          if (!defB) continue;

          // Try each reaction definition against this (A, B) pair
          for (let r = 0; r < this._reactions.length; r++) {
            if (this._tryReaction(
              this._reactions[r],
              x, y, iA, defA,
              nx, ny, iB, defB,
              grid
            )) {
              break; // at most one reaction per cell-pair per tick
            }
          }

          // If A was consumed, no point testing more neighbours
          if (grid.material[iA] === 0 || (grid.flags[iA] & FLAG.REACTED)) break;
        }
      }
    }
  }

  // ── Matching helpers ────────────────────────────────────────────────────────

  /**
   * Test whether a material definition satisfies a reactant specifier.
   * @param {{ tag?: string, key?: string }} spec
   * @param {object} def  material definition from registry
   * @returns {boolean}
   */
  _matchesSpec(spec, def) {
    if (spec.key) return def.key === spec.key;
    if (spec.tag) return Array.isArray(def.tags) && def.tags.includes(spec.tag);
    return false;
  }

  /**
   * Test whether environmental conditions are satisfied.
   * Both cell indices passed so we can read temp from the grid.
   * @param {object|undefined} conditions
   * @param {object} defA  material def for cell A
   * @param {object} defB  material def for cell B
   * @param {number} iA
   * @param {number} iB
   * @param {import('../core/Grid.js').Grid} grid
   * @returns {boolean}
   */
  _checkConditions(conditions, defA, defB, iA, iB, grid) {
    if (!conditions) return true;

    // requiresAqueous: at least one reactant must carry the 'aqueous' tag
    if (conditions.requiresAqueous) {
      const aAq = Array.isArray(defA.tags) && defA.tags.includes('aqueous');
      const bAq = Array.isArray(defB.tags) && defB.tags.includes('aqueous');
      if (!aAq && !bAq) return false;
    }

    // Temperature window check — use average of both cells
    const avgTemp = (grid.temperature[iA] + grid.temperature[iB]) * 0.5;
    if (conditions.minTemp !== undefined && avgTemp < conditions.minTemp) return false;
    if (conditions.maxTemp !== undefined && avgTemp > conditions.maxTemp) return false;

    return true;
  }

  // ── Reaction attempt ────────────────────────────────────────────────────────

  /**
   * Try to apply one reaction definition to a (A, B) cell pair.
   * Tests both orientations. If all checks pass, applies the reaction.
   * @returns {boolean} true if reaction fired
   */
  _tryReaction(reaction, ax, ay, iA, defA, bx, by, iB, defB, grid) {
    // Test orientation 1: A=reactantA, B=reactantB
    const matchAB = this._matchesSpec(reaction.reactantA, defA) &&
                    this._matchesSpec(reaction.reactantB, defB);

    // Test orientation 2: A=reactantB, B=reactantA (bidirectional matching)
    const matchBA = !matchAB &&
                    this._matchesSpec(reaction.reactantA, defB) &&
                    this._matchesSpec(reaction.reactantB, defA);

    if (!matchAB && !matchBA) return false;

    // Normalise: rA is the reactantA cell, rB is the reactantB cell
    let rxA = ax, ryA = ay, riA = iA, rdA = defA;
    let rxB = bx, ryB = by, riB = iB;

    if (matchBA) {
      // Swap roles so rA always holds reactantA's cell
      rxA = bx; ryA = by; riA = iB; rdA = defB;
      rxB = ax; ryB = ay; riB = iA;
    }

    // Condition check
    if (!this._checkConditions(reaction.conditions, rdA,
          matchBA ? defA : defB, riA, riB, grid)) return false;

    // Probability gate
    if (Math.random() > reaction.rate) return false;

    // All checks passed — apply the reaction
    this._applyReaction(reaction, rxA, ryA, riA, rxB, ryB, riB, grid);
    return true;
  }

  // ── Application ─────────────────────────────────────────────────────────────

  /**
   * Consume reactants, spawn products, apply heat, dispatch event.
   * rA = reactantA cell position/index; rB = reactantB cell position/index.
   */
  _applyReaction(reaction, rxA, ryA, riA, rxB, ryB, riB, grid) {
    const consumeA = reaction.consumeA !== false;  // default true
    const consumeB = reaction.consumeB === true;   // default false (catalyst safe)

    // 1. Mark both cells as having reacted this tick
    grid.flags[riA] |= FLAG.REACTED;
    grid.flags[riB] |= FLAG.REACTED;

    // 2. Apply temperature delta to both reactant cells
    if (reaction.tempDelta) {
      grid.temperature[riA] = Math.max(TEMP.MIN,
        Math.min(TEMP.MAX, grid.temperature[riA] + reaction.tempDelta));
      grid.temperature[riB] = Math.max(TEMP.MIN,
        Math.min(TEMP.MAX, grid.temperature[riB] + reaction.tempDelta));

      // For exothermic reactions, pulse heat to neighbours so the reaction
      // visibly warms the surrounding area (not just the two reactive cells).
      if (reaction.tempDelta > 0) {
        const nbA = grid.cardinalNeighbours(rxA, ryA);
        for (const nb of nbA) {
          if (grid.material[nb.i] !== MAT_EMPTY) {
            grid.temperature[nb.i] = Math.min(TEMP.MAX,
              grid.temperature[nb.i] + reaction.tempDelta * 0.4);
          }
        }
      }
    }

    // 3. Build ordered list of freed cell slots for product placement
    //    Freed slots are filled in declaration order (A first, B second).
    const freed = [];
    if (consumeA) freed.push({ x: rxA, y: ryA });
    if (consumeB) freed.push({ x: rxB, y: ryB });

    // 4. Clear consumed cells now (before spawning products into those slots)
    if (consumeA) grid.clear(rxA, ryA);
    if (consumeB) grid.clear(rxB, ryB);

    // 5. Spawn products into freed slots; overflow to empty neighbours
    const products = reaction.products ?? [];
    let slotIdx = 0;

    for (const product of products) {
      if (Math.random() > product.spawnChance) continue;

      const def = this._registry.getByKey(product.key);
      if (!def) {
        console.warn(`[ReactionEngine] Unknown product key: "${product.key}" ` +
          `in reaction "${reaction.id}"`);
        continue;
      }

      // Pick placement cell: freed slot or nearest empty neighbour of rA
      let cell = freed[slotIdx] ?? this._findEmptyNeighbour(rxA, ryA, grid);

      if (cell) {
        grid.set(
          cell.x, cell.y,
          def.id,
          def.defaultState,
          def.spawnTemp ?? 20,
          1.0
        );
        slotIdx++;
      }
      // If no slot found, product is lost (common at high density — acceptable)
    }

    // 6. Dispatch 'reaction' event — ReactionLog and EffectsLayer subscribe here
    this.dispatchEvent(new CustomEvent('reaction', {
      detail: { reaction, x: rxA, y: ryA },
    }));
  }

  // ── Utility ─────────────────────────────────────────────────────────────────

  /**
   * Find the first empty cardinal neighbour of (x, y).
   * Returns { x, y } or null if all four are occupied / out of bounds.
   * @param {number} x
   * @param {number} y
   * @param {import('../core/Grid.js').Grid} grid
   * @returns {{ x: number, y: number }|null}
   */
  _findEmptyNeighbour(x, y, grid) {
    for (let n = 0; n < 4; n++) {
      const nx = x + CARDINAL_OFFSETS[n][0];
      const ny = y + CARDINAL_OFFSETS[n][1];
      if (grid.inBounds(nx, ny) && grid.isEmpty(nx, ny)) {
        return { x: nx, y: ny };
      }
    }
    return null;
  }
}

// ── Module-level constant ────────────────────────────────────────────────────
// Defined once, never re-allocated on the hot path.
const CARDINAL_OFFSETS = [
  [  0, -1 ],   // up
  [  0,  1 ],   // down
  [ -1,  0 ],   // left
  [  1,  0 ],   // right
];
