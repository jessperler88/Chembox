/**
 * Caimen Chembox — constants.js
 * Shared numeric constants and enumerations used across all engine modules.
 * Nothing is imported here — this file has zero dependencies.
 */

// ── Grid dimensions ───────────────────────────────────────────────────────────
export const GRID_WIDTH  = 300;
export const GRID_HEIGHT = 200;

// ── Material ID ───────────────────────────────────────────────────────────────
// 0 is always EMPTY. Material IDs 1–255 map to entries in MaterialRegistry.
// Uint8Array storage means a hard cap of 255 distinct materials — plenty.
export const MAT_EMPTY = 0;

// ── Cell state enum ───────────────────────────────────────────────────────────
// Stored in grid.state[] as Uint8. Drives physics dispatch in GravitySystem.
export const STATE = Object.freeze({
  SOLID:     0,
  LIQUID:    1,
  GAS:       2,
  DISSOLVED: 3,   // species carried inside an aqueous cell
});

// ── Temperature constants (°C) ────────────────────────────────────────────────
export const TEMP = Object.freeze({
  AMBIENT:          20,     // default cell temperature on spawn
  WATER_BOIL:      100,
  WATER_FREEZE:      0,
  MIN:            -273,     // absolute zero guard
  MAX:            1500,     // safety clamp — nothing hotter needed
  HEAT_TOOL_DELTA:  30,     // °C added per tick by the heat tool
});

// ── Physics constants ─────────────────────────────────────────────────────────
export const PHYSICS = Object.freeze({
  // Gravity direction — positive Y is DOWN (canvas coordinate system)
  GRAVITY_DIR: 1,

  // Max liquid spread distance sideways per tick
  LIQUID_SPREAD: 3,

  // Probability that a gas cell attempts to move each tick (0–1)
  GAS_MOVE_CHANCE: 0.85,

  // Probability bias toward upward movement for gases (0–1; 1 = always up)
  GAS_UPWARD_BIAS: 0.75,

  // Temperature diffusion rate (fraction passed to each neighbour per tick)
  // Increased 3× in Phase 7.4 for more visible heat spread
  TEMP_DIFFUSION_RATE: 0.12,
});

// ── Flags bitmask (grid.flags[]) ──────────────────────────────────────────────
// Used to track per-cell processing state within a single tick to prevent
// a cell from being updated more than once (the classic falling-sand bug).
export const FLAG = Object.freeze({
  NONE:    0b00000000,
  UPDATED: 0b00000001,   // cell was already moved/processed this tick
  REACTED: 0b00000010,   // cell participated in a reaction this tick
  HOT:     0b00000100,   // cell received heat from tool this tick
  BURNING: 0b00001000,   // cell is on fire this tick (prevents double-ignition)
});

// ── Combustion constants ───────────────────────────────────────────────────────
export const COMBUSTION = Object.freeze({
  FIRE_HEAT_RADIUS_OUTPUT : 15,    // °C added to each cardinal neighbour per tick
  PLASMA_HEAT_RADIUS_OUTPUT: 60,   // °C added by plasma per tick (4× fire)
  FIRE_LIFETIME_DEFAULT   : 80,    // ticks before an unsustained fire dies
  PLASMA_LIFETIME_DEFAULT : 40,    // plasma burns faster but much hotter
  FIRE_SPAWN_TEMP         : 800,   // °C fire cell is set to on spawn
  PLASMA_SPAWN_TEMP       : 1400,  // °C plasma cell is set to on spawn
  O2_SUSTAIN_BONUS        : 20,    // lifetime ticks added when adjacent O₂ present
  O2_CONSUME_CHANCE       : 0.04,  // probability O₂ neighbour is consumed per tick
  IGNITION_SPREAD_CHANCE  : 0.65,  // base probability a flammable cell ignites
});

// ── Pressure system (Phase 7.7) ────────────────────────────────────────────────
// AirGrid runs at 1/4 particle resolution (75×50 cells).
// CombustionSystem already has the injection stub — just pass in the AirGrid.
export const PRESSURE = Object.freeze({
  FIRE_INJECTION_PER_TICK   : 0.30,   // pressure units injected per fire cell per tick
  PLASMA_INJECTION_PER_TICK : 1.20,   // plasma injects 4× more pressure than fire
  GRID_SCALE                : 4,      // air grid is 1/4 particle resolution: 75×50 cells
  DIFFUSION_RATE            : 0.20,   // fraction of pressure difference exchanged per tick
  VELOCITY_COUPLING         : 0.40,   // moderated from 0.50 — reduces trough velocity amplitude so trailing waves don't match crest strength
  AMBIENT                   : 0.0,    // baseline pressure level
  MAX                       : 256.0,  // hard clamp ceiling
  MIN                       : -64.0,  // hard clamp floor (vacuum)
  VELOCITY_DAMP             : 0.97,   // per-tick velocity decay — prevents infinite oscillation
  GAS_NUDGE_THRESHOLD       : 1.0,    // raised from 0.5 — trailing waves (lower amplitude) no longer move particles the crest already placed
  SOLID_PUSH_THRESHOLD      : 50.0,   // pressure gradient to displace a light solid (Phase 7.7+)
  // Reaction blast wave (injected by 'pressure-blast' effect handler in main.js)
  REACTION_BLAST_RADIUS     : 4,      // radius in air-grid cells
  REACTION_BLAST_AMOUNT     : 50.0,   // raised from 25.0 (Phase 7.9.2-fix) — doubled for stronger shockwaves
  // Blast tool (injected by Engine._applyBlast)
  // Now produces a continuous outward ring wave while left-click is held.
  // Each tick the ring expands by one air-cell, injecting positive pressure
  // into a thin annular band rather than a static dome — this creates a
  // genuine propagating shockwave rather than a single pressure spike.
  BLAST_TOOL_RADIUS         : 8,      // max ring radius in air-grid cells (~32 particle cells)
  BLAST_TOOL_AMOUNT         : 160.0,  // peak pressure at ring — raised for higher energy shockwaves
  BLAST_TOOL_RING_WIDTH     : 1.5,    // Gaussian half-width of the annular injection band (air cells)
  // Per-state nudge thresholds — heavier matter needs stronger wind to move
  LIQUID_NUDGE_THRESHOLD    : 0.8,    // min velocity to nudge a liquid particle
  SOLID_NUDGE_THRESHOLD     : 1.5,    // min velocity to nudge a light solid particle
  SOLID_NUDGE_MAX_DENSITY   : 5.0,    // g/cm³ — solids heavier than this are immovable
  // ── Phase 7.9.1 — True wave propagation ────────────────────────────────────
  // Replaces the old Gauss-Seidel diffusion pass with a proper 2nd-order
  // finite-difference wave equation:
  //   p_new = 2p - p_prev + c²·(pL+pR+pU+pD - 4p) - damp·(p - p_prev)
  WAVE_SPEED_SQ             : 0.25,   // c² — Courant-stable for 2D (must stay ≤ 0.25)
  WAVE_DAMPING              : 0.025,  // reduced from 0.08 (Phase 7.9.2) — gentler vel-term bleed
  WAVE_AMPLITUDE_DECAY      : 0.967,  // reduced from 0.88 (Phase 7.9.2) — ~1.5s for blast to decay to noise floor (0.967^90 ≈ 0.05)
  // ── Vortex dynamics ────────────────────────────────────────────────────────
  // After velocity coupling, the curl of the velocity field (vorticity) is
  // computed.  Vorticity confinement adds a small tangential force that
  // counteracts the numerical dissipation inherent in the finite-difference
  // scheme, keeping swirling structures alive for many ticks.
  VORTEX_STRENGTH           : 0.12,  // confinement multiplier — raise for tighter swirls
  // ── Density-scaled nudge ────────────────────────────────────────────────────
  // Reference density used when scaling wind force by material mass.
  // A particle with density == NUDGE_DENSITY_REF responds at the base threshold.
  // Lighter particles (density < ref) are pushed more; heavier less.
  NUDGE_DENSITY_REF         : 1.0,   // g/cm³ — water-equivalent baseline
  // ── Wall material stress (Phase 9.7.4) ─────────────────────────────────────
  // Minimum wave-energy value (EMA of pressure²) to trigger the wall stress
  // check. Below this _passWallStress skips the cell entirely, avoiding
  // wasted registry lookups on ambient micro-fluctuations.
  WALL_STRESS_MIN_ENERGY    : 2.0,
});

// ── Particle momentum (Phase 7.9.2-fix / 7.9.3 tuning) ───────────────────────
// Particles accumulate momentum when nudged by a pressure wave and coast
// to a stop after the wave passes. Decay is per-tick multiplicative.
//
// Change B: Lower INJECTION (0.55→0.22) so a single nudge gives ~20% air
//   velocity; ~10 nudges to reach full strength. Feels like influence, not lock.
//   Raise MAX (4.0→5.0) to compensate — sustained contact still builds high.
// Change C: Longer decay gives 1–3× longer coast durations.
//   DECAY_GAS 0.90→0.965 (+0.71s), LIQUID 0.80→0.945 (+0.50s),
//   SOLID 0.65→0.88 (+0.22s).
// New keys for Change A (angular spread) and Change D (wander):
//   SPREAD_BASE — base angular spread on injection (rad)
//   SPREAD_DENSITY_MAX — density ratio cap to prevent extreme scatter
//   WANDER_STRENGTH — max per-tick angular deviation during coast (rad)
export const PARTICLE_MOMENTUM = Object.freeze({
  // ── Coast durations (ticks to 10% at 60 ticks/s) ─────────────────────────
  // GAS:    0.983 → 134 ticks = 2.23s  (was 0.965 / 1.08s  — ~2× longer)
  // LIQUID: 0.972 →  81 ticks = 1.35s  (was 0.945 / 0.68s  — ~2× longer)
  // SOLID:  0.88  →  18 ticks = 0.30s  (unchanged)
  DECAY_GAS:          0.983,
  DECAY_LIQUID:       0.972,
  DECAY_SOLID:        0.88,

  // ── Injection (Change B) ──────────────────────────────────────────────────
  INJECTION:          0.22,   // ~10 nudges to 90% of air velocity
  MAX:                5.0,    // hard clamp

  // ── Threshold ─────────────────────────────────────────────────────────────
  THRESHOLD:          0.15,   // magnitude below which momentum is zeroed

  // ── Angular spread on injection (Change A) ────────────────────────────────
  SPREAD_BASE:        0.35,   // base angular half-spread (rad) — ~20°
  SPREAD_DENSITY_MAX: 2.5,    // density ratio cap

  // ── Path wander during coast (Change D) ──────────────────────────────────
  WANDER_STRENGTH:    0.12,   // max radian deviation per tick — ~7°

  // ── Backpull prevention ────────────────────────────────────────────────────
  // Nudges opposing existing momentum are rejected above this magnitude.
  // Blast shockwaves bypass the gate entirely.
  BACKPULL_THRESHOLD:  0.30,

  // ── Y-axis asymmetric decay — LIQUID and SOLID ────────────────────────────
  // Gravity fights upward movement, assists downward.
  Y_UPWARD_DECAY:     0.92,   // extra multiplier on decayY when momentumY < 0
  Y_DOWNWARD_DECAY:   0.985,  // slight persistence when falling (gravity assists)

  // ── Y-axis asymmetric decay — GAS (separate pair) ─────────────────────────
  // Gas is buoyant — blast-induced vertical displacement corrects back to
  // buoyancy-driven behaviour quickly in BOTH directions.
  // Combined effective decays at DECAY_GAS = 0.983:
  //   Upward:   0.983 × 0.85 = 0.836  → 10% in 12.7 ticks / 0.21s
  //   Downward: 0.983 × 0.88 = 0.865  → 10% in 15.6 ticks / 0.26s
  //   Horizontal (base):        0.983  → 10% in 134 ticks  / 2.23s
  // The ~10:1 X:Y ratio makes the "flatten to horizontal" arc unmistakable.
  GAS_Y_UPWARD_DECAY:   0.85,
  GAS_Y_DOWNWARD_DECAY: 0.88,

  // ── Gas density coast scaling (X axis only) ───────────────────────────────
  // Very light gases (H₂, O₂) shed horizontal blast momentum faster.
  // NOT applied to Y axis — density scaling must not dilute the gas Y asymmetry.
  GAS_DENSITY_REF:    0.003,  // g/cm³ — gases at/above this get no extra decay
  DENSITY_EXTRA_LOSS: 2.5,    // multiplier on base loss for max-lightness gases
});

// ── Molar concentration system (Phase 7.9.3) ─────────────────────────────────
// Used by MolarSystem.js and DissolveSystem.js for aqueous concentration logic.
export const MOLAR = Object.freeze({
  MAX_MOLARITY:      10.0,   // mol/L hard cap — saturation ceiling
  DEFAULT_INCREMENT: 0.2,    // mol/L added per dissolution event (material override via molarIncrement)
  DIFFUSION_RATE:    0.05,   // fraction of concentration difference exchanged per tick
  PRECIP_CHANCE:     0.02,   // base probability per tick of precipitation at saturation
});
// ── Wall material physics (Phase 9.7.4) ──────────────────────────────────────
// Constants governing wall-class solid behaviour: gravity immunity,
// pressure-driven shattering/deformation, heat plate output, and the
// wave-energy EMA used by the stress pass and HUD readout.
export const WALL_MATERIAL = Object.freeze({
  // Pressure → MPa scaling factor.
  // Air pressure is dimensionless; wall materials carry pressureResistanceMPa /
  // shatterStrengthMPa in real MPa. This scalar converts sim-units to MPa for
  // threshold comparisons. Calibrated so REACTION_BLAST_AMOUNT 50.0 ≈ 35 MPa
  // (cracks concrete @ 4 MPa, borderline for glass @ 40 MPa, safe for steel).
  PRESSURE_TO_MPA           : 0.70,

  // °C injected into each orthogonal neighbour per tick by an active Heat Plate.
  HEAT_PLATE_OUTPUT_PER_TICK: 2.0,

  // Grid-cell radius of fragment spray when a wall tile shatters.
  // 0 = only the origin cell is converted; 2 = fragments scatter up to 2 cells out.
  SHATTER_SPRAY_RADIUS      : 2,

  // Reserved — per-material absorbing BC strength (0 = fully reflective).
  // Not used in Phase 9.7.4; wall tiles use the existing Neumann BC.
  DEFAULT_PRESSURE_ABSORPTION: 0.0,

  // EMA decay per tick for the waveEnergy field on AirGrid.
  // 0.90 → half-life ≈ 6 ticks; fades cleanly between blasts.
  ENERGY_EMA_DECAY          : 0.90,
});

// ── Nuclear system (Phase 9.7.5) ──────────────────────────────────────────────
// Constants governing the NuclearGrid flux fields and NuclearSystem passes.
// All values calibrated so:
//   - Background passive decay feels like a slow, warm heat source
//   - Fission (9.7.7) requires deliberate Pu concentration to sustain
//   - Fusion (9.7.9) requires extreme conditions — not an accident
//
// Flux units are dimensionless sim-units (analogous to PRESSURE dimensionless
// pressure). Conversion to displayable μSv is done in Tools.js using
// RADIATION_TO_USV.
export const NUCLEAR = Object.freeze({

  // ── Flux field EMA decay ─────────────────────────────────────────────────
  // Applied every tick to both radiationFlux and neutronFlux.
  // Lower value = faster fade; higher = longer lingering contamination.
  //
  // RADIATION_DECAY 0.92 → half-life ≈ 8 ticks (fades cleanly between events)
  // NEUTRON_DECAY   0.80 → half-life ≈ 3 ticks (neutrons are very transient)
  RADIATION_DECAY     : 0.92,
  NEUTRON_DECAY       : 0.80,

  // ── Radiation → heat conversion ─────────────────────────────────────────
  // Each unit of radiationFlux at a cell deposits this many °C per tick into
  // the particle at that cell (scaled by the material's radiationAbsorption).
  // Reduced 5× from 0.10 to 0.02 so passive decay heats slowly —
  // sustained exposure over many seconds is the hazard, not instant ignition.
  RADIATION_TO_HEAT   : 0.02,

  // ── Noise floor ─────────────────────────────────────────────────────────
  // Minimum flux value to bother processing in any pass.
  // Prevents wasted registry lookups on idle cells with near-zero residual.
  MIN_FLUX_THRESHOLD  : 0.05,

  // ── Neutron absorption per material ─────────────────────────────────────
  // Default neutronAbsorption for materials that don't specify the property.
  // Value is fraction of neutron flux absorbed per cell per tick (0–1).
  // Specific materials override via def.neutronAbsorption in materials.js.
  //   - Air / empty:          ~0.00 (ignored — no particle)
  //   - Light solids/liquids: ~0.02 (slight absorption)
  //   - Dense metals (Pb):    ~0.35 (strong absorber, future phase)
  //   - Deuterium (9.7.9):    ~0.15 (moderator — slows without fully absorbing)
  DEFAULT_NEUTRON_ABSORPTION : 0.02,

  // ── Default radiation absorption per material ────────────────────────────
  // Fraction of radiationFlux absorbed by one cell of this material per tick.
  // Dense/heavy materials absorb more.  Defined per-material via
  // def.radiationAbsorption; this is the fallback for unlisted materials.
  DEFAULT_RADIATION_ABSORPTION : 0.05,

  // ── HUD display scaling ──────────────────────────────────────────────────
  // Converts radiation flux (sim-units) to a μSv/hr-equivalent for the HUD.
  // Purely cosmetic — does not affect physics.
  // Calibrated so passive Pu background reads ~50–200 μSv/hr (analogous to
  // the MPa readout for pressure/wave energy).
  RADIATION_TO_USV    : 12.0,

  // ── Flux injection caps ──────────────────────────────────────────────────
  // Hard caps applied when injecting flux to prevent runaway values from
  // a single large event overwhelming the EMA in subsequent ticks.
  MAX_RADIATION_FLUX  : 500.0,
  MAX_NEUTRON_FLUX    : 500.0,

  // ── Phase 9.7.6: Passive decay emission ─────────────────────────────────
  // Fraction of radiationEmissionPerTick injected into each of the 4 cardinal
  // neighbour air cells surrounding the source cell.  0.5 = half-strength
  // spread, simulating radiation emanating outward from the material.
  PASSIVE_DECAY_SPREAD_FACTOR : 0.5,

  // ── Phase 9.7.7: Fission event constants ─────────────────────────────────
  // FISSION_BLAST_RADIUS    — radius in air-grid cells of the pressure shockwave.
  //   6 air cells × scale 4 = 24 particle cells — comparable to a grenade blast.
  // FISSION_BLAST_AMOUNT    — peak pressure injected at the epicentre (before
  //   Gaussian falloff).  Reduced from 256.0 → 80.0 in 9.7.7c so a single
  //   fission pulse is significant but WAVE_AMPLITUDE_DECAY can clear it between
  //   cooldown cycles — prevents pressure field saturation during chain reactions.
  // FISSION_RADIATION_RADIUS — radius in air-grid cells for the radiation burst.
  //   Larger than the blast radius because gamma rays travel further than
  //   the pressure wave before being absorbed.
  // FISSION_NEUTRON_BURST   — neutron flux units injected into each air cell in
  //   the multiplication ring (source + 4 cardinal neighbours).  High enough
  //   to trigger neighbouring fissile cells (chain reaction).
  FISSION_BLAST_RADIUS    :   6,
  FISSION_BLAST_AMOUNT    : 140.0,  // raised from 80.0 (9.7.7d) — stronger individual blasts now chain is slower

  // ── Phase 9.7.7c: Per-cell fission cooldown ─────────────────────────────
  // After a Pu cell fissions, grid.concentration[i] is set to 1.0 as a
  // cooldown counter.  Each tick FISSION_COOLDOWN_DECAY is subtracted.
  // Cell re-arms when counter reaches 0.  ~1.0 / 0.015 ≈ 67 tick cooldown.
  // Reduced from 0.05 (9.7.7c, ~20 tick) → 0.015 (9.7.7d, ~67 tick) to slow
  // the chain reaction propagation significantly across a Pu mass.
  FISSION_COOLDOWN_DECAY  :   0.015,
  FISSION_RADIATION_RADIUS:   8,
  // Reduced from 20.0 (9.7.7c) → 5.0 (9.7.7d) — each fission now injects far
  // fewer secondary neutrons, requiring larger Pu masses before sustained chain
  // reactions are possible.  Combined with the longer cooldown, this produces
  // a slow rolling cascade rather than an instantaneous detonation.
  FISSION_NEUTRON_BURST   :   5.0,

  // ── Phase 9.7.7 (tuning): Radioactive activity decay over time ───────────
  // Each radioactive cell's activity factor (stored in grid.velocityX[i])
  // is multiplied by this value every tick.  0.9999 → half-life ≈ 6933 ticks
  // ≈ 115 seconds at 60 ticks/s.  Creates gradual depletion feel without
  // abrupt cutoff.  Initialised to 1.0 on first encounter; cell that is
  // cleared resets to 0 (re-initialised next time it is populated).
  RADIOACTIVE_ACTIVITY_DECAY : 0.9999,

  // ── Phase 9.7.7 (tuning): Neutron particle material ─────────────────────
  // NEUTRON_PARTICLE_LIFETIME — ticks before a free neutron particle
  //   self-destructs.  40 ticks ≈ 0.67s at 60 ticks/s.
  // NEUTRON_PARTICLE_SPEED    — cells moved per tick (ballistic).  4 cells/tick
  //   at 60 ticks/s ≈ 240 cells/s — visibly fast.
  // NEUTRON_PARTICLE_FLUX     — neutronFlux units injected at the particle's
  //   air cell each tick and at each cell it passes through (half strength).
  //   High enough that a neutron landing on a Pu cell immediately breaches
  //   the fissionNeutronThreshold of 5.0.
  NEUTRON_PARTICLE_LIFETIME :  40,
  NEUTRON_PARTICLE_SPEED    :   4,
  NEUTRON_PARTICLE_FLUX     :   8.0,

  // ── Phase 9.7.6: Radiation visual tint thresholds ───────────────────────
  // RADIATION_TINT_THRESHOLD — minimum radiationFlux before any green overlay
  //   is rendered.  Prevents flicker on cells with near-zero residual flux.
  // RADIATION_TINT_SCALE     — flux value at which alpha reaches maximum.
  //   flux / TINT_SCALE gives a 0–1 ramp.
  // RADIATION_TINT_MAX_ALPHA — clamp for the overlay alpha channel (0–1).
  RADIATION_TINT_THRESHOLD    : 0.5,
  RADIATION_TINT_SCALE        : 50.0,
  RADIATION_TINT_MAX_ALPHA    : 0.35,
});

export const LOOP = Object.freeze({
  TICK_MS:      16,     // target ms per simulation tick (~60 ticks/sec)
  MAX_CATCHUP:   5,     // max ticks to run in one frame if behind
});
