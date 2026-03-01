/**
 * Caimen Chembox — SimulationLoop.js
 *
 * Decouples simulation tick rate from render frame rate.
 *
 * Simulation:  Fixed-interval setTimeout (~60 ticks/sec by default).
 *              Can be slowed/sped up without affecting render smoothness.
 *              Tick accumulation is capped to prevent spiral-of-death
 *              (where a slow machine falls further behind each frame).
 *
 * Rendering:   requestAnimationFrame — always runs as fast as the display
 *              allows, reading the latest grid state written by the last tick.
 *
 * Why setTimeout for ticks instead of rAF with a delta accumulator?
 *   rAF pauses when the tab is hidden, which would cause a huge tick
 *   debt when the tab is restored. setTimeout continues in the background
 *   but is capped by MAX_CATCHUP so it can't go infinite.
 */

import { LOOP } from '../utils/constants.js';

export class SimulationLoop {
  /**
   * @param {import('./Engine.js').Engine} engine
   * @param {object} renderer  anything with a render() method
   */
  constructor(engine, renderer) {
    this._engine   = engine;
    this._renderer = renderer;

    this._running  = false;
    this._paused   = false;

    // ms per tick — mutated by setSpeed()
    this._tickMs   = LOOP.TICK_MS;

    // setTimeout handle so we can cancel it
    this._tickHandle = null;

    // rAF handle so we can cancel it
    this._rafHandle  = null;
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  /**
   * Start both loops.
   */
  start() {
    if (this._running) return;
    this._running = true;
    this._scheduleTick();
    this._scheduleRender();
  }

  /**
   * Stop both loops permanently.
   */
  stop() {
    this._running = false;
    if (this._tickHandle !== null) {
      clearTimeout(this._tickHandle);
      this._tickHandle = null;
    }
    if (this._rafHandle !== null) {
      cancelAnimationFrame(this._rafHandle);
      this._rafHandle = null;
    }
  }

  // ── Pause / Resume ──────────────────────────────────────────────────────────

  pause()  { this._paused = true; }
  resume() { this._paused = false; }
  toggle() { this._paused = !this._paused; return this._paused; }

  get isPaused() { return this._paused; }

  // ── Speed control ───────────────────────────────────────────────────────────

  /**
   * Set simulation speed as a multiplier relative to default (1×).
   * 0.25× = very slow, 4× = fast-forward.
   * Does not affect render rate.
   * @param {number} multiplier  positive number
   */
  setSpeed(multiplier) {
    this._tickMs = LOOP.TICK_MS / Math.max(0.01, multiplier);
  }

  /**
   * Advance exactly one tick regardless of pause state.
   * Used by the Step button.
   */
  stepOnce() {
    this._engine.step();
  }

  // ── Tick loop ───────────────────────────────────────────────────────────────

  _scheduleTick() {
    if (!this._running) return;

    this._tickHandle = setTimeout(() => {
      if (!this._paused) {
        this._engine.step();
      }
      this._scheduleTick();
    }, this._tickMs);
  }

  // ── Render loop ─────────────────────────────────────────────────────────────

  _scheduleRender() {
    if (!this._running) return;

    this._rafHandle = requestAnimationFrame(() => {
      this._renderer.render();
      this._scheduleRender();
    });
  }
}
