/**
 * Caimen Chembox — Tools.js
 *
 * Owns all mouse/pointer interaction with the simulation canvas, the tool
 * selector buttons, the brush-size slider, and the live HUD readouts that
 * depend on cursor position (coordinates, cell temperature).
 *
 * Responsibilities:
 *   - Converts screen pixels → grid coordinates on every pointer event
 *   - Routes mousedown / mousemove drag to engine.applyTool(gx, gy)
 *   - Right-click on canvas → engine.getCellInfo() → console probe output
 *   - .tool-btn click → engine.setActiveTool(name)
 *   - #brush-size slider → engine.setBrushSize(size)
 *   - Live updates: #coord-x, #coord-y, #hud-cell-val, #hud-temp-val
 *
 * Constructor:
 *   new Tools(canvas, engine)
 *     canvas — the #sim-canvas element (pointer events land here)
 *     engine — Engine instance (applyTool, setActiveTool, setBrushSize,
 *              getCellInfo, grid — all accessed via engine)
 *
 * Zoom awareness:
 *   Coordinate conversion uses canvas.getBoundingClientRect() every event,
 *   so it automatically stays accurate regardless of CSS zoom level — the
 *   displayed width is always read from the live bounding rect.
 *
 * Architecture: imports only from /utils. Never touches /core, /systems,
 * /reactions, or /render directly.
 */

import { GRID_WIDTH, GRID_HEIGHT, WALL_MATERIAL, NUCLEAR } from '../utils/constants.js';

export class Tools {
  /**
   * @param {HTMLCanvasElement}                     canvas
   * @param {import('../core/Engine.js').Engine}    engine
   */
  constructor(canvas, engine) {
    this._canvas = canvas;
    this._engine = engine;

    /** Whether the primary mouse button is held down over the canvas */
    this._isDrawing = false;

    // ── HUD element refs (null-safe — looked up once at construction) ────
    this._coordX        = document.getElementById('coord-x');
    this._coordY        = document.getElementById('coord-y');
    this._cellVal       = document.getElementById('hud-cell-val');
    this._tempVal       = document.getElementById('hud-temp-val');
    this._waveEnergyVal = document.getElementById('hud-wave-energy-val');  // phase 9.7.4
    this._radiationVal  = document.getElementById('hud-radiation-val');    // phase 9.7.5

    this._bindToolButtons();
    this._bindBrushSlider();
    this._bindBlastSlider();
    this._bindCanvas();
  }

  // ── Tool button wiring ────────────────────────────────────────────────────

  /**
   * Binds all .tool-btn elements.
   * Moves the .active class on click and notifies the engine.
   */
  _bindToolButtons() {
    const toolBtns     = document.querySelectorAll('.tool-btn');
    const blastPowerRow = document.getElementById('blast-power-row');

    toolBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        toolBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._engine.setActiveTool(btn.dataset.tool);

        // Show blast power slider only when blast tool is selected
        if (blastPowerRow) {
          blastPowerRow.classList.toggle('visible', btn.dataset.tool === 'blast');
        }
      });
    });
  }

  // ── Brush size slider ─────────────────────────────────────────────────────

  /**
   * Binds #brush-size range input.
   * Reflects value to #brush-size-val and notifies the engine.
   */
  _bindBrushSlider() {
    const slider  = document.getElementById('brush-size');
    const readout = document.getElementById('brush-size-val');
    if (!slider) return;

    slider.addEventListener('input', () => {
      const v = parseInt(slider.value, 10);
      if (readout) readout.textContent = v;
      this._engine.setBrushSize(v);
    });
  }

  // ── Blast power slider ────────────────────────────────────────────────────

  /**
   * Binds #blast-power range input.
   * Slider value is raw pressure units; the readout converts to MPa-equivalent
   * via WALL_MATERIAL.PRESSURE_TO_MPA so the user sees a meaningful MPa figure.
   * Range: 5 (≈3.5 MPa, light nudge) → 171 (≈120 MPa, maximum shockwave).
   */
  _bindBlastSlider() {
    const slider  = document.getElementById('blast-power');
    const readout = document.getElementById('blast-power-val');
    if (!slider) return;

    const toMPa = v => Math.round(v * WALL_MATERIAL.PRESSURE_TO_MPA);

    // Initialise readout and engine from the slider's HTML default
    if (readout) readout.textContent = `${toMPa(parseInt(slider.value, 10))} MPa`;
    this._engine.setBlastPower(parseInt(slider.value, 10));

    slider.addEventListener('input', () => {
      const v = parseInt(slider.value, 10);
      if (readout) readout.textContent = `${toMPa(v)} MPa`;
      this._engine.setBlastPower(v);
    });
  }

  // ── Canvas pointer events ─────────────────────────────────────────────────

  _bindCanvas() {
    const canvas = this._canvas;

    canvas.addEventListener('mousedown', (e) => {
      this._isDrawing = true;
      const { gx, gy } = this._canvasToGrid(e);

      if (e.button === 2) {
        // Right-click → probe (read-only, console output)
        this._probe(gx, gy);
      } else {
        this._engine.applyTool(gx, gy);
      }
    });

    canvas.addEventListener('mousemove', (e) => {
      const { gx, gy } = this._canvasToGrid(e);
      this._updateHUD(gx, gy);
      if (this._isDrawing) this._engine.applyTool(gx, gy);
    });

    canvas.addEventListener('mouseup', () => {
      this._isDrawing = false;
      this._engine.resetBlastRing();   // each click starts a fresh shockwave from r=1
    });

    canvas.addEventListener('mouseleave', () => {
      this._isDrawing = false;
      this._engine.resetBlastRing();
      this._clearHUD();
    });

    // Suppress the browser context menu so right-click reaches our handler
    canvas.addEventListener('contextmenu', e => e.preventDefault());
  }

  // ── Coordinate conversion ─────────────────────────────────────────────────

  /**
   * Converts a mouse event's client position into grid cell coordinates.
   *
   * Uses getBoundingClientRect() on every call so CSS zoom changes are
   * automatically accounted for — no stored scale factor needed.
   *
   * @param   {MouseEvent} e
   * @returns {{ gx: number, gy: number }}
   */
  _canvasToGrid(e) {
    const rect = this._canvas.getBoundingClientRect();
    return {
      gx: Math.floor((e.clientX - rect.left)  * (GRID_WIDTH  / rect.width)),
      gy: Math.floor((e.clientY - rect.top)   * (GRID_HEIGHT / rect.height)),
    };
  }

  // ── Probe (right-click read-only inspect) ─────────────────────────────────

  /**
   * Reads cell info via engine.getCellInfo() and logs to the console.
   * Inspector.js (Phase 7 module 3) will take over panel population.
   * @param {number} gx
   * @param {number} gy
   */
  _probe(gx, gy) {
    const info = this._engine.getCellInfo(gx, gy);
    if (info.material) {
      console.log(
        `[Chembox] Probe (${gx},${gy}): ${info.material.displayName}` +
        ` | tags: ${info.material.tags.join(', ')}` +
        ` | temp: ${info.temperature?.toFixed(1)}°C` +
        ` | state: ${info.stateName ?? info.state}`
      );
    } else {
      console.log(`[Chembox] Probe (${gx},${gy}): empty`);
    }
  }

  // ── HUD helpers ───────────────────────────────────────────────────────────

  /**
   * Updates coordinate, temperature, and wave energy readouts in the topbar HUD.
   * Reads temperature directly from engine.grid (exposed public property).
   * Wave energy is sampled via engine.getWaveEnergyAt() (phase 9.7.4).
   * @param {number} gx
   * @param {number} gy
   */
  _updateHUD(gx, gy) {
    if (this._coordX)  this._coordX.textContent  = gx;
    if (this._coordY)  this._coordY.textContent  = gy;
    if (this._cellVal) this._cellVal.textContent  = `${gx},${gy}`;

    const grid = this._engine.grid;
    if (this._tempVal && grid.inBounds(gx, gy)) {
      this._tempVal.textContent =
        grid.temperature[grid.index(gx, gy)].toFixed(0);
    }

    // Wave energy hover readout — shows MPa-equivalent of local wave intensity.
    // Stays at '—' when below the noise floor so it doesn't flicker at idle.
    if (this._waveEnergyVal) {
      const energy = this._engine.getWaveEnergyAt(gx, gy);
      if (energy > 0.5) {
        const displayMPa = (Math.sqrt(energy) * WALL_MATERIAL.PRESSURE_TO_MPA).toFixed(1);
        this._waveEnergyVal.textContent = `${displayMPa} MPa`;
      } else {
        this._waveEnergyVal.textContent = '—';
      }
    }

    // Radiation HUD readout — shows μSv/hr-equivalent at cursor.
    // Phase 9.7.5: reads radiationFlux from NuclearGrid via engine.getNuclearAt().
    // Stays at '—' below the noise floor.  Active in 9.7.6+ once emitters exist.
    if (this._radiationVal) {
      const { radiationFlux } = this._engine.getNuclearAt(gx, gy);
      if (radiationFlux > NUCLEAR.MIN_FLUX_THRESHOLD) {
        const displayUSv = (radiationFlux * NUCLEAR.RADIATION_TO_USV).toFixed(0);
        this._radiationVal.textContent = `${displayUSv} μSv/h`;
      } else {
        this._radiationVal.textContent = '—';
      }
    }
  }

  /**
   * Resets all HUD readouts to the idle dash state (cursor left canvas).
   */
  _clearHUD() {
    if (this._coordX)        this._coordX.textContent        = '—';
    if (this._coordY)        this._coordY.textContent        = '—';
    if (this._cellVal)       this._cellVal.textContent       = '—';
    if (this._waveEnergyVal) this._waveEnergyVal.textContent = '—';
    if (this._radiationVal)  this._radiationVal.textContent  = '—';
  }
}
