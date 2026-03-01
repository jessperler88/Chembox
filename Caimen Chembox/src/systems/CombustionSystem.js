/**
 * Caimen Chembox — systems/CombustionSystem.js  (Phase 7.5)
 *
 * Drives ignition, propagation, burnout, and thermal radiation for fire
 * and plasma particles. Registered after GasDiffusionSystem so gas
 * particles have already moved before fire spreads to their new positions.
 *
 * Architecture:
 *   - Conforms to the system contract: implements update(grid, registry)
 *   - Uses grid.velocityX[i] for fire/plasma particle lifetime
 *   - Uses grid.velocityY[i] for burning-solid countdown
 *   - Exposes setPressureField() — inert null-check hook for future pressure system
 *
 * IMPORTANT: grid.clear() takes (x, y) coordinates, NOT a flat index.
 *   Always compute x = i % width, y = Math.floor(i / width) before clearing.
 *
 * Pass structure each tick:
 *   Pass 1 — Fire/Plasma Tick (lifetime, O2 sustain, heat injection, pressure hook)
 *   Pass 2 — Ignition Check (flammable cells adjacent to fire/plasma or hot enough)
 *   Pass 3 — Smoke placeholder (no CO2 spawn yet — deferred to Phase 7.6)
 */

import { MAT_EMPTY, FLAG, COMBUSTION, PRESSURE } from '../utils/constants.js';

export class CombustionSystem {

  constructor() {
    this._pressureField = null;
  }

  setPressureField(pressureField) {
    this._pressureField = pressureField;
  }

  update(grid, registry) {
    const total = grid.width * grid.height;
    const W     = grid.width;

    // ── Pass 1: Fire / Plasma particle tick ─────────────────────────────────
    for (let i = 0; i < total; i++) {
      const mat = grid.material[i];
      if (mat === MAT_EMPTY) continue;

      const def = registry.get(mat);
      if (!def) continue;

      const isFire   = def.isFireParticle   === true;
      const isPlasma = def.isPlasmaParticle === true;
      if (!isFire && !isPlasma) continue;

      // Compute coords FIRST — grid.clear(x,y) needs these, NOT the flat index i
      const x = i % W;
      const y = Math.floor(i / W);

      // Decrement lifetime (stored in velocityX)
      grid.velocityX[i]--;

      // Check for adjacent O2 — sustain and possibly consume
      const neighbours = grid.cardinalNeighbours(x, y);
      for (const nb of neighbours) {
        if (nb.mat === MAT_EMPTY) continue;
        const nbDef = registry.get(nb.mat);
        if (!nbDef) continue;
        if (nbDef.key === 'O2') {
          grid.velocityX[i] += COMBUSTION.O2_SUSTAIN_BONUS;
          if (Math.random() < COMBUSTION.O2_CONSUME_CHANCE) {
            grid.clear(nb.x, nb.y);
          }
          break;
        }
      }

      const lifetime = grid.velocityX[i];

      // Probabilistic ember burnout — chance ramps from 0% at 30 ticks to
      // ~18% per tick at 0 ticks, staggering fire death for organic fade-out
      if (lifetime <= 30 && !isPlasma) {
        const burnoutChance = ((30 - lifetime) / 30) * 0.18;
        if (Math.random() < burnoutChance) {
          grid.clear(x, y);
          continue;
        }
      }

      // Lifetime exhausted
      if (lifetime <= 0) {
        if (isPlasma) {
          const fireDef = registry.getByKey('FIRE');
          if (fireDef) {
            const transitionTemp     = fireDef.spawnTemp * (0.6 + Math.random() * 0.6);   // 60–120% of spawnTemp
            const transitionLifetime = Math.floor(fireDef.fireLifetime * (0.4 + Math.random() * 0.9)); // 40–130% of lifetime
            grid.set(x, y, fireDef.id, fireDef.defaultState, transitionTemp, 1.0);
            grid.velocityX[i] = transitionLifetime;
          } else {
            grid.clear(x, y);
          }
        } else {
          grid.clear(x, y);
        }
        continue;
      }

      // Inject heat into cardinal neighbours
      const heatOut = isPlasma
        ? COMBUSTION.PLASMA_HEAT_RADIUS_OUTPUT
        : COMBUSTION.FIRE_HEAT_RADIUS_OUTPUT;

      for (const nb of neighbours) {
        if (nb.mat === MAT_EMPTY) continue;
        grid.temperature[nb.i] += heatOut;
      }
      const tempNoise   = (Math.random() - 0.5) * 250;   // ±125°C
      const baseTemp    = isPlasma ? COMBUSTION.PLASMA_SPAWN_TEMP : COMBUSTION.FIRE_SPAWN_TEMP;
      const clampedTemp = Math.max(isPlasma ? 1000 : 600, baseTemp + tempNoise);
      grid.temperature[i] = clampedTemp;

      // Pressure field injection (inert until Phase 8+ wires it)
      if (this._pressureField) {
        const px = Math.floor(x / PRESSURE.GRID_SCALE);
        const py = Math.floor(y / PRESSURE.GRID_SCALE);
        this._pressureField.inject(
          px, py,
          isPlasma ? PRESSURE.PLASMA_INJECTION_PER_TICK : PRESSURE.FIRE_INJECTION_PER_TICK
        );
      }

      grid.flags[i] |= FLAG.BURNING;
    }

    // ── Pass 2: Ignition check ───────────────────────────────────────────────
    for (let i = 0; i < total; i++) {
      const mat = grid.material[i];
      if (mat === MAT_EMPTY) continue;
      if (grid.flags[i] & FLAG.BURNING) continue;

      const def = registry.get(mat);
      if (!def?.flammable) continue;

      const cellTemp = grid.temperature[i];

      // Cell already burning — tick down its burn countdown
      if (grid.velocityY[i] > 0) {
        grid.velocityY[i]--;

        if (grid.velocityY[i] <= 0) {
          const cx = i % W;
          const cy = Math.floor(i / W);
          if (def.burnProduct) {
            const productDef = registry.getByKey(def.burnProduct);
            if (productDef) {
              grid.set(cx, cy, productDef.id, productDef.defaultState, productDef.spawnTemp, 1.0);
            } else {
              grid.clear(cx, cy);
            }
          } else {
            grid.clear(cx, cy);
          }
        }
        continue;
      }

      if (cellTemp < def.combustionTemp) continue;

      const x = i % W;
      const y = Math.floor(i / W);
      const neighbours = grid.cardinalNeighbours(x, y);

      let hasFireSource = false;
      for (const nb of neighbours) {
        if (nb.mat === MAT_EMPTY) continue;
        const nbDef = registry.get(nb.mat);
        if (!nbDef) continue;
        if (nbDef.isFireParticle || nbDef.isPlasmaParticle || (grid.flags[nb.i] & FLAG.BURNING)) {
          hasFireSource = true;
          break;
        }
      }

      const selfIgnite = cellTemp >= def.combustionTemp + 50;
      if (!hasFireSource && !selfIgnite) continue;

      if (Math.random() > COMBUSTION.IGNITION_SPREAD_CHANCE) continue;

      grid.velocityY[i] = def.burnDuration ?? 100;
      grid.flags[i] |= FLAG.BURNING;

      const spawnKey = cellTemp >= 1200 ? 'PLASMA' : 'FIRE';
      const spawnDef = registry.getByKey(spawnKey);
      if (spawnDef) {
        const fireY = y - 1;
        if (grid.inBounds(x, fireY) && grid.isEmpty(x, fireY)) {
          grid.set(x, fireY, spawnDef.id, spawnDef.defaultState, spawnDef.spawnTemp, 1.0);
          grid.velocityX[grid.index(x, fireY)] = spawnDef.fireLifetime;
        }
      }
    }

    // ── Pass 3: Smoke / CO2 spawn ────────────────────────────────────────────
    // Placeholder — deferred to Phase 7.6 (requires DissolveSystem).
  }
}
