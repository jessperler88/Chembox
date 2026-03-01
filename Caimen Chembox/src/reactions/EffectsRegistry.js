/**
 * Caimen Chembox — reactions/EffectsRegistry.js
 *
 * Maps effect name strings (the `effects` array in each reaction definition)
 * to handler functions. The handlers are called by code that listens to
 * ReactionEngine's 'reaction' events — currently the stub listener in main.js,
 * and in Phase 5 by EffectsLayer.js which runs real visual particles.
 *
 * Architecture role:
 *   - Decouples reaction data (which just names effects) from visual/physical
 *     implementation (which lives in the render layer).
 *   - Phase 5 will call registry.register('bubble', realBubbleHandler) to
 *     replace these stubs without touching any reaction data or engine code.
 *   - Phase 4 registers stub handlers so the registry is live and the API is
 *     stable; nothing breaks if a handler is missing.
 *
 * Usage:
 *   const fx = new EffectsRegistry();
 *   fx.registerDefaults();
 *
 *   reactionEngine.addEventListener('reaction', ({ detail }) => {
 *     for (const name of detail.reaction.effects ?? []) {
 *       fx.trigger(name, detail.x, detail.y);
 *     }
 *   });
 *
 * Phase 5 replacement pattern:
 *   fx.register('bubble', (x, y, ctx) => {
 *     particlePool.spawn({ x, y, type: 'bubble', ... });
 *   });
 */

export class EffectsRegistry {

  constructor() {
    /** @type {Map<string, Function>} */
    this._handlers = new Map();
  }

  // ── Registration ────────────────────────────────────────────────────────────

  /**
   * Register a handler for an effect name.
   * Calling register() on an already-registered name replaces the handler.
   * @param {string}   name  effect key from reactions.js (e.g. 'bubble')
   * @param {Function} fn    handler(x, y, extraContext?) called on trigger
   */
  register(name, fn) {
    this._handlers.set(name, fn);
  }

  // ── Trigger ─────────────────────────────────────────────────────────────────

  /**
   * Trigger a named effect. No-ops gracefully if the handler is missing.
   * @param {string} name
   * @param {number} x   grid x-coordinate of the reaction
   * @param {number} y   grid y-coordinate of the reaction
   * @param {*}      [ctx]  optional extra data (e.g. canvas context, grid ref)
   */
  trigger(name, x, y, ctx) {
    const fn = this._handlers.get(name);
    if (fn) fn(x, y, ctx);
  }

  /**
   * Trigger all effects listed in a reaction's effects array.
   * Convenience method for the common listener pattern.
   * @param {string[]} effectNames
   * @param {number}   x
   * @param {number}   y
   * @param {*}        [ctx]
   */
  triggerAll(effectNames, x, y, ctx) {
    if (!effectNames) return;
    for (const name of effectNames) {
      this.trigger(name, x, y, ctx);
    }
  }

  // ── Default stubs ────────────────────────────────────────────────────────────

  /**
   * Register stub handlers for all Phase 4 effect names.
   * These are intentionally no-ops — Phase 5 EffectsLayer.js will replace them
   * with real particle animations by calling register() again.
   *
   * Stub bodies are comments describing the intended Phase 5 behaviour.
   */
  registerDefaults() {
    // Rising gas bubble sprites — H₂ shooting up, CO₂ drifting
    this.register('bubble', (_x, _y) => {
      // Phase 5: spawn upward-moving bubble particle at (x, y)
    });

    // Solid surface crumbles as it dissolves into liquid
    this.register('dissolve-solid', (_x, _y) => {
      // Phase 5: spawn short-lived disintegration particle shower
    });

    // Brief temperature-flash glow — marks exothermic events
    this.register('heat-flash', (_x, _y) => {
      // Phase 5: render a warm amber ring that fades over ~8 frames
    });

    // White clouding at interface — precipitation mixing visual
    this.register('cloud', (_x, _y) => {
      // Phase 5: splatter white opacity burst expanding from (x, y)
    });

    // Colour-shift overlay — displacement redox blue → brown fade
    this.register('colour-change', (_x, _y) => {
      // Phase 5: animate pixel tint transition from CuSO₄ blue → Cu brown
    });
  }

  // ── Inspection ──────────────────────────────────────────────────────────────

  /** Returns the names of all currently registered effects. */
  get registeredEffects() {
    return [...this._handlers.keys()];
  }
}
