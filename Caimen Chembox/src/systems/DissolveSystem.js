/**
 * Caimen Chembox — systems/DissolveSystem.js  (Phase 7.9.3)
 *
 * Activates the dormant STATE.DISSOLVED = 3 state. Soluble materials
 * adjacent to aqueous cells lose concentration over time. When concentration
 * drops below the clear threshold the cell is removed.
 *
 * Phase 7.9.3: On dissolution, instead of just clearing, we transfer the
 * dissolved species identity (soluteId) and increment molar concentration on
 * the adjacent water/aqueous cell. Falls back to grid.clear() if no adjacent
 * aqueous cell can receive the transfer (e.g. no water neighbour).
 *
 * Renderer.js already handles the visual fade via concentration dimming —
 * no renderer changes needed for the fade-out itself.
 *
 * Architecture note: grid.clear() takes (x, y) coordinates, never flat index.
 */

import { MAT_EMPTY, STATE, MOLAR } from '../utils/constants.js';

const BASE_RATE = {
  high:      0.08,
  moderate:  0.04,
  low:       0.01,
  insoluble: 0.0,
  gas:       0.02,
};

// Concentration at or below this threshold → cell is cleared
const CLEAR_THRESHOLD = 0.05;

export class DissolveSystem {

  update(grid, registry) {
    const total = grid.width * grid.height;
    const W     = grid.width;

    for (let i = 0; i < total; i++) {
      const mat = grid.material[i];
      if (mat === MAT_EMPTY) continue;

      // Skip gases and already-dissolved species
      const state = grid.state[i];
      if (state === STATE.GAS || state === STATE.DISSOLVED) continue;

      const def = registry.get(mat);
      if (!def?.solubility || def.solubility === 'insoluble') continue;

      // Aqueous materials are the solvent medium — they must never dissolve in each other.
      if (def.tags?.includes('aqueous')) continue;

      const rate = BASE_RATE[def.solubility] ?? 0;
      if (rate === 0) continue;

      // Must be touching at least one aqueous cell
      const x = i % W;
      const y = Math.floor(i / W);
      const neighbours = grid.cardinalNeighbours(x, y);

      let aqueousNeighbour = null;
      for (const nb of neighbours) {
        if (nb.mat === MAT_EMPTY) continue;
        const nbDef = registry.get(nb.mat);
        if (nbDef?.tags?.includes('aqueous')) {
          aqueousNeighbour = nb;
          break;
        }
      }
      if (!aqueousNeighbour) continue;

      // Temperature scaling — dissolving is faster when warm
      const temp     = grid.temperature[i];
      const tempMult = temp > 50 ? Math.min(3, 1 + (temp - 50) / 200) : 1;

      grid.concentration[i] -= rate * tempMult;

      // Clear cell once dissolved fully
      if (grid.concentration[i] <= CLEAR_THRESHOLD) {
        // Phase 7.9.3: Transfer dissolved species to the aqueous neighbour cell.
        // Increment its molar concentration by molarIncrement (or DEFAULT_INCREMENT)
        // and record this material as the soluteId if the slot is free.
        const ni = aqueousNeighbour.i;
        const increment = def.molarIncrement ?? MOLAR.DEFAULT_INCREMENT;
        const newConc = Math.min(MOLAR.MAX_MOLARITY,
          grid.concentration[ni] + increment * tempMult);
        grid.concentration[ni] = newConc;

        // Only overwrite soluteId if the neighbour has none yet (first solute wins)
        if (grid.soluteId[ni] === 0) {
          grid.soluteId[ni] = mat;   // record the material being dissolved
        }

        grid.clear(x, y);   // coordinates, not flat index
      }
    }
  }
}
