/**
 * Caimen Chembox — systems/NuclearSystem.js  (Phase 9.7.7 — tuning pass)
 *
 * Owns all nuclear physics tick logic.  Registered after PressureSystem
 * (always last in the system chain) so pressure field updates are complete
 * before nuclear events inject additional heat or pressure.
 *
 * Phase 9.7.5 — Foundation scaffold.  Three passes per tick:
 *
 *   Pass 1 — _passFluxDecay
 *     Applies EMA decay to both radiationFlux and neutronFlux every tick.
 *     This is the core "time passing" step — without a source, all flux
 *     fades to zero.  Analogous to WAVE_AMPLITUDE_DECAY in PressureSystem.
 *
 *   Pass 2 — _passRadiationHeat
 *     For every non-empty cell whose air-grid coordinate has radiationFlux
 *     above MIN_FLUX_THRESHOLD, deposits heat into the particle proportional
 *     to:  flux × RADIATION_TO_HEAT × def.radiationAbsorption
 *     Dense/heavy materials absorb more; light gases absorb very little.
 *     Clamped to TEMP.MAX.
 *
 *   Pass 3 — _passNeutronAbsorption
 *     Reduces neutronFlux at each air-grid cell based on the average
 *     absorption coefficient of particles overlapping that cell.  This gives
 *     materials physical shielding behaviour — a block of dense material
 *     reduces neutron flux more than an equal volume of water or air.
 *     Implemented as a single-pass scan over the particle grid; for each
 *     non-empty cell its material's neutronAbsorption (or the default) is
 *     accumulated into the corresponding air-grid cell and applied as an
 *     additional EMA-style decay step on neutronFlux.
 *
 * Passes 4+ (fission, breeding, fusion, black hole) are added in later phases.
 * All later passes will be added to the update() call chain here.
 *
 * Architecture notes:
 *   - NuclearSystem is the ONLY system that writes to NuclearGrid buffers.
 *   - NuclearSystem may ALSO write to grid.temperature[] (radiation heating)
 *     and — in later phases — to airGrid.pressure[] (fission blast).
 *     Direct writes to airGrid.pressure[] are acceptable because AirGrid is
 *     shared data, not owned by PressureSystem; the same pattern is used by
 *     CombustionSystem for fire pressure injection.
 *   - materialId mutation (transmutation) happens only in NuclearSystem._passBreeding
 *     (Phase 9.7.8) — the only place outside ReactionEngine that mutates
 *     grid.material[].  Documented here so future maintainers know to look
 *     for it explicitly.
 *   - Systems know nothing about each other.  NuclearSystem never imports
 *     PressureSystem, TemperatureSystem, etc.
 */

import { MAT_EMPTY, TEMP, NUCLEAR, PRESSURE, FLAG } from '../utils/constants.js';

// Neutron burst injected per spontaneous emission event (per air cell + 4 neighbours)
const SPONTANEOUS_NEUTRON_BURST = 1.0;

export class NuclearSystem {

  /**
   * @param {import('../core/NuclearGrid.js').NuclearGrid} nuclearGrid
   */
  constructor(nuclearGrid) {
    /** @type {import('../core/NuclearGrid.js').NuclearGrid} */
    this._nuc = nuclearGrid;

    /**
     * Optional AirGrid reference.  Used in later phases when fission blasts
     * inject pressure.  Wired via setAirGrid() from main.js after construction.
     * @type {import('../core/AirGrid.js').AirGrid|null}
     */
    this._airGrid = null;

    /**
     * Optional fission event callback.  Wired from main.js via setFissionCallback().
     * Called once per fission event at the grid coordinates of the fissioning cell,
     * immediately before the REACTED flag is set (step 5).  Used by EffectsLayer
     * to spawn the multi-stage detonation visual (Phase 9.7.7d).
     * @type {((x: number, y: number) => void) | null}
     */
    this._onFission = null;
  }

  /**
   * Wire in AirGrid so fission events (Phase 9.7.7+) can inject pressure.
   * Called from main.js alongside all other cross-system wiring.
   * @param {import('../core/AirGrid.js').AirGrid} airGrid
   */
  setAirGrid(airGrid) {
    this._airGrid = airGrid;
  }

  /**
   * Wire in a fission event callback, called once per fission trigger at the
   * (x, y) grid coordinates of the fissioning cell.  Used by EffectsLayer to
   * spawn the multi-stage detonation visual (Phase 9.7.7d).
   * Called from main.js after EffectsLayer is constructed.
   * @param {(x: number, y: number) => void} cb
   */
  setFissionCallback(cb) {
    this._onFission = cb;
  }

  // ── Main update ───────────────────────────────────────────────────────────

  /**
   * Run all nuclear passes for one tick.
   * Called by Engine.step() in system registration order (after PressureSystem).
   *
   * Pass order is load-bearing:
   *   1. Decay first — ensures EMA decay is applied before new emission is
   *      added this tick (future phases inject into the pre-decay field).
   *   2. Radiation heat — reads the freshly-decayed radiationFlux, so the
   *      heating reflects the smoothed value rather than a raw spike.
   *   3. Neutron absorption — further reduces neutronFlux based on material
   *      shielding; runs after decay so absorption is additive with EMA.
   *
   * @param {import('../core/Grid.js').Grid}                       grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  update(grid, registry) {
    this._passPassiveDecay(grid, registry);  // Phase 9.7.6 — inject flux from radioactive cells
    this._passNeutronParticles(grid, registry); // Phase 9.7.7 — ballistic free neutron particles
    this._passFission(grid, registry);       // Phase 9.7.7 — neutron-triggered fission events
    this._passFluxDecay();
    this._passRadiationHeat(grid, registry);
    this._passNeutronAbsorption(grid, registry);
    // Phase 9.7.8+: _passFertileAbsorption (transmutation)
    // Phase 9.7.9+: _passFusion
    // Phase 9.7.10+: _passEventHorizon
  }

  // ── Pass 2 (Phase 9.7.7): Ballistic free-neutron particles ──────────────

  /**
   * Move and age all free neutron particles (material: isNeutronParticle).
   *
   * Free neutrons are placed by the user as a direct trigger for fission.
   * They behave unlike any other material: fully ballistic (not gravity-
   * driven, not gas-diffused), moving NEUTRON_PARTICLE_SPEED cells per tick
   * in a straight line with a persistent direction stored in grid.velocityY[i].
   *
   * Per-tick behaviour for each neutron cell:
   *   1. Skip if already moved this tick (FLAG.UPDATED guard).
   *   2. Initialise lifetime (velocityX[i]) to NEUTRON_PARTICLE_LIFETIME and
   *      pick a random direction (velocityY[i] = 0–7 index) on first encounter.
   *   3. Inject NEUTRON_PARTICLE_FLUX neutron flux at current air position.
   *   4. Decrement lifetime; if ≤ 0 clear the cell and continue.
   *   5. Move up to NEUTRON_PARTICLE_SPEED cells in stored direction:
   *        - Empty cell → swap (move particle, inject half-strength flux
   *          along path, mark both cells FLAG.UPDATED).
   *        - Out-of-bounds → reverse direction (bounce off edge), stop step loop.
   *        - Non-empty, non-neutron cell → scatter (random new direction), stop.
   *          Flux is injected AT the blocker's air cell regardless — the neutron
   *          transfers energy on impact before rebounding.
   *
   * Directions (velocityY index):
   *   0=E  1=W  2=S  3=N  4=SE  5=SW  6=NE  7=NW
   *
   * Architecture note:
   *   grid.velocityX[i] — lifetime counter (float).  Free for all isNeutronParticle
   *     cells because they are GAS-state and never wall-material, so CombustionSystem
   *     (which uses velocityX for fire lifetime) and GravitySystem both skip them.
   *   grid.velocityY[i] — direction index (float, treated as integer 0–7).
   *   This pass runs BEFORE _passFission so the neutron flux injected here is
   *   available to the fission threshold check in the same tick.
   *
   * @param {import('../core/Grid.js').Grid} grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  _passNeutronParticles(grid, registry) {
    const nuc      = this._nuc;
    const w        = grid.width;
    const h        = grid.height;
    const lifetime = NUCLEAR.NEUTRON_PARTICLE_LIFETIME;
    const speed    = NUCLEAR.NEUTRON_PARTICLE_SPEED;
    const flux     = NUCLEAR.NEUTRON_PARTICLE_FLUX;

    // 8-directional offsets: E W S N SE SW NE NW
    const DIRS = [
      [ 1,  0], [-1,  0], [ 0,  1], [ 0, -1],
      [ 1,  1], [-1,  1], [ 1, -1], [-1, -1],
    ];
    const OPPOSITE = [1, 0, 3, 2, 7, 6, 5, 4]; // index of reverse direction

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grid.material[i] === MAT_EMPTY) continue;
        if (grid.flags[i] & FLAG.UPDATED) continue; // already moved this tick

        const def = registry.get(grid.material[i]);
        if (!def?.isNeutronParticle) continue;

        // ── Initialise on first tick after placement ────────────────────
        if (grid.velocityX[i] <= 0) {
          grid.velocityX[i] = lifetime;
          grid.velocityY[i] = Math.floor(Math.random() * 8);
        }

        // ── Inject flux at current position ────────────────────────────
        const ax = nuc.toNucX(x);
        const ay = nuc.toNucY(y);
        if (nuc.inBounds(ax, ay)) {
          nuc.injectNeutrons(ax, ay, flux);
        }

        // ── Age the particle ────────────────────────────────────────────
        grid.velocityX[i]--;
        if (grid.velocityX[i] <= 0) {
          grid.clear(x, y);
          continue;
        }

        // ── Ballistic movement ──────────────────────────────────────────
        let dirIdx = Math.round(grid.velocityY[i]) % 8;
        const [dx, dy] = DIRS[dirIdx];
        let curX = x, curY = y;

        for (let step = 0; step < speed; step++) {
          const nx = curX + dx;
          const ny = curY + dy;

          if (!grid.inBounds(nx, ny)) {
            // Bounce off grid edge — reverse direction and stay put
            dirIdx = OPPOSITE[dirIdx];
            grid.velocityY[curY * w + curX] = dirIdx;
            break;
          }

          const ni = ny * w + nx;
          const targetMat = grid.material[ni];

          // Inject flux at each cell along the path (half strength)
          const nax = nuc.toNucX(nx);
          const nay = nuc.toNucY(ny);
          if (nuc.inBounds(nax, nay)) {
            nuc.injectNeutrons(nax, nay, flux * 0.5);
          }

          if (targetMat === MAT_EMPTY) {
            // Move into empty cell
            grid.swap(curX, curY, nx, ny);
            curX = nx;
            curY = ny;
          } else {
            // Hit a solid/liquid/other particle — scatter to random direction
            // Flux was already injected above at the blocker's location.
            dirIdx = Math.floor(Math.random() * 8);
            // velocityY now lives at (curX, curY) because swap moved it there.
            grid.velocityY[curY * w + curX] = dirIdx;
            break;
          }
        }
      }
    }
  }

  // ── Pass 3 (Phase 9.7.7): Neutron-triggered fission ──────────────────────

  /**
   * Check every `isFissile` cell for sufficient neutron flux.
   * neutronFlux at the cell's air coordinate meets or exceeds the material's
   * `fissionNeutronThreshold`, a fission event fires:
   *
   *   1. Heat spike    — add def.fissionHeatRelease to the cell's temperature.
   *                      Clamped to TEMP.MAX.  This is deliberately instantaneous
   *                      rather than gradual — fission is an energy release event,
   *                      not a slow warm-up.
   *
   *   2. Pressure blast — inject a Gaussian pressure dome into AirGrid centred
   *                      on the fission cell.  Peak = FISSION_BLAST_AMOUNT at
   *                      the epicentre, falling off with e^(-dist²).  Capped at
   *                      PRESSURE.MAX so the pressure field stays bounded.
   *                      Only fires if this._airGrid is wired (pre-wired in
   *                      main.js at Phase 9.7.5).
   *
   *   3. Radiation burst — inject def.fissionRadiationBurst into the NuclearGrid
   *                      at every air cell within FISSION_RADIATION_RADIUS.
   *                      Uses linear distance falloff (1 - dist/radius) so the
   *                      burst is strongest at the source and fades to zero at
   *                      the edge.  Gamma rays travel further than the blast wave.
   *
   *   4. Neutron multiplication — inject FISSION_NEUTRON_BURST × def.fissionNeutronMultiplier
   *                      into the source air cell and its 4 cardinal neighbours.
   *                      The injected neutrons propagate through the existing
   *                      neutronFlux EMA and will trigger neighbouring fissile
   *                      cells next tick — this is how chain reactions self-sustain.
   *
   *   5. FLAG guard     — set FLAG.REACTED on the particle cell.  The pass checks
   *                      this flag before processing each cell, preventing a single
   *                      cell from fissioning more than once per tick even if it maps
   *                      to the same air cell as another fissile particle.
   *
   * Pass ordering note:
   *   _passFission runs AFTER _passPassiveDecay (so the spontaneous neutron bursts
   *   emitted this tick are visible to the fission check) and BEFORE _passFluxDecay
   *   (so fission-injected neutrons enter the EMA as this tick's source, not as
   *   decayed residuals).  This is the correct physical order: emission → reaction
   *   → decay.
   *
   * Chain reaction dynamics:
   *   A single Pu cell emits spontaneous neutrons at rate 0.005/tick.  On average
   *   one burst fires every 200 ticks (~3 seconds at 60 ticks/s).  That burst
   *   injects ~1.0 neutron flux units.  fissionNeutronThreshold is 5.0, so a
   *   single spontaneous burst will NOT trigger fission alone.  Fission requires
   *   neutron ACCUMULATION — either from multiple nearby spontaneous bursts, from
   *   previous fission multiplication, or from a future neutron source tool.
   *   Once a cell does fission, it injects 2.5 × 20 = 50 neutron flux units into
   *   its neighbours — easily above the 5.0 threshold on the next tick.
   *   This creates a brief chain cascade that self-terminates because:
   *     (a) neutronFlux decays at 0.80/tick (half-life ~3 ticks)
   *     (b) FLAG.REACTED prevents per-tick double-fission
   *     (c) Pu's own neutronAbsorption of 0.05 slightly damps the field
   *
   * @param {import('../core/Grid.js').Grid}                       grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  _passFission(grid, registry) {
    const nuc        = this._nuc;
    const ag         = this._airGrid;
    const w          = grid.width;
    const h          = grid.height;
    const maxTemp    = TEMP.MAX;
    const maxPres    = PRESSURE.MAX;
    const blastR     = NUCLEAR.FISSION_BLAST_RADIUS;
    const blastAmt   = NUCLEAR.FISSION_BLAST_AMOUNT;
    const radR       = NUCLEAR.FISSION_RADIATION_RADIUS;
    const neutBurst  = NUCLEAR.FISSION_NEUTRON_BURST;
    const coolDecay  = NUCLEAR.FISSION_COOLDOWN_DECAY;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grid.material[i] === MAT_EMPTY) continue;
        if (grid.flags[i] & FLAG.REACTED) continue;  // already reacted this tick

        const def = registry.get(grid.material[i]);
        if (!def?.isFissile) continue;

        // ── Phase 9.7.7c: Per-cell cooldown ──────────────────────────────
        // grid.concentration[i] holds the cooldown counter (0 = ready, 1 = just fired).
        // Pu is insoluble so DissolveSystem never touches concentration[i].
        // This repurpose is documented in Architecture Rule note for _passFission.
        if (grid.concentration[i] > 0) {
          grid.concentration[i] = Math.max(0, grid.concentration[i] - coolDecay);
          continue;
        }

        const ax = nuc.toNucX(x);
        const ay = nuc.toNucY(y);
        if (!nuc.inBounds(ax, ay)) continue;

        const neutronFlux = nuc.neutronFlux[nuc.index(ax, ay)];
        const threshold   = def.fissionNeutronThreshold ?? 10.0;
        if (neutronFlux < threshold) continue;

        // ── Fission event ──────────────────────────────────────────────────

        // 1. Heat spike — instantaneous, clamped to TEMP.MAX
        const newTemp = grid.temperature[i] + (def.fissionHeatRelease ?? 1200);
        grid.temperature[i] = newTemp > maxTemp ? maxTemp : newTemp;

        // 2. Pressure blast — Gaussian dome in AirGrid
        //    Only fires if AirGrid is wired; gracefully skipped otherwise.
        if (ag) {
          for (let dy = -blastR; dy <= blastR; dy++) {
            for (let dx = -blastR; dx <= blastR; dx++) {
              const dist = Math.sqrt(dx * dx + dy * dy);
              if (dist > blastR) continue;
              const weight = Math.exp(-(dist * dist) / (blastR * blastR * 0.25));
              if (weight < 0.01) continue;
              const tai = ag.index(ax + dx, ay + dy);
              if (!ag.inBounds(ax + dx, ay + dy)) continue;
              const newPres = ag.pressure[tai] + blastAmt * weight;
              ag.pressure[tai] = newPres > maxPres ? maxPres : newPres;
            }
          }
        }

        // 3. Radiation burst — linear falloff over FISSION_RADIATION_RADIUS
        const radBurst = def.fissionRadiationBurst ?? 80.0;
        for (let dy = -radR; dy <= radR; dy++) {
          for (let dx = -radR; dx <= radR; dx++) {
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist > radR) continue;
            const weight = 1.0 - dist / radR;
            nuc.injectRadiation(ax + dx, ay + dy, radBurst * weight);
          }
        }

        // 4. Neutron multiplication
        const neutOut = neutBurst * (def.fissionNeutronMultiplier ?? 2.5);
        nuc.injectNeutrons(ax,     ay,     neutOut);
        nuc.injectNeutrons(ax + 1, ay,     neutOut * 0.5);
        nuc.injectNeutrons(ax - 1, ay,     neutOut * 0.5);
        nuc.injectNeutrons(ax,     ay + 1, neutOut * 0.5);
        nuc.injectNeutrons(ax,     ay - 1, neutOut * 0.5);

        // 4b. Fission event callback — notify EffectsLayer (Phase 9.7.7d).
        //     Fires at grid (x, y) so EffectsLayer can convert to canvas coords.
        //     Called before the REACTED flag so the callback sees the cell intact.
        if (this._onFission) this._onFission(x, y);

        // 5. FLAG guard — prevent double-fission this tick
        grid.flags[i] |= FLAG.REACTED;

        // 6. Phase 9.7.7c: Start cooldown + cell fate roll
        //    75% → Pu cell is destroyed in the explosion (clear)
        //    25% → transmute to DEPLETED_PU
        //    NOTE: This is a materialId mutation — one of the only two places
        //    in this file that writes to grid.material[] (alongside the planned
        //    _passFertileAbsorption in 9.7.8).  grid.clear() requires (x, y)
        //    coordinates, never a flat index — x and y are the loop variables.
        grid.concentration[i] = 1.0;  // arm cooldown regardless of fate
        if (Math.random() < 0.75) {
          grid.clear(x, y);
        } else {
          const deplDef = registry.getByKey('DEPLETED_PU');
          if (deplDef) {
            grid.material[i] = deplDef.id;
            grid.velocityX[i] = 1.0;  // reset activity to full for the depleted cell
            // Temperature is already spiked by fissionHeatRelease above — keep it.
          } else {
            grid.clear(x, y);  // fallback if material not registered
          }
        }
      }
    }
  }

  // ── Pass 1 (Phase 9.7.6): Passive radioactive emission ───────────────────

  /**
   * Inject radiation flux (and occasionally neutron flux) from all cells
   * whose material has `isRadioactive: true`.
   *
   * Called BEFORE _passFluxDecay so that this tick's emission enters the EMA
   * at full strength before the decay step smooths it down.  Emission is
   * conceptually "this tick's source", decay is "this tick's fade".
   *
   * For each non-empty radioactive particle cell:
   *   1. Heat — add def.decayHeatPerTick directly to grid.temperature[i],
   *      clamped to TEMP.MAX.  Models Pu's self-heating (decay energy
   *      deposited locally as thermal energy).
   *
   *   2. Radiation emission — inject def.radiationEmissionPerTick into the
   *      NuclearGrid at the cell's air coords, then inject half that amount
   *      into each of the 4 cardinal air-grid neighbours
   *      (PASSIVE_DECAY_SPREAD_FACTOR = 0.5).  The neighbour injections use
   *      NuclearGrid.injectRadiation() which is bounds-checked, so edge cells
   *      are safe without explicit guards here.
   *
   *   3. Spontaneous neutron emission — roll Math.random() against
   *      def.spontaneousNeutronRate (per tick probability).  On a hit, inject
   *      SPONTANEOUS_NEUTRON_BURST into the air cell and its 4 neighbours at
   *      half strength.  Thorium has spontaneousNeutronRate 0.0, so it never
   *      triggers this branch.
   *
   * @param {import('../core/Grid.js').Grid}                       grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  _passPassiveDecay(grid, registry) {
    const nuc      = this._nuc;
    const w        = grid.width;
    const h        = grid.height;
    const maxTemp  = TEMP.MAX;
    const spread   = NUCLEAR.PASSIVE_DECAY_SPREAD_FACTOR;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grid.material[i] === MAT_EMPTY) continue;

        const def = registry.get(grid.material[i]);
        if (!def?.isRadioactive) continue;

        // ── Activity factor — decays over time, stored in velocityX[i] ────
        // Wall materials never move so velocityX[i] is free for this purpose.
        // Initialise to 1.0 on first encounter (grid default is 0.0).
        // Per-material depletedActivityDecay overrides the global constant —
        // DEPLETED_PU (9.7.7c) uses 0.9995 for a faster fade than Pu's 0.9999.
        let activity = grid.velocityX[i];
        if (activity <= 0) activity = 1.0;    // initialise
        // Use per-material override if present, fall back to global constant.
        const actDecay = def.depletedActivityDecay ?? NUCLEAR.RADIOACTIVE_ACTIVITY_DECAY;
        grid.velocityX[i] = activity * actDecay;

        // 1. Decay heat — proportional to remaining activity
        const newTemp = grid.temperature[i] + def.decayHeatPerTick * activity;
        grid.temperature[i] = newTemp > maxTemp ? maxTemp : newTemp;

        // 2. Radiation emission — centre + 4 cardinal neighbours at half strength
        //    Scaled by activity so output declines as material depletes.
        const ax     = nuc.toNucX(x);
        const ay     = nuc.toNucY(y);
        const emit   = def.radiationEmissionPerTick * activity;
        const half   = emit * spread;

        nuc.injectRadiation(ax,     ay,     emit);
        nuc.injectRadiation(ax + 1, ay,     half);
        nuc.injectRadiation(ax - 1, ay,     half);
        nuc.injectRadiation(ax,     ay + 1, half);
        nuc.injectRadiation(ax,     ay - 1, half);

        // 3. Spontaneous neutron burst (probabilistic, also activity-scaled)
        const neutronRate = def.spontaneousNeutronRate ?? 0;
        if (neutronRate > 0 && Math.random() < neutronRate * activity) {
          const burstHalf = SPONTANEOUS_NEUTRON_BURST * spread;
          nuc.injectNeutrons(ax,     ay,     SPONTANEOUS_NEUTRON_BURST);
          nuc.injectNeutrons(ax + 1, ay,     burstHalf);
          nuc.injectNeutrons(ax - 1, ay,     burstHalf);
          nuc.injectNeutrons(ax,     ay + 1, burstHalf);
          nuc.injectNeutrons(ax,     ay - 1, burstHalf);
        }
      }
    }
  }

  // ── Pass 3: Flux EMA decay ─────────────────────────────────────────────────

  /**
   * Apply exponential moving average decay to both flux fields.
   *
   * Each tick:
   *   radiationFlux[i] *= RADIATION_DECAY
   *   neutronFlux[i]   *= NEUTRON_DECAY
   *
   * Neutrons decay faster (half-life ~3 ticks) because they are a highly
   * transient particle — they either hit something quickly or escape.
   * Radiation lingers longer (half-life ~8 ticks), representing the longer-
   * lived contamination field after an event.
   *
   * Values are clamped against MAX_RADIATION_FLUX / MAX_NEUTRON_FLUX here
   * rather than at injection time so that large instantaneous events in later
   * phases are still correctly EMA'd rather than silently clipped before decay.
   */
  _passFluxDecay() {
    const nuc      = this._nuc;
    const radDecay = NUCLEAR.RADIATION_DECAY;
    const neuDecay = NUCLEAR.NEUTRON_DECAY;
    const maxRad   = NUCLEAR.MAX_RADIATION_FLUX;
    const maxNeu   = NUCLEAR.MAX_NEUTRON_FLUX;
    const n        = nuc.size;
    const radFlux  = nuc.radiationFlux;
    const neuFlux  = nuc.neutronFlux;

    for (let i = 0; i < n; i++) {
      // Clamp then decay — order matters: clamp first prevents a massive
      // injection from inflating the EMA permanently.
      let r = radFlux[i];
      let n_ = neuFlux[i];
      if (r > maxRad) r = maxRad;
      if (n_ > maxNeu) n_ = maxNeu;
      radFlux[i] = r * radDecay;
      neuFlux[i] = n_ * neuDecay;
    }
  }

  // ── Pass 4: Radiation → heat ───────────────────────────────────────────────

  /**
   * Deposit heat into particles based on local radiation flux.
   *
   * For each non-empty particle cell:
   *   1. Map to air-grid coordinates.
   *   2. Read radiationFlux at that air cell.
   *   3. Skip if below MIN_FLUX_THRESHOLD (noise floor guard).
   *   4. Compute heat delta = flux × RADIATION_TO_HEAT × radiationAbsorption.
   *   5. Add to grid.temperature[i], clamped to TEMP.MAX.
   *
   * def.radiationAbsorption (0–1) is read from the material definition.
   * Materials that don't declare this property use DEFAULT_RADIATION_ABSORPTION.
   *
   * This is a one-way transfer from the flux field into the thermal field —
   * it does NOT reduce radiationFlux (that is handled by _passFluxDecay's EMA).
   * The radiation-to-heat coupling is intentionally loose so that a cell in a
   * radiation field heats slowly — sustained exposure is the hazard, not
   * instant combustion.
   *
   * @param {import('../core/Grid.js').Grid}                       grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  _passRadiationHeat(grid, registry) {
    const nuc       = this._nuc;
    const threshold = NUCLEAR.MIN_FLUX_THRESHOLD;
    const toHeat    = NUCLEAR.RADIATION_TO_HEAT;
    const defAbsorb = NUCLEAR.DEFAULT_RADIATION_ABSORPTION;
    const maxTemp   = TEMP.MAX;
    const w         = grid.width;
    const h         = grid.height;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grid.material[i] === MAT_EMPTY) continue;

        const ax = nuc.toNucX(x);
        const ay = nuc.toNucY(y);
        if (!nuc.inBounds(ax, ay)) continue;

        const flux = nuc.radiationFlux[nuc.index(ax, ay)];
        if (flux < threshold) continue;

        const def        = registry.get(grid.material[i]);
        if (def?.isNeutronParticle) continue;  // neutrons don't heat from radiation
        const absorption = def?.radiationAbsorption ?? defAbsorb;
        if (absorption <= 0) continue;

        const delta = flux * toHeat * absorption;
        const newTemp = grid.temperature[i] + delta;
        grid.temperature[i] = newTemp > maxTemp ? maxTemp : newTemp;
      }
    }
  }

  // ── Pass 5: Neutron absorption through materials ───────────────────────────

  /**
   * Reduce neutronFlux at each air-grid cell based on the shielding provided
   * by particles at that location.
   *
   * For each non-empty particle cell:
   *   1. Map to air-grid coordinates.
   *   2. Read the material's neutronAbsorption coefficient.
   *   3. Apply as a multiplicative reduction to neutronFlux at that air cell:
   *        neutronFlux[ai] *= (1 - neutronAbsorption)
   *
   * Multiple particle cells can map to the same air cell (downscale ×4 means
   * up to 16 particles per air cell).  Each one reduces the flux independently,
   * so a dense block of shielding material applies the reduction multiple times.
   * This naturally models the fact that a thicker shield absorbs more neutrons.
   *
   * The per-particle absorption coefficient must be kept small (0.02–0.35)
   * or a single cell of dense material would fully zero the neutron flux in
   * one tick.  Default is 0.02 (slight absorption for generic materials).
   * High-absorber materials (boron, water, lead) will override this in future
   * phases via def.neutronAbsorption.
   *
   * @param {import('../core/Grid.js').Grid}                       grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  _passNeutronAbsorption(grid, registry) {
    const nuc       = this._nuc;
    const threshold = NUCLEAR.MIN_FLUX_THRESHOLD;
    const defAbsorb = NUCLEAR.DEFAULT_NEUTRON_ABSORPTION;
    const w         = grid.width;
    const h         = grid.height;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grid.material[i] === MAT_EMPTY) continue;

        const ax = nuc.toNucX(x);
        const ay = nuc.toNucY(y);
        if (!nuc.inBounds(ax, ay)) continue;

        const ai = nuc.index(ax, ay);
        const currentFlux = nuc.neutronFlux[ai];
        if (currentFlux < threshold) continue;

        const def      = registry.get(grid.material[i]);
        if (def?.isNeutronParticle) continue;  // free neutrons aren't attenuated by themselves
        const absorb   = def?.neutronAbsorption ?? defAbsorb;
        if (absorb <= 0) continue;

        // Multiplicative reduction — applied once per particle cell in this
        // air cell.  Kept as a direct write (not accumulated) because the
        // intent is genuine physical attenuation per particle, not a batched
        // average.  Dense shields naturally attenuate more because more of
        // their cells overlap this air cell.
        nuc.neutronFlux[ai] = currentFlux * (1 - absorb);
      }
    }
  }
}
