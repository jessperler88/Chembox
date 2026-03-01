/**
 * Caimen Chembox — HUD.js
 *
 * Owns all topbar simulation controls and the tick/status readouts.
 *
 * Responsibilities:
 *   - Pause / Resume button (#btn-pause) — toggles loop and updates status pill
 *   - Step button (#btn-step) — advances one tick regardless of pause state
 *   - Clear button (#btn-clear) — clears the grid and resets tick display
 *   - Speed slider (#speed-slider / #speed-val) — mutates loop tick interval
 *   - Tick counter (#hud-tick-val) — updates every 10 ticks via engine.onTick()
 *   - The status pill (.status-dot / .status-label) reflects running/paused state
 *
 * Temperature and coordinate readouts (#hud-temp-val, #coord-x, #coord-y) are
 * owned by Tools.js since they depend on live mouse position — not wired here.
 *
 * Constructor:
 *   new HUD(loop, engine)
 *     loop   — SimulationLoop instance (pause, resume, toggle, stepOnce, setSpeed)
 *     engine — Engine instance (clearGrid, onTick)
 *
 * Architecture: zero imports from /core, /systems, /reactions, or /render.
 */

export class HUD {
  /**
   * @param {import('../core/SimulationLoop.js').SimulationLoop} loop
   * @param {import('../core/Engine.js').Engine}                 engine
   */
  constructor(loop, engine) {
    this._loop   = loop;
    this._engine = engine;

    // ── Element refs ───────────────────────────────────────────────────────
    this._btnPause    = document.getElementById('btn-pause');
    this._btnStep     = document.getElementById('btn-step');
    this._btnClear    = document.getElementById('btn-clear');
    this._speedSlider = document.getElementById('speed-slider');
    this._speedVal    = document.getElementById('speed-val');
    this._tickVal     = document.getElementById('hud-tick-val');
    this._statusLabel = document.querySelector('.status-label');
    this._statusDot   = document.querySelector('.status-dot');

    this._bindPause();
    this._bindStep();
    this._bindClear();
    this._bindSpeed();
    this._bindTickCounter();
  }

  // ── Pause / Resume ────────────────────────────────────────────────────────

  _bindPause() {
    if (!this._btnPause) return;

    this._btnPause.addEventListener('click', () => {
      const paused = this._loop.toggle();
      this._applyPauseState(paused);
    });
  }

  /**
   * Syncs the status pill and button appearance to the current pause state.
   * @param {boolean} paused
   */
  _applyPauseState(paused) {
    if (this._statusLabel) {
      this._statusLabel.textContent = paused ? 'PAUSED' : 'RUNNING';
    }

    if (this._statusDot) {
      this._statusDot.style.background         = paused ? 'var(--amber)' : '';
      this._statusDot.style.boxShadow          = paused ? '0 0 6px var(--amber)' : '';
      this._statusDot.style.animationPlayState = paused ? 'paused' : '';
    }

    // Keep the pause button appearance in sync with its state
    if (this._btnPause) {
      this._btnPause.classList.toggle('active', paused);
      this._btnPause.title = paused ? 'Resume simulation' : 'Pause simulation';
    }
  }

  // ── Step ──────────────────────────────────────────────────────────────────

  _bindStep() {
    if (!this._btnStep) return;

    this._btnStep.addEventListener('click', () => {
      this._loop.stepOnce();
      // Update tick display immediately — doesn't wait for the next onTick batch
      if (this._tickVal) this._tickVal.textContent = this._engine.tick;
    });
  }

  // ── Clear ─────────────────────────────────────────────────────────────────

  _bindClear() {
    if (!this._btnClear) return;

    this._btnClear.addEventListener('click', () => {
      this._engine.clearGrid();
      if (this._tickVal) this._tickVal.textContent = '0';
    });
  }

  // ── Speed slider ──────────────────────────────────────────────────────────

  _bindSpeed() {
    if (!this._speedSlider) return;

    this._speedSlider.addEventListener('input', () => {
      const v = parseFloat(this._speedSlider.value);
      if (this._speedVal) this._speedVal.textContent = `${v}×`;
      this._loop.setSpeed(v);
    });
  }

  // ── Tick counter ──────────────────────────────────────────────────────────

  /**
   * Registers an engine.onTick() callback that updates the tick display
   * every 10 ticks. Runs on the simulation thread — no rAF dependency.
   */
  _bindTickCounter() {
    this._engine.onTick((eng) => {
      if (eng.tick % 10 === 0 && this._tickVal) {
        this._tickVal.textContent = eng.tick;
      }
    });
  }
}
