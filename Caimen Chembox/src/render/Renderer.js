/**
 * Caimen Chembox — render/Renderer.js
 *
 * Reads the simulation grid each frame and writes directly into an ImageData
 * buffer, flushed to the canvas with a single putImageData() call.
 *
 * Replaces the inline registryRenderer block that lived in main.js (Phase 2).
 *
 * Responsibilities:
 *   - Colour lookup via registry.get(matId).colour
 *   - Heat tinting via heatTint() from colourUtils.js (begins at 60 °C)
 *   - Concentration dimming — cells with conc < 1.0 fade toward the background
 *   - Graceful fallback for unknown matId (magenta #c850c8 — visible bug signal)
 *
 * NOT responsible for:
 *   - Writing to the grid (strictly read-only)
 *   - Visual effects / particles (those live in EffectsLayer.js)
 *   - Animation timing (SimulationLoop calls render() on requestAnimationFrame)
 *
 * Performance notes:
 *   - ImageData is allocated once at construction; reused every frame
 *   - All colour work uses plain number arithmetic (no object allocation in hot loop)
 *   - heatTint() early-exits when temp ≤ 60 °C (the common case)
 *   - `grid.size` cached so no property lookup inside loop
 */

import { heatTint } from '../utils/colourUtils.js';
import { MAT_EMPTY, STATE, MOLAR, NUCLEAR } from '../utils/constants.js';

// ── View-mode colour ramps ─────────────────────────────────────────────────
// HEAT: blue (0 °C) → blue-violet (750 °C) → violet (1500 °C)
// Cold particles show as visible blue against the dark background.
// Hot particles shift toward violet/magenta.
// The gradient is perceptually smooth across the whole 0–1500 °C range.
function heatMapColour(temp) {
  const t = Math.max(0, Math.min(1, temp / 1500));
  return [
    Math.round(30  + t * 190),    // R:  30 → 220  (blue has low red, violet has high)
    Math.round(100 * (1 - t)),    // G: 100 → 0    (both blue and violet have low green)
    Math.round(255 - t * 55),     // B: 255 → 200  (blue has full blue, violet keeps most)
  ];
}

// PRES: dark blue (negative) → near-black (ambient) → cyan → white (positive)
function pressureMapColour(pressure) {
  // Dead zone matches the wave dust guard (0.01) plus a small render margin.
  // Residual negative values just below zero are dissipated wave troughs —
  // rendering them as blue creates visible speckle artifacts on calm fields.
  if (pressure < -1.0) {
    const t = Math.max(0, Math.min(1, -pressure / 64));
    return [0, 0, Math.round(80 + t * 175)];
  } else if (pressure < 1.0) {
    return [BG_R, BG_G, BG_B];
  } else {
    const t = Math.min(1, pressure / 50);
    if (t < 0.5) {
      const f = t / 0.5;
      return [0, Math.round(f * 210), Math.round(100 + f * 155)];
    } else {
      const f = (t - 0.5) / 0.5;
      return [Math.round(f * 255), 210, 255];
    }
  }
}

// RAD: black → dark Pu green → vivid Pu green → bright green-white
// Stays in the green spectrum throughout — a distinctive nuclear-hazard aesthetic.
// Maps radiationFlux (0–100+) using Plutonium's own colour as the mid-range anchor.
// Below threshold (0.5) → background.  Above 100 → bright green-white.
function radMapColour(flux) {
  const t = Math.min(1, flux / 100);
  if (t < 0.20) {
    // Very dark → dark Pu green  (barely visible low contamination)
    const f = t / 0.20;
    return [
      Math.round(f * 20),
      Math.round(15 + f * 90),    // 15 → 105
      Math.round(f * 15),
    ];
  } else if (t < 0.55) {
    // Dark Pu green → vivid Pu green  (matching material colour range)
    const f = (t - 0.20) / 0.35;
    return [
      Math.round(20 + f * 38),    // 20 → 58  (Pu colour R)
      Math.round(105 + f * 117),  // 105 → 222
      Math.round(15 + f * 28),    // 15 → 43  (Pu colour B)
    ];
  } else {
    // Vivid Pu green → bright green-white  (extreme radiation)
    const f = (t - 0.55) / 0.45;
    return [
      Math.round(58  + f * 180),  // 58 → 238
      Math.round(222 + f * 33),   // 222 → 255
      Math.round(43  + f * 212),  // 43 → 255
    ];
  }
}

/** Background colour — matches --bg-base in main.css */
const BG_R = 8;
const BG_G = 11;
const BG_B = 16;

/**
 * Fallback colour for cells whose matId has no registry entry.
 * Bright magenta so bugs are impossible to miss.
 */
const FALLBACK = [200, 80, 200];

export class Renderer {

  /**
   * @param {HTMLCanvasElement} canvas     The #sim-canvas element
   * @param {import('../core/Grid.js').Grid} grid
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   */
  constructor(canvas, grid, registry) {
    this._ctx      = canvas.getContext('2d');
    this._grid     = grid;
    this._registry = registry;

    // Allocate ImageData once — reused every frame
    this._imageData = this._ctx.createImageData(grid.width, grid.height);

    // Pre-fill alpha channel to 255; it never changes
    const data = this._imageData.data;
    for (let i = 3; i < data.length; i += 4) {
      data[i] = 255;
    }

    // Cache grid size to avoid property access inside the hot loop
    this._size = grid.width * grid.height;

    // Per-frame counter for animated fire/plasma flicker (cosmetic only)
    this._tick = 0;

    // Phase 7.8: view mode ('norm' | 'heat' | 'pres') and AirGrid reference
    this._viewMode = 'norm';
    this._airGrid  = null;

    // Phase 7.9.3: MolarSystem reference for aqueous concentration tinting
    this._molarSystem = null;

    // Phase 9.7.6: NuclearGrid reference for radiation overlay tint
    this._nuclearGrid = null;
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * Set a reference to the AirGrid for pressure-map rendering.
   * @param {import('../core/AirGrid.js').AirGrid} airGrid
   */
  setAirGrid(airGrid) {
    this._airGrid = airGrid;
  }

  /**
   * Set a reference to MolarSystem for concentration tinting.
   * @param {import('../systems/MolarSystem.js').MolarSystem} molarSystem
   */
  setMolarSystem(molarSystem) {
    this._molarSystem = molarSystem;
  }

  /**
   * Set a reference to NuclearGrid for radiation overlay tinting (Phase 9.7.6).
   * @param {import('../core/NuclearGrid.js').NuclearGrid} nuclearGrid
   */
  setNuclearGrid(nuclearGrid) {
    this._nuclearGrid = nuclearGrid;
  }

  /**
   * Wire in a secondary canvas for the radiation glow overlay (Phase 9.7.7c).
   * Drawn with a CSS blur filter so glow bleeds past particle cell boundaries.
   * Called from main.js after the glow-canvas element is created in index.html.
   * @param {HTMLCanvasElement} canvas
   */
  setGlowCanvas(canvas) {
    this._glowCtx = canvas ? canvas.getContext('2d') : null;
  }

  /**
   * Set the display mode.
   * @param {'norm'|'heat'|'pres'} mode
   */
  setViewMode(mode) {
    this._viewMode = mode;
  }

  /**
   * Render one frame.
   * Called by SimulationLoop on every requestAnimationFrame.
   * Never writes to the grid.
   */
  render() {
    this._tick = (this._tick + 1) % 1000;

    if (this._viewMode === 'heat') {
      this._renderHeatMap();
    } else if (this._viewMode === 'pres') {
      this._renderPressureMap();
    } else if (this._viewMode === 'rad') {
      this._renderRadMap();
    } else {
      this._renderNorm();
      // Phase 9.7.7c — soft radiation glow overlay on top of normal view.
      // Runs only in norm mode; other modes have their own full-field rendering.
      this._renderRadGlow();
    }

    this._ctx.putImageData(this._imageData, 0, 0);
  }

  // ── Radiation glow overlay (Phase 9.7.7c) ────────────────────────────────

  /**
   * Draw a soft radiation glow on the secondary glow-canvas using the browser's
   * native canvas blur filter.  Iterates NuclearGrid air cells (75×50 = 3,750
   * iterations) rather than all 60,000 particle cells — 16× fewer draw calls.
   *
   * Each air cell that exceeds RADIATION_TINT_THRESHOLD gets a slightly oversized
   * filled rectangle so the CSS blur bleeds past cell edges, producing a soft
   * halo that extends beyond the material boundaries.
   *
   * The glow-canvas is positioned absolutely on top of sim-canvas (pointer-events:
   * none) so it composites visually without interfering with mouse events.
   *
   * Performance: at 3,750 potential fillRect calls with a single filter state,
   * this is well within 60 fps budget.  ctx.filter is reset to 'none' after the
   * pass so subsequent canvas operations on this context are unaffected.
   */
  _renderRadGlow() {
    const ctx = this._glowCtx;
    if (!ctx || !this._nuclearGrid) return;

    const nuc       = this._nuclearGrid;
    const scale     = nuc.scale;               // 4 — air cell → particle cell factor
    const threshold = NUCLEAR.RADIATION_TINT_THRESHOLD;
    const tintScale = NUCLEAR.RADIATION_TINT_SCALE;

    ctx.clearRect(0, 0, this._grid.width, this._grid.height);

    // ── Pass 1: Fiery radiation glow (radiationFlux) ────────────────────────
    // Soft orange halo that lingers after fission events (half-life ~8 ticks).
    // Represents the residual gamma/heat field radiating outward.
    // Cherenkov blue (Pass 2) was removed in Phase 9.7.7d — neutron particles
    // now render as pulsating cyan directly in _renderNorm().
    ctx.filter = 'blur(4px)';
    for (let ay = 0; ay < nuc.height; ay++) {
      for (let ax = 0; ax < nuc.width; ax++) {
        const flux = nuc.radiationFlux[nuc.index(ax, ay)];
        if (flux <= threshold) continue;
        const alpha = Math.min(flux / tintScale, 0.28);
        ctx.fillStyle = `rgba(255,100,20,${alpha.toFixed(3)})`;
        ctx.fillRect(ax * scale - 2, ay * scale - 2, scale + 4, scale + 4);
      }
    }

    ctx.filter = 'none';
  }

  // ── Private render paths ──────────────────────────────────────────────────

  _renderNorm() {
    const data     = this._imageData.data;
    const grid     = this._grid;
    const registry = this._registry;
    const size     = this._size;

    const matBuf   = grid.material;
    const tempBuf  = grid.temperature;
    const concBuf  = grid.concentration;
    const soluteBuf = grid.soluteId;   // Phase 7.9.3 — dissolved species IDs

    for (let i = 0; i < size; i++) {
      const matId = matBuf[i];
      const px    = i * 4;

      if (matId === MAT_EMPTY) {
        data[px]   = BG_R;
        data[px+1] = BG_G;
        data[px+2] = BG_B;
        // alpha already 255
        continue;
      }

      // Colour lookup — registry.get() is a Map lookup (O(1))
      const def   = registry.get(matId);
      const base  = def ? def.colour : FALLBACK;

      // ── Fire / Plasma animated glow ────────────────────────────────────
      // Each cell gets a unique phase from its index, so neighbouring cells
      // glow independently rather than strobing in sync. Two overlapping
      // waves at different speeds and per-cell offsets produce organic flicker.
      if (def?.isFireParticle) {
        const phaseA = i * 0.37 + this._tick * 0.22;
        const phaseB = i * 0.71 + this._tick * 0.11;
        const f = Math.max(0, Math.min(1,
          0.55 + 0.30 * Math.sin(phaseA) + 0.15 * Math.sin(phaseB * 2.1)
        ));
        data[px]   = 255;
        data[px+1] = Math.round(45 + f * 140);   // 45–185  orange → yellow tip
        data[px+2] = Math.round(f * 12);
        continue;
      }
      if (def?.isPlasmaParticle) {
        const phaseA = i * 0.53 + this._tick * 0.35;
        const phaseB = i * 0.89 + this._tick * 0.17;
        const f = Math.max(0, Math.min(1,
          0.55 + 0.28 * Math.sin(phaseA) + 0.17 * Math.sin(phaseB * 1.8)
        ));
        data[px]   = Math.round(90  + f * 80);   // 90–170  blue-white core
        data[px+1] = Math.round(155 + f * 90);   // 155–245
        data[px+2] = 255;
        continue;
      }

      // ── Neutron particle: slow pulsating cyan (Phase 9.7.7d) ───────────────
      // Replaces static pale-cyan with a smooth sinusoidal breath.
      // Two overlapping slow waves + per-cell index offset prevent all neutrons
      // strobing in sync — each particle breathes independently.
      // Cherenkov blue was removed — neutronFlux no longer tints rendered cells.
      if (def?.isNeutronParticle) {
        const phaseA = i * 0.23 + this._tick * 0.06;  // slow primary wave
        const phaseB = i * 0.41 + this._tick * 0.03;  // slower harmonic
        const f = Math.max(0, Math.min(1,
          0.60 + 0.28 * Math.sin(phaseA) + 0.12 * Math.sin(phaseB * 1.5)
        ));
        data[px]   = Math.round(f * 30);              // R:  0–30   near-black → faint teal tinge
        data[px+1] = Math.round(180 + f * 60);        // G: 180–240 vivid cyan-green
        data[px+2] = Math.round(200 + f * 55);        // B: 200–255 bright cyan
        continue;
      }

      const temp  = tempBuf[i];

      // Apply heat tint (no-op for temp ≤ 60 °C)
      const col = heatTint(base, temp);
      let r = col[0];
      let g = col[1];
      let b = col[2];

      // Concentration dimming — partially dissolved cells fade toward background.
      // conc = 1.0 → full colour; conc = 0.0 → background colour.
      // Only computed when concentration is meaningfully below 1.0 (threshold 0.99
      // prevents a multiply on every freshly placed cell).
      const conc = concBuf[i];
      if (conc < 0.99) {
        const t = conc; // 0 = BG, 1 = full material colour
        r = Math.round(BG_R + (r - BG_R) * t);
        g = Math.round(BG_G + (g - BG_G) * t);
        b = Math.round(BG_B + (b - BG_B) * t);
      }

      // ── Molar concentration tinting (Phase 7.9.3) ──────────────────────
      // Aqueous cells with a dissolved species are tinted toward the solute
      // colour proportionally to their molar concentration / saturation.
      if (this._molarSystem) {
        const tint = this._molarSystem.getTintScale(i);
        if (tint > 0 && grid.state[i] === STATE.LIQUID) {
          const soluteId = grid.soluteId[i];
          if (soluteId > 0) {
            const soluteDef = registry.get(soluteId);
            if (soluteDef) {
              // Blend from current colour toward solute's characteristic tint
              const sc = soluteDef.colour;
              r = Math.round(r + (sc[0] - r) * tint * 0.60);
              g = Math.round(g + (sc[1] - g) * tint * 0.60);
              b = Math.round(b + (sc[2] - b) * tint * 0.60);

              // CuSO₄(aq) — deepen the iconic blue with increasing concentration
              if (soluteDef.key === 'CUSO4') {
                r = Math.round(r * (1 - tint * 0.5));
                g = Math.round(g * (1 - tint * 0.3));
                b = Math.min(255, Math.round(b + tint * 60));
              }

              // pH indicator colour shift — purple→red (acid) or purple→blue (base)
              // Shift cue is encoded in the solute's pH-indicator tag.
              if (soluteDef.tags?.includes('ph-indicator') ||
                  soluteDef.tags?.includes('pH-indicator')) {
                // No direct shift here — indicator colour shift handled by ReactionEngine
                // effects. The tint above carries the identity.
              }
            }
          }
        }
      }

      // ── Radiation tint overlay (Phase 9.7.6) ───────────────────────────────
      // radiationFlux → fiery orange tint that lingers ~8 ticks after a fission
      // event.  Cherenkov blue (neutronFlux tint) was removed in Phase 9.7.7d —
      // neutron particles now render as pulsating cyan directly (see above).
      if (this._nuclearGrid) {
        const nuc  = this._nuclearGrid;
        const ax   = nuc.toNucX(i % grid.width);
        const ay   = nuc.toNucY(Math.floor(i / grid.width));
        if (nuc.inBounds(ax, ay)) {
          const ni = nuc.index(ax, ay);

          // Fiery orange from lingering radiation
          const radFlux = nuc.radiationFlux[ni];
          if (radFlux > NUCLEAR.RADIATION_TINT_THRESHOLD) {
            const alpha = Math.min(
              radFlux / NUCLEAR.RADIATION_TINT_SCALE,
              NUCLEAR.RADIATION_TINT_MAX_ALPHA
            );
            // Lerp toward (255, 100, 20) — deep orange fire
            r = Math.round(r + (255 - r) * alpha);
            g = Math.round(g + (100 - g) * alpha);
            b = Math.round(b + ( 20 - b) * alpha);
          }
        }
      }

      data[px]   = r;
      data[px+1] = g;
      data[px+2] = b;
      // alpha already 255
    }
  }

  _renderHeatMap() {
    const data     = this._imageData.data;
    const grid     = this._grid;
    const registry = this._registry;
    const size     = this._size;
    const matBuf   = grid.material;
    const tempBuf  = grid.temperature;

    for (let i = 0; i < size; i++) {
      const px = i * 4;
      if (matBuf[i] === MAT_EMPTY) {
        data[px] = BG_R; data[px+1] = BG_G; data[px+2] = BG_B;
        continue;
      }

      const temp    = tempBuf[i];
      const heatCol = heatMapColour(temp);

      // Blend: cold particles show mostly material colour (so you can still
      // identify what's there); hot particles shift strongly toward the heat ramp.
      // blend = 0 → pure material colour; blend = 1 → pure heat ramp.
      const blend = Math.min(1, Math.max(0.25, (temp - 20) / 1200));

      const def  = registry.get(matBuf[i]);
      const base = def ? def.colour : FALLBACK;

      data[px]   = Math.round(base[0] * (1 - blend) + heatCol[0] * blend);
      data[px+1] = Math.round(base[1] * (1 - blend) + heatCol[1] * blend);
      data[px+2] = Math.round(base[2] * (1 - blend) + heatCol[2] * blend);
    }
  }

  _renderPressureMap() {
    const data    = this._imageData.data;
    const grid    = this._grid;
    const registry = this._registry;
    const size    = this._size;
    const W       = grid.width;
    const ag      = this._airGrid;
    const scale   = ag ? ag.scale : 4;
    const agW     = ag ? ag.width  : 0;
    const agH     = ag ? ag.height : 0;

    const FALLBACK = [180, 180, 180];

    for (let i = 0; i < size; i++) {
      const px = i * 4;
      let pressure = 0;

      if (ag) {
        const x  = i % W;
        const y  = Math.floor(i / W);
        const ax = Math.floor(x / scale);
        const ay = Math.floor(y / scale);
        if (ax < agW && ay < agH) {
          pressure = ag.pressure[ay * agW + ax];
        }
      }

      const col = pressureMapColour(pressure);

      // Phase 7.9: composite particle silhouettes over the pressure field.
      // Non-empty cells blend 50% material colour + 50% pressure colour so
      // particle positions stay visible while the pressure field remains readable.
      if (grid.material[i] !== MAT_EMPTY) {
        const def  = registry.get(grid.material[i]);
        const base = def ? def.colour : FALLBACK;
        data[px]   = Math.round(base[0] * 0.5 + col[0] * 0.5);
        data[px+1] = Math.round(base[1] * 0.5 + col[1] * 0.5);
        data[px+2] = Math.round(base[2] * 0.5 + col[2] * 0.5);
      } else {
        data[px]   = col[0];
        data[px+1] = col[1];
        data[px+2] = col[2];
      }
      data[px+3] = 255;
    }
  }

  /**
   * Radiation flux map — shows the NuclearGrid radiationFlux field as a
   * false-colour heat map: black → deep green → bright green → yellow → white.
   *
   * Particle silhouettes are composited at 50% blend (same as pressure map)
   * so you can see what materials are sitting in the radiation field.
   *
   * Cells with flux below RADIATION_TINT_THRESHOLD render as background
   * colour to suppress noise-floor speckle.
   *
   * If NuclearGrid is not yet wired (null), falls back to background fill.
   */
  _renderRadMap() {
    const data     = this._imageData.data;
    const grid     = this._grid;
    const registry = this._registry;
    const size     = this._size;
    const W        = grid.width;
    const nuc      = this._nuclearGrid;
    const threshold = NUCLEAR.RADIATION_TINT_THRESHOLD;

    for (let i = 0; i < size; i++) {
      const px = i * 4;

      // Map particle coordinates to NuclearGrid air-space
      let col;
      if (nuc) {
        const x  = i % W;
        const y  = Math.floor(i / W);
        const ax = nuc.toNucX(x);
        const ay = nuc.toNucY(y);
        const flux = nuc.inBounds(ax, ay)
          ? nuc.radiationFlux[nuc.index(ax, ay)]
          : 0;

        col = flux > threshold ? radMapColour(flux) : [BG_R, BG_G, BG_B];
      } else {
        col = [BG_R, BG_G, BG_B];
      }

      // Composite particle silhouettes — 50/50 blend preserves identifiability
      if (grid.material[i] !== MAT_EMPTY) {
        const def  = registry.get(grid.material[i]);
        const base = def ? def.colour : FALLBACK;
        data[px]   = Math.round(base[0] * 0.5 + col[0] * 0.5);
        data[px+1] = Math.round(base[1] * 0.5 + col[1] * 0.5);
        data[px+2] = Math.round(base[2] * 0.5 + col[2] * 0.5);
      } else {
        data[px]   = col[0];
        data[px+1] = col[1];
        data[px+2] = col[2];
      }
      data[px+3] = 255;
    }
  }
}
