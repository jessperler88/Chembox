/**
 * Caimen Chembox — systems/PressureSystem.js  (Phase 7.9.1)
 *
 * Simulates air pressure, wind, and vortex dynamics using the low-resolution
 * AirGrid (75×50 cells). Registered last in the system chain.
 *
 * Four-pass update structure:
 *
 *   Pass 1 — _passBuildSolidMask
 *     Marks any air cell that overlaps a solid-state particle as a rigid
 *     reflector. Solid cells block wave propagation, creating realistic
 *     pressure shadows and reflections off walls.
 *
 *   Pass 2 — _passWave
 *     True 2D finite-difference wave equation (replaces old Gauss-Seidel):
 *       p_new = p + (p - p_prev)(1 - damp) + c²·(pL+pR+pU+pD - 4p)
 *     Solid cells reflect waves (Neumann boundary). Grid edges reflect too.
 *     A pre-allocated scratch buffer (_waveScratch) avoids per-tick allocation.
 *
 *   Pass 3 — _passVelocityCoupling
 *     Central-difference pressure gradient → velocity.
 *     Velocity is damped each tick (PRESSURE.VELOCITY_DAMP).
 *
 *   Pass 4 — _passVorticityConfinement
 *     Computes curl of the velocity field (vorticity = dVy/dx - dVx/dy).
 *     Applies a tangential "confinement" force proportional to the gradient of
 *     |vorticity|, directed perpendicular to that gradient and in the sign
 *     direction of the local vorticity. This preserves swirling vortex
 *     structures that would otherwise diffuse away in a few ticks.
 *
 *   Pass 5 — _passParticleNudge
 *     Reads air velocity and nudges ALL particle states (gas, liquid, solid).
 *     Force is scaled by material density — lighter particles move in weaker
 *     winds; heavy solids only move in blast-strength events.
 *     Fire/plasma are immune (they create the pressure, not receive it).
 *
 * Architecture:
 *   - Conforms to the system contract: implements update(grid, registry).
 *   - Takes an AirGrid reference in the constructor.
 *   - No imports from /ui, /render, or other /systems files.
 *   - IMPORTANT: grid.clear() takes (x, y) — never a flat index.
 */

import { MAT_EMPTY, STATE, FLAG, PRESSURE, PARTICLE_MOMENTUM, WALL_MATERIAL } from '../utils/constants.js';

export class PressureSystem {

  /**
   * @param {import('../core/AirGrid.js').AirGrid} airGrid
   */
  constructor(airGrid) {
    this._air = airGrid;

    // Pre-allocate wave scratch buffer — reused every tick to avoid GC pressure.
    this._waveScratch = new Float32Array(airGrid.width * airGrid.height);

    // Alternate scan direction in nudge pass each tick to prevent left-bias.
    this._nudgeFlip = false;

    // Per-tick directional lock buffers (particle grid size, lazy-allocated).
    // Stores the first nudge direction applied to each gas cell this tick:
    // -1, 0, or +1 per axis. A trough arriving after the crest cannot reverse
    // a particle that already moved — it is blocked if its velocity opposes the
    // stored direction. Cleared at the start of every nudge pass.
    this._nudgeDirX = null;
    this._nudgeDirY = null;
  }

  // ── System contract ─────────────────────────────────────────────────────────

  update(grid, registry) {
    // Initialise directional lock buffers here so both momentum and nudge
    // passes share the same per-tick lock state.
    const size = grid.width * grid.height;
    if (!this._nudgeDirX || this._nudgeDirX.length !== size) {
      this._nudgeDirX = new Int8Array(size);
      this._nudgeDirY = new Int8Array(size);
    } else {
      this._nudgeDirX.fill(0);
      this._nudgeDirY.fill(0);
    }

    this._passBuildSolidMask(grid);
    this._passWave();
    this._passWallStress(grid, registry);        // phase 9.7.4 — reads waveEnergy, shatters/deforms wall tiles
    this._passVelocityCoupling();
    this._passVorticityConfinement();
    this._passParticleMomentum(grid, registry);   // coast on stored momentum
    this._passParticleNudge(grid, registry);       // inject new momentum from wave
    this._nudgeFlip = !this._nudgeFlip;
  }

  // ── Pass 1: Build solid mask ────────────────────────────────────────────────

  /**
   * For each air cell, check whether ANY overlapping particle cell is a
   * solid-state material. If so, mark the air cell as solid so the wave
   * equation treats it as a rigid reflector.
   *
   * Each air cell covers (GRID_SCALE × GRID_SCALE) particle cells.
   * We do a quick majority-vote: if more than half the covered cells are
   * solid, the air cell is solid. This avoids single-pixel gaps killing waves.
   */
  _passBuildSolidMask(grid) {
    const air   = this._air;
    const scale = air.scale;
    const W     = air.width;
    const H     = air.height;

    for (let ay = 0; ay < H; ay++) {
      for (let ax = 0; ax < W; ax++) {
        const ai  = air.index(ax, ay);
        let solidCount = 0;
        let total      = 0;

        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const px = ax * scale + dx;
            const py = ay * scale + dy;
            if (!grid.inBounds(px, py)) continue;
            total++;
            const gi = grid.index(px, py);
            if (grid.material[gi] !== MAT_EMPTY && grid.state[gi] === STATE.SOLID) {
              solidCount++;
            }
          }
        }

        // Majority vote: only mark solid if > half covered cells are solid.
        air.solid[ai] = (total > 0 && solidCount > total * 0.5) ? 1 : 0;
      }
    }
  }

  // ── Pass 2: Wave equation ───────────────────────────────────────────────────

  /**
   * 2D finite-difference wave propagation:
   *
   *   p_new[i] = p[i] + (p[i] - p_prev[i]) * (1 - damp) + c² * Laplacian
   *
   * Where:
   *   Laplacian = pL + pR + pU + pD - 4 * p[i]
   *
   * Boundary conditions:
   *   - Grid edges: ABSORBING — substitute 0 for out-of-bounds neighbours.
   *     This lets wave energy drain at the canvas boundary rather than
   *     bouncing back. Neumann (reflective) boundaries at all four walls
   *     allow wave energy to accumulate in corners indefinitely, creating
   *     standing-wave residuals that keep nudging gas particles forever.
   *   - Solid cell neighbours: REFLECTIVE (Neumann) — substitute p[i].
   *     Walls and solid particles still reflect waves correctly.
   *
   * Results are written into _waveScratch, then swapped:
   *   prevPressure ← current pressure
   *   pressure     ← _waveScratch
   */
  _passWave() {
    const air   = this._air;
    const W     = air.width;
    const H     = air.height;
    const c2    = PRESSURE.WAVE_SPEED_SQ;   // 0.25
    const damp  = PRESSURE.WAVE_DAMPING;    // 0.025
    const pMin  = PRESSURE.MIN;
    const pMax  = PRESSURE.MAX;

    const cur   = air.pressure;
    const prev  = air.prevPressure;
    const next  = this._waveScratch;

    for (let ay = 0; ay < H; ay++) {
      for (let ax = 0; ax < W; ax++) {
        const i = air.index(ax, ay);

        // Solid cells don't propagate waves — hold at 0.
        if (air.solid[i]) {
          next[i] = 0;
          continue;
        }

        const p     = cur[i];
        const pPrev = prev[i];

        // Neighbour sampling:
        //   Grid edge  → 0  (absorbing: wave energy drains at canvas boundary)
        //   Solid cell → p  (Neumann reflective: walls bounce waves)
        const pL = ax > 0   ? (air.solid[air.index(ax-1, ay)] ? p : cur[air.index(ax-1, ay)]) : 0;
        const pR = ax < W-1 ? (air.solid[air.index(ax+1, ay)] ? p : cur[air.index(ax+1, ay)]) : 0;
        const pU = ay > 0   ? (air.solid[air.index(ax, ay-1)] ? p : cur[air.index(ax, ay-1)]) : 0;
        const pD = ay < H-1 ? (air.solid[air.index(ax, ay+1)] ? p : cur[air.index(ax, ay+1)]) : 0;

        const laplacian = pL + pR + pU + pD - 4 * p;
        const vel       = p - pPrev;   // first-difference "velocity" of wave

        // Two independent decay mechanisms:
        //   1. vel * (1 - damp)  — bleeds wave kinetic energy (rate of change)
        //   2. * WAVE_AMPLITUDE_DECAY — multiplicative amplitude bleed so
        //      standing waves (vel ≈ 0) also decay toward zero each tick.
        let pNew = (p + vel * (1 - damp) + c2 * laplacian) * PRESSURE.WAVE_AMPLITUDE_DECAY;

        if (pNew > pMax) pNew = pMax;
        if (pNew < pMin) pNew = pMin;

        // Minimal float-precision dust guard only — absorbing BCs handle residuals.
        if (Math.abs(pNew) < 0.01) pNew = 0;

        next[i] = pNew;
      }
    }

    // Simple buffer swap — absorbing BCs prevent residual accumulation,
    // so no epsilon-snap pass on prevPressure is required.
    air.prevPressure.set(cur);
    air.pressure.set(next);

    // ── Wave energy EMA (phase 9.7.4) ──────────────────────────────────────
    // Track a per-cell exponential moving average of pressure² so that
    // _passWallStress and the HUD hover have a smooth, persistent intensity
    // signal rather than instantaneous signed pressure.
    const energyDecay = WALL_MATERIAL.ENERGY_EMA_DECAY;
    const oneMinusDecay = 1 - energyDecay;
    for (let i = 0, n = air.size; i < n; i++) {
      const p = air.pressure[i];
      air.waveEnergy[i] = energyDecay * air.waveEnergy[i] + oneMinusDecay * (p * p);
    }
  }

  // ── Pass 3: Pressure gradient → velocity ───────────────────────────────────

  /**
   * Central-difference gradient of the pressure field drives wind velocity.
   * Air flows from high pressure to low (negative gradient = flow direction).
   */
  _passVelocityCoupling() {
    const air    = this._air;
    const W      = air.width;
    const H      = air.height;
    const couple = PRESSURE.VELOCITY_COUPLING;   // 0.30
    const damp   = PRESSURE.VELOCITY_DAMP;       // 0.97

    for (let ay = 0; ay < H; ay++) {
      for (let ax = 0; ax < W; ax++) {
        const i = air.index(ax, ay);

        if (air.solid[i]) {
          air.velocityX[i] = 0;
          air.velocityY[i] = 0;
          continue;
        }

        // Absorbing boundary at grid edges (substitute 0) — matches _passWave.
        // Reflective edges here would re-introduce the same standing-wave residuals.
        const pLeft  = ax > 0   ? air.pressure[air.index(ax-1, ay)] : 0;
        const pRight = ax < W-1 ? air.pressure[air.index(ax+1, ay)] : 0;
        const pUp    = ay > 0   ? air.pressure[air.index(ax, ay-1)] : 0;
        const pDown  = ay < H-1 ? air.pressure[air.index(ax, ay+1)] : 0;

        const gradX = pRight - pLeft;
        const gradY = pDown  - pUp;

        air.velocityX[i] = (air.velocityX[i] - gradX * couple) * damp;
        air.velocityY[i] = (air.velocityY[i] - gradY * couple) * damp;
        // Note: VEL_EPSILON zeroing is applied after _passVorticityConfinement
        // (Step C), not here — confinement runs after this pass and can re-inject
        // velocity, so snapping here would be undone before nudge reads the field.
      }
    }
  }

  // ── Pass 4: Vorticity confinement ──────────────────────────────────────────

  /**
   * Computes the curl (vorticity) of the velocity field and applies a
   * confinement force to preserve swirling structures.
   *
   * Vorticity (ω) at cell (ax, ay):
   *   ω = (Vy[right] - Vy[left]) / 2 - (Vx[down] - Vx[up]) / 2
   *
   * Confinement force:
   *   1. Compute |ω| at every cell.
   *   2. Compute the gradient of |ω|: ∇|ω| = (η_x, η_y).
   *   3. Normalize: n = ∇|ω| / |∇|ω||
   *   4. Apply force perpendicular to n (cross product with ω direction):
   *        Fx += ε * ω * n_y
   *        Fy -= ε * ω * n_x
   *   This tangential force pulls fluid back into the core of a vortex,
   *   counteracting the numerical dissipation that would otherwise kill swirls.
   *
   * Also stores the raw vorticity in air.vorticity[] for external reads
   * (e.g. renderer visualisation, future particle spin effects).
   */
  _passVorticityConfinement() {
    const air = this._air;
    const W   = air.width;
    const H   = air.height;
    const eps = PRESSURE.VORTEX_STRENGTH;   // 0.12

    // Step A — compute vorticity at every cell
    for (let ay = 0; ay < H; ay++) {
      for (let ax = 0; ax < W; ax++) {
        const i = air.index(ax, ay);
        if (air.solid[i]) { air.vorticity[i] = 0; continue; }

        const vyL = ax > 0     ? air.velocityY[air.index(ax-1, ay)] : air.velocityY[i];
        const vyR = ax < W-1   ? air.velocityY[air.index(ax+1, ay)] : air.velocityY[i];
        const vxU = ay > 0     ? air.velocityX[air.index(ax, ay-1)] : air.velocityX[i];
        const vxD = ay < H-1   ? air.velocityX[air.index(ax, ay+1)] : air.velocityX[i];

        // curl = dVy/dx - dVx/dy  (half-step central difference)
        air.vorticity[i] = 0.5 * (vyR - vyL) - 0.5 * (vxD - vxU);
      }
    }

    // Step B — apply confinement force using |ω| gradient
    for (let ay = 0; ay < H; ay++) {
      for (let ax = 0; ax < W; ax++) {
        const i = air.index(ax, ay);
        if (air.solid[i]) continue;

        const w = air.vorticity[i];

        // Gradient of |vorticity|
        const wL = ax > 0     ? Math.abs(air.vorticity[air.index(ax-1, ay)]) : Math.abs(w);
        const wR = ax < W-1   ? Math.abs(air.vorticity[air.index(ax+1, ay)]) : Math.abs(w);
        const wU = ay > 0     ? Math.abs(air.vorticity[air.index(ax, ay-1)]) : Math.abs(w);
        const wD = ay < H-1   ? Math.abs(air.vorticity[air.index(ax, ay+1)]) : Math.abs(w);

        let nx = 0.5 * (wR - wL);
        let ny = 0.5 * (wD - wU);

        const nMag = Math.sqrt(nx * nx + ny * ny);
        if (nMag < 1e-5) continue;   // no meaningful gradient — skip

        // Normalise
        nx /= nMag;
        ny /= nMag;

        // Confinement force is perpendicular to n, scaled by ω
        // F = ε × ω × (ny, -nx)  — rotates the gradient 90°
        air.velocityX[i] += eps * w *  ny;
        air.velocityY[i] += eps * w * -nx;
      }
    }

    // Step C — final velocity cleanup AFTER confinement has added its force.
    //
    // CRITICAL: VEL_EPSILON in _passVelocityCoupling runs BEFORE confinement,
    // so confinement can re-inject velocity into cells that were just zeroed,
    // creating a self-sustaining spin loop that persists with zero pressure.
    // Applying damp + epsilon here breaks that loop: if there is no meaningful
    // pressure driving the field, confinement-added velocity decays each tick
    // rather than accumulating indefinitely.
    const damp      = PRESSURE.VELOCITY_DAMP;
    const VEL_EPSILON = 0.02;
    for (let i = 0; i < air.velocityX.length; i++) {
      if (air.solid[i]) continue;
      air.velocityX[i] *= damp;
      air.velocityY[i] *= damp;
      if (Math.abs(air.velocityX[i]) < VEL_EPSILON) air.velocityX[i] = 0;
      if (Math.abs(air.velocityY[i]) < VEL_EPSILON) air.velocityY[i] = 0;
    }
  }

  // ── Pass 5: Particle momentum decay and carry ─────────────────────────────

  /**
   * Each particle carries momentum injected by _passParticleNudge when the
   * pressure wave hit it. This pass applies that stored momentum to move the
   * particle by one cell (same swap logic as nudge), then decays the momentum
   * by a state-specific factor each tick.
   *
   * This gives particles inertia: after the wave front passes and air velocity
   * drops to zero, particles coast for several ticks before stopping, rather
   * than halting the instant the wave dissipates.
   *
   * Decay rates (per tick):
   *   Gas    0.90 — light, stays in motion longest
   *   Liquid 0.80 — viscous, dissipates faster
   *   Solid  0.65 — heavy, loses momentum quickly
   *
   * The directional lock (shared with _passParticleNudge) prevents a momentum
   * move from being reversed by a trough in the same tick.
   *
   * Fire/plasma are immune — same rule as nudge.
   */
  _passParticleMomentum(grid, registry) {
    const air = this._air;
    const W   = grid.width;
    const H   = grid.height;

    const MOM = PARTICLE_MOMENTUM;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = grid.index(x, y);

        if (grid.material[i] === MAT_EMPTY) continue;

        const mx = grid.momentumX[i];
        const my = grid.momentumY[i];
        const mag = Math.sqrt(mx * mx + my * my);

        if (mag < MOM.THRESHOLD) {
          grid.momentumX[i] = 0;
          grid.momentumY[i] = 0;
          continue;
        }

        const def = registry.get(grid.material[i]);
        if (def?.isFireParticle || def?.isPlasmaParticle) continue;

        const cellState = grid.state[i];
        if (cellState === STATE.DISSOLVED) continue;

        // ── Per-state base decay ───────────────────────────────────────────
        let decayX, decayY;
        if      (cellState === STATE.GAS)    { decayX = MOM.DECAY_GAS;    decayY = MOM.DECAY_GAS;    }
        else if (cellState === STATE.LIQUID) { decayX = MOM.DECAY_LIQUID; decayY = MOM.DECAY_LIQUID; }
        else                                 { decayX = MOM.DECAY_SOLID;  decayY = MOM.DECAY_SOLID;  }

        // ── Gas density coast scaling — X axis only ────────────────────────
        // Light gases (H₂, O₂) shed horizontal momentum faster, returning to
        // buoyancy-driven behaviour. Y axis is intentionally excluded so the
        // gas Y asymmetry stays clean — density scaling must not dilute it.
        if (cellState === STATE.GAS) {
          const density  = Math.max(0.00001, def?.density ?? MOM.GAS_DENSITY_REF);
          const lightFac = Math.max(0, 1.0 - Math.min(1.0, density / MOM.GAS_DENSITY_REF));
          if (lightFac > 0) {
            const extraLoss = (1.0 - decayX) * lightFac * MOM.DENSITY_EXTRA_LOSS;
            decayX = Math.max(0.55, decayX - extraLoss);
            // decayY intentionally unchanged — Y asymmetry must remain readable
          }
        }

        // Apply X decay
        grid.momentumX[i] *= decayX;

        // ── Y-axis asymmetric decay ────────────────────────────────────────
        // Gas uses its own stronger pair — buoyancy corrects vertical blast
        // displacement fast in both directions (~0.21–0.26s), while horizontal
        // coasts ~2.23s. The ~10:1 ratio makes the flatten arc clearly visible.
        // Solid/liquid: gravity fights upward, assists downward.
        let gravityMult;
        if (cellState === STATE.GAS) {
          gravityMult = grid.momentumY[i] < 0
            ? MOM.GAS_Y_UPWARD_DECAY
            : MOM.GAS_Y_DOWNWARD_DECAY;
        } else {
          gravityMult = grid.momentumY[i] < 0
            ? MOM.Y_UPWARD_DECAY
            : MOM.Y_DOWNWARD_DECAY;
        }
        grid.momentumY[i] *= decayY * gravityMult;

        // Zero-snap both axes
        if (Math.abs(grid.momentumX[i]) < MOM.THRESHOLD * 0.5) grid.momentumX[i] = 0;
        if (Math.abs(grid.momentumY[i]) < MOM.THRESHOLD * 0.5) grid.momentumY[i] = 0;

        // ── Movement direction from post-decay momentum ────────────────────
        // IMPORTANT: read grid.momentumX/Y AFTER decay, not pre-decay mx/my.
        // Pre-decay values (mx/my) were used for the threshold check only.
        // Using post-decay ensures the gravity/buoyancy Y asymmetry takes
        // effect on this tick's movement — with pre-decay values the effect
        // was always one tick late, making it invisible against wander noise.
        const pdx = grid.momentumX[i];
        const pdy = grid.momentumY[i];
        if (pdx === 0 && pdy === 0) continue;   // fully zeroed by decay this tick

        let wanderX = pdx;
        let wanderY = pdy;
        if (MOM.WANDER_STRENGTH > 0) {
          const wander = (Math.random() - 0.5) * 2 * MOM.WANDER_STRENGTH;
          const cosW = Math.cos(wander);
          const sinW = Math.sin(wander);
          wanderX = pdx * cosW - pdy * sinW;
          wanderY = pdx * sinW + pdy * cosW;
        }
        const dx = wanderX >  0.15 ? 1 : wanderX < -0.15 ? -1 : 0;
        const dy = wanderY >  0.15 ? 1 : wanderY < -0.15 ? -1 : 0;
        if (dx === 0 && dy === 0) continue;

        // Directional lock: skip if this tick's nudge already locked the opposite dir
        const lockedX = this._nudgeDirX[i];
        const lockedY = this._nudgeDirY[i];
        if (lockedX !== 0 && dx !== 0 && dx !== lockedX) continue;
        if (lockedY !== 0 && dy !== 0 && dy !== lockedY) continue;

        // Solids need a minimum momentum strength to actually move
        if (cellState === STATE.SOLID) {
          const density = Math.max(0.1, def?.density ?? 1.0);
          if (mag < PRESSURE.SOLID_NUDGE_THRESHOLD * density * 0.5) continue;
        }

        const nx = x + dx;
        const ny = y + dy;
        if (!grid.inBounds(nx, ny)) {
          // Hit a wall — kill momentum component perpendicular to wall
          if (dx !== 0) grid.momentumX[i] = 0;
          if (dy !== 0) grid.momentumY[i] = 0;
          continue;
        }

        let moved = false;
        if (grid.isEmpty(nx, ny)) {
          grid.swap(x, y, nx, ny);
          moved = true;
        } else if (cellState === STATE.LIQUID) {
          if (grid.state[grid.index(nx, ny)] === STATE.GAS) {
            grid.swap(x, y, nx, ny);
            moved = true;
          }
        }

        // Record direction in lock so nudge pass doesn't reverse it this tick
        if (moved) {
          const ni = grid.index(nx, ny);
          if (dx !== 0) this._nudgeDirX[ni] = dx;
          if (dy !== 0) this._nudgeDirY[ni] = dy;
        }
      }
    }
  }

  // ── Pass 5: Velocity → particle nudge (density-scaled, all states) ─────────

  /**
   * For every non-empty particle, sample the local air velocity and apply a
   * wind-driven nudge scaled by the particle's density.
   *
   * Density model:
   *   The effective velocity threshold for nudging is multiplied by
   *   (density / NUDGE_DENSITY_REF), so heavier materials need stronger wind
   *   to move, and lighter materials (H₂, smoke) are pushed easily.
   *
   *   maxChance also scales inversely: chance = min(cap, mag / (density * K))
   *   so a blast that scatters water effortlessly will barely shift concrete.
   *
   * State caps (applied ON TOP of density scaling):
   *   Gas    — NO FLAG.UPDATED guard. Gas must be nudgeable multiple times per
   *            tick so it can ride the wave crest across several cells (wave moves
   *            ~2 air cells/tick; particles move 1 cell/step — without multi-step
   *            gas falls behind the crest immediately). Instead, a per-tick
   *            directional lock prevents reversal: once a gas particle has been
   *            nudged in direction D this tick, opposing direction -D is blocked.
   *            This stops troughs from pulling particles back into trailing waves
   *            while still allowing the crest to carry them forward freely.
   *            Blast ignores the directional lock so shockwaves scatter freely.
   *   Liquid — density scaling; FLAG.UPDATED guard unless blast.
   *   Solid  — density scaling; FLAG.UPDATED guard unless blast;
   *            hard cap at SOLID_NUDGE_MAX_DENSITY (very dense solids are immovable).
   *
   * Fire/plasma immunity:
   *   Fire and plasma inject pressure — they must never be displaced by it.
   *
   * 8-directional movement:
   *   Both vx and vy contribute independently. Diagonal winds produce diagonal
   *   particle movement.
   */
  _passParticleNudge(grid, registry) {
    const air = this._air;
    const MOM = PARTICLE_MOMENTUM;

    const gasBase    = PRESSURE.GAS_NUDGE_THRESHOLD;
    const liqBase    = PRESSURE.LIQUID_NUDGE_THRESHOLD;
    const solidBase  = PRESSURE.SOLID_NUDGE_THRESHOLD;
    const solidMax   = PRESSURE.SOLID_NUDGE_MAX_DENSITY;
    const densRef    = PRESSURE.NUDGE_DENSITY_REF;   // 1.0

    const W = grid.width;
    const H = grid.height;

    // Alternate scan direction to prevent left-side directional bias
    const xStart = this._nudgeFlip ? W - 1 : 0;
    const xEnd   = this._nudgeFlip ? -1     : W;
    const xStep  = this._nudgeFlip ? -1     : 1;

    for (let y = 0; y < H; y++) {
      for (let x = xStart; x !== xEnd; x += xStep) {
        const i = grid.index(x, y);

        const matId = grid.material[i];
        if (matId === MAT_EMPTY) continue;

        const def = registry.get(matId);
        if (def?.isFireParticle || def?.isPlasmaParticle) continue;

        const cellState = grid.state[i];
        if (cellState === STATE.DISSOLVED) continue;

        // ── Sample air velocity ────────────────────────────────────────────
        const ax = air.toAirX(x);
        const ay = air.toAirY(y);
        if (!air.inBounds(ax, ay)) continue;

        const ai  = air.index(ax, ay);
        const vx  = air.velocityX[ai];
        const vy  = air.velocityY[ai];
        const mag = Math.sqrt(vx * vx + vy * vy);

        const BLAST_OVERRIDE_THRESHOLD = 3.0;
        const isBlast = mag >= BLAST_OVERRIDE_THRESHOLD;

        // ── Density scaling ────────────────────────────────────────────────
        const density   = Math.max(0.1, def?.density ?? 1.0);

        // fissionPressureSensitive materials (Plutonium) use a capped effective
        // density for nudge threshold calculations during blast shockwaves.
        // Pu has density 19.8 g/cm³ — without this, liquid Pu requires air
        // velocity > 15 to move, and solid Pu is doubly immune via isWallMaterial.
        // With the cap (2.0), fission blast shockwaves (mag >> 3.0) readily
        // scatter both molten and solid Pu, producing visible perturbation during
        // chain reactions.  Normal pressure waves (non-blast) still cannot move Pu.
        const isFPSens  = !!(def?.fissionPressureSensitive);
        const nudgeDens = (isFPSens && isBlast) ? Math.min(density, 2.0) : density;
        const densRatio = nudgeDens / densRef;

        // ── Per-state thresholds and caps ──────────────────────────────────
        let baseThreshold, maxChanceCap;

        if (cellState === STATE.GAS) {
          baseThreshold = gasBase;
          maxChanceCap  = isBlast ? 1.0 : 0.85;
          // Gas has no FLAG.UPDATED guard — it rides the wave crest across
          // multiple cells per tick. Directional lock (below) prevents troughs
          // from reversing particles that the crest already moved.

        } else if (cellState === STATE.LIQUID) {
          baseThreshold = liqBase;
          maxChanceCap  = isBlast ? 0.95 : 0.78;
          if (!isBlast && (grid.flags[i] & FLAG.UPDATED)) continue;

        } else if (cellState === STATE.SOLID) {
          baseThreshold = solidBase;
          maxChanceCap  = 0.55;
          if (!isBlast && (grid.flags[i] & FLAG.UPDATED)) continue;
          // fissionPressureSensitive materials (Pu) skip both the density cap
          // and wall-material immunity during blast shockwaves — they are
          // physically scattered by their own fission pressure waves.
          // Non-blast pressure (normal ambient wave) still cannot move them.
          if (isFPSens && isBlast) {
            maxChanceCap = 0.80;  // higher scatter chance than generic solids
          } else {
            if (!def || density > solidMax) continue;
            // Wall-class solids are immune to pressure nudge — they stay pinned.
            // Once melted (STATE.LIQUID) or shattered (different material ID),
            // the isWallMaterial flag is gone and nudge applies normally.
            if (def.isWallMaterial) continue;
          }

        } else {
          continue;
        }

        const effectiveThreshold = baseThreshold * densRatio;
        if (mag < effectiveThreshold) continue;

        // ── 8-directional step ─────────────────────────────────────────────
        const dx = vx >  0.15 ? 1 : vx < -0.15 ? -1 : 0;
        const dy = vy >  0.15 ? 1 : vy < -0.15 ? -1 : 0;
        if (dx === 0 && dy === 0) continue;

        // ── Directional lock for gas (non-blast only) ──────────────────────
        // If this gas cell was already nudged in a direction this tick and the
        // current velocity opposes it, skip — this is the trough trying to pull
        // the particle back after the crest already moved it forward.
        // Blast bypasses the lock so shockwaves scatter gas without restriction.
        if (cellState === STATE.GAS && !isBlast) {
          const lockedX = this._nudgeDirX[i];
          const lockedY = this._nudgeDirY[i];
          if (lockedX !== 0 && dx !== 0 && dx !== lockedX) continue;
          if (lockedY !== 0 && dy !== 0 && dy !== lockedY) continue;
        }

        // ── Issue 1 — Backpull gate (momentum direction protection) ────────
        // If the particle already has meaningful momentum (from a prior nudge
        // or coast), reject any nudge whose intended step direction opposes it.
        // This prevents the trailing wave trough from reversing particles that
        // the crest has already launched outward.
        // Blast shockwaves are exempt — they should scatter particles freely
        // regardless of prior momentum direction.
        if (!isBlast) {
          const pmx   = grid.momentumX[i];
          const pmy   = grid.momentumY[i];
          const pmMag = Math.sqrt(pmx * pmx + pmy * pmy);
          if (pmMag > MOM.BACKPULL_THRESHOLD) {
            // Dot product of intended step vs existing momentum direction
            const dot = dx * pmx + dy * pmy;
            if (dot < 0) continue;   // opposing force — trough cannot reverse this particle
          }
        }

        const nudgeChance = Math.min(maxChanceCap, mag / (densRatio * 2.0));
        if (Math.random() > nudgeChance) continue;

        const nx = x + dx;
        const ny = y + dy;
        if (!grid.inBounds(nx, ny)) continue;

        let moved = false;
        if (grid.isEmpty(nx, ny)) {
          grid.swap(x, y, nx, ny);
          moved = true;
        } else if (cellState === STATE.LIQUID) {
          if (grid.state[grid.index(nx, ny)] === STATE.GAS) {
            grid.swap(x, y, nx, ny);
            moved = true;
          }
        }

        if (moved) {
          const ni = grid.index(nx, ny);

          // Directional lock: record direction for all states (gas AND liquid/solid
          // need the lock so the momentum pass doesn't reverse them this tick).
          if (dx !== 0) this._nudgeDirX[ni] = dx;
          if (dy !== 0) this._nudgeDirY[ni] = dy;

          // Momentum injection: blend air velocity into particle momentum so it
          // coasts after the wave passes. Written to destination (particle moved).
          // Change A — apply angular spread proportional to particle density.
          // Denser particles tumble more; reference density (water, 1.0) gets
          // base spread only. Blast shockwaves halve the spread (tighter scatter).
          let injVx = vx;
          let injVy = vy;
          const SPREAD = PARTICLE_MOMENTUM.SPREAD_BASE;
          if (SPREAD > 0) {
            const density    = Math.max(0.1, def?.density ?? 1.0);
            const densRatio  = Math.min(PARTICLE_MOMENTUM.SPREAD_DENSITY_MAX,
                                        density / PRESSURE.NUDGE_DENSITY_REF);
            const halfSpread = SPREAD * densRatio;
            const angle      = (Math.random() - 0.5) * 2 * halfSpread;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            injVx = vx * cosA - vy * sinA;
            injVy = vx * sinA + vy * cosA;
          }

          const inj = PARTICLE_MOMENTUM.INJECTION;
          const cap = PARTICLE_MOMENTUM.MAX;
          grid.momentumX[ni] = Math.max(-cap, Math.min(cap,
            grid.momentumX[ni] * (1 - inj) + injVx * inj));
          grid.momentumY[ni] = Math.max(-cap, Math.min(cap,
            grid.momentumY[ni] * (1 - inj) + injVy * inj));
        }
      }
    }
  }

  // ── Pass 3.5: Wall stress (Phase 9.7.4) ────────────────────────────────────

  /**
   * Checks every wall-class SOLID tile against the local waveEnergy and
   * triggers shattering (brittle failure) or crushing (ductile deformation)
   * when the equivalent MPa exceeds the material's thresholds.
   *
   * Shattering (shatterStrengthMPa): converts to shatterProductKey fragments
   *   and sprays them into nearby empty cells.
   * Crushing (pressureResistanceMPa): converts to crushProductKey in place
   *   (no spray — material deforms rather than exploding).
   *
   * Both checks only fire if waveEnergy > PRESSURE.WALL_STRESS_MIN_ENERGY,
   * avoiding wasteful registry lookups on ambient micro-fluctuations.
   *
   * Run order: after _passWave (fresh waveEnergy) but before
   * _passVelocityCoupling (does not disturb momentum injection).
   *
   * @param {object} grid
   * @param {object} registry
   */
  _passWallStress(grid, registry) {
    const air    = this._air;
    const minE   = PRESSURE.WALL_STRESS_MIN_ENERGY;
    const pScale = WALL_MATERIAL.PRESSURE_TO_MPA;

    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const i = grid.index(x, y);

        // Only check occupied wall-class SOLIDs
        if (grid.material[i] === MAT_EMPTY) continue;
        if (grid.state[i] !== STATE.SOLID) continue;

        const def = registry.get(grid.material[i]);
        if (!def?.isWallMaterial) continue;

        // Sample local wave energy from the air grid
        const ax = air.toAirX(x);
        const ay = air.toAirY(y);
        if (!air.inBounds(ax, ay)) continue;

        const localEnergy = air.waveEnergy[air.index(ax, ay)];
        if (localEnergy < minE) continue;

        // Convert to MPa-equivalent (sqrt restores linear pressure scale)
        const simMPa = Math.sqrt(localEnergy) * pScale;

        // ── Shatter check (brittle tensile/impact failure) ─────────────────
        // Checked first — a material can only fail one way per tick.
        if (def.shatterStrengthMPa !== undefined && simMPa >= def.shatterStrengthMPa) {
          this._shatterWallCell(grid, registry, x, y, i, def);
          continue;
        }

        // ── Crush / deform check (compressive / ductile failure) ──────────
        if (def.pressureResistanceMPa !== undefined && simMPa >= def.pressureResistanceMPa) {
          this._crushWallCell(grid, registry, x, y, i, def);
        }
      }
    }
  }

  /**
   * Brittle shatter: convert the origin cell and nearby empty cells to
   * fragment material. Fragments have no isWallMaterial flag so they
   * immediately fall under gravity.
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} x
   * @param {number} y
   * @param {number} i   flat grid index of (x, y)
   * @param {object} def  material definition of the wall tile
   */
  _shatterWallCell(grid, registry, x, y, i, def) {
    const productKey = def.shatterProductKey;
    if (!productKey) { grid.clear(x, y); return; }

    const productDef = registry.getByKey(productKey);
    if (!productDef) { grid.clear(x, y); return; }

    // Convert the origin cell to a fragment in-place
    grid.material[i]      = productDef.id;
    grid.state[i]         = STATE.SOLID;
    // Inherit temperature; reset concentration and momentum
    grid.concentration[i] = 1.0;
    grid.momentumX[i]     = 0;
    grid.momentumY[i]     = 0;

    // Spray additional fragments outward into nearby empty cells
    const radius = WALL_MATERIAL.SHATTER_SPRAY_RADIUS;
    const dirs = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      [-1, -1], [1, -1], [-1, 1], [1, 1],
    ];

    for (const [dx, dy] of dirs) {
      if (Math.random() > 0.65) continue;  // ~35% chance per direction

      for (let r = 1; r <= radius; r++) {
        const nx = x + dx * r;
        const ny = y + dy * r;
        if (!grid.inBounds(nx, ny)) break;

        if (grid.isEmpty(nx, ny)) {
          const ni = grid.index(nx, ny);
          grid.material[ni]      = productDef.id;
          grid.state[ni]         = STATE.SOLID;
          grid.temperature[ni]   = grid.temperature[i];
          grid.concentration[ni] = 1.0;
          // Outward momentum so fragments scatter away from the blast
          grid.momentumX[ni]     = dx * 0.8 * Math.random();
          grid.momentumY[ni]     = dy * 0.8 * Math.random();
          break;  // one fragment per direction ray
        }
      }
    }
  }

  /**
   * Ductile/compressive crush: convert the origin cell to crushProductKey
   * in-place. No fragment spray — material deforms rather than explodes.
   * If no crushProductKey is defined, the cell is simply cleared.
   *
   * @param {object} grid
   * @param {object} registry
   * @param {number} x
   * @param {number} y
   * @param {number} i   flat grid index of (x, y)
   * @param {object} def  material definition of the wall tile
   */
  _crushWallCell(grid, registry, x, y, i, def) {
    const productKey = def.crushProductKey;
    if (!productKey) { grid.clear(x, y); return; }

    const productDef = registry.getByKey(productKey);
    if (!productDef) { grid.clear(x, y); return; }

    grid.material[i]  = productDef.id;
    grid.state[i]     = STATE.SOLID;
    grid.momentumX[i] = 0;
    grid.momentumY[i] = 0;
  }
}
