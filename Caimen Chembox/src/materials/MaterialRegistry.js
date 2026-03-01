/**
 * Caimen Chembox — materials/MaterialRegistry.js
 *
 * Indexes material definitions from data/materials.js into three Maps
 * for fast lookup by ID (hot path — called every frame by Renderer),
 * by string key (used by ReactionEngine when spawning products), and
 * by tag (used by ReactionEngine to find reactant candidates).
 *
 * Architecture rules:
 *   - This is the only file that imports from data/materials.js.
 *   - The UI and systems access materials only through this registry.
 *   - Engine.registry is the single shared instance.
 */

import { MATERIALS } from '../data/materials.js';

export class MaterialRegistry {
  constructor() {
    /** @type {Map<number, object>}  ID → definition */
    this._byId  = new Map();

    /** @type {Map<string, object>}  KEY → definition */
    this._byKey = new Map();

    /** @type {Map<string, object[]>}  tag → array of definitions */
    this._byTag = new Map();

    // Populate from the data file
    for (const def of MATERIALS) {
      this._register(def);
    }
  }

  // ── Internal registration ─────────────────────────────────────────────────

  /**
   * Index a single definition into all three Maps.
   * Called at construction for each entry in MATERIALS.
   * @param {object} def
   */
  _register(def) {
    // Validate required fields in development
    if (def.id === undefined || !def.key) {
      console.warn('[MaterialRegistry] Skipping invalid definition:', def);
      return;
    }

    this._byId.set(def.id, def);
    this._byKey.set(def.key, def);

    for (const tag of (def.tags ?? [])) {
      if (!this._byTag.has(tag)) {
        this._byTag.set(tag, []);
      }
      this._byTag.get(tag).push(def);
    }
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Look up a material by numeric ID.
   * This is the hot path — called by Renderer for every non-empty cell every frame.
   * Returns undefined for unknown IDs (caller should guard or use MAT_EMPTY check).
   *
   * @param {number} id
   * @returns {object|undefined}
   */
  get(id) {
    return this._byId.get(id);
  }

  /**
   * Look up a material by its string key (e.g. 'WATER', 'HCL').
   * Used by ReactionEngine when spawning product cells.
   *
   * @param {string} key
   * @returns {object|undefined}
   */
  getByKey(key) {
    return this._byKey.get(key);
  }

  /**
   * Return all materials that carry a given tag.
   * Used by ReactionEngine for data-driven reactant matching.
   * Returns an empty array (not undefined) if the tag is unknown.
   *
   * @param {string} tag  e.g. 'acid', 'aqueous', 'metal'
   * @returns {object[]}
   */
  getByTag(tag) {
    return this._byTag.get(tag) ?? [];
  }

  /**
   * Manually register an additional material definition at runtime.
   * Future extension hook — not used in Phases 2–8, but kept here so
   * the API is stable for plugin/mod use cases.
   *
   * @param {object} def  Must include at minimum: id, key, tags[]
   */
  register(def) {
    if (this._byId.has(def.id)) {
      console.warn(`[MaterialRegistry] ID ${def.id} already registered — overwriting.`);
    }
    this._register(def);
  }

  /**
   * Return every registered material definition as an array.
   * Used by Palette.js to build the material list, and by Inspector.js
   * to show possible reactions for the current cell.
   *
   * @returns {object[]}
   */
  all() {
    return Array.from(this._byId.values());
  }

  /**
   * Return the total count of registered materials.
   * Used by the palette count badge in the HUD.
   *
   * @returns {number}
   */
  get count() {
    return this._byId.size;
  }
}
