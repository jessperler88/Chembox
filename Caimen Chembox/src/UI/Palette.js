/**
 * Caimen Chembox — Palette.js
 *
 * Builds and manages the material selection panel (left sidebar).
 *
 * Responsibilities:
 *   - Reads MaterialRegistry.all() and groups materials by category
 *   - Generates .material-btn DOM elements with swatch, name, formula, state badge
 *   - Tracks and updates the active (selected) material button
 *   - Drives the search/filter input
 *   - Calls engine.setActiveMaterial(id) on button click
 *
 * Constructor:
 *   new Palette(containerEl, registry, engine)
 *     containerEl — the #palette-categories div (category groups injected here)
 *     registry    — MaterialRegistry instance (read-only, never written)
 *     engine      — Engine instance (setActiveMaterial only)
 *
 * Architecture: imports only from /utils. Never touches /core, /systems,
 * /reactions, or /render directly.
 */

import { STATE } from '../utils/constants.js';

// Human-readable state labels keyed by STATE enum values
const STATE_NAMES = {
  [STATE.SOLID]:     'solid',
  [STATE.LIQUID]:    'liquid',
  [STATE.GAS]:       'gas',
  [STATE.DISSOLVED]: 'dissolved',
};

export class Palette {
  /**
   * @param {HTMLElement}           containerEl  #palette-categories div
   * @param {import('../materials/MaterialRegistry.js').MaterialRegistry} registry
   * @param {import('../core/Engine.js').Engine}                          engine
   */
  constructor(containerEl, registry, engine) {
    this._container  = containerEl;
    this._registry   = registry;
    this._engine     = engine;

    /** @type {HTMLButtonElement|null} */
    this._activeBtn  = null;

    this._build();
    this._bindSearch();
    this._updateCount();
  }

  // ── Build ─────────────────────────────────────────────────────────────────

  /**
   * Reads registry.all(), groups by category, and injects DOM into the
   * container element. Called once at construction.
   */
  _build() {
    const grouped = new Map();

    for (const mat of this._registry.all()) {
      if (mat.paletteHidden) continue;   // tool-only materials (e.g. Plasma)
      if (!grouped.has(mat.category)) grouped.set(mat.category, []);
      grouped.get(mat.category).push(mat);
    }

    for (const [cat, items] of grouped) {
      const group = this._buildCategoryGroup(cat, items);
      this._container.appendChild(group);
    }
  }

  /**
   * Creates a collapsible category group containing all material buttons
   * for that category.
   * @param {string}   cat   Category name (e.g. 'acid', 'metal')
   * @param {object[]} items Material definition objects
   * @returns {HTMLDivElement}
   */
  _buildCategoryGroup(cat, items) {
    const group = document.createElement('div');
    group.className = 'palette-category';

    // ── Header (click to collapse) ──────────────────────────────────────
    const header = document.createElement('div');
    header.className = 'palette-category-header';
    header.innerHTML = `
      <span class="palette-category-name">${cat.toUpperCase()}</span>
      <span class="palette-category-chevron">▾</span>
    `;
    header.addEventListener('click', () => group.classList.toggle('collapsed'));

    // ── Material list ────────────────────────────────────────────────────
    const itemList = document.createElement('div');
    itemList.className = 'palette-category-items';

    for (const mat of items) {
      itemList.appendChild(this._buildMaterialBtn(mat));
    }

    group.appendChild(header);
    group.appendChild(itemList);
    return group;
  }

  /**
   * Builds a single material button element.
   * Uses CSS classes already defined in palette.css.
   * @param {object} mat  Material definition from materials.js
   * @returns {HTMLButtonElement}
   */
  _buildMaterialBtn(mat) {
    // Hex colour for swatch background + glow
    const hex = '#' + mat.colour
      .map(c => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0'))
      .join('');

    const stateName = STATE_NAMES[mat.defaultState] ?? 'solid';

    const btn = document.createElement('button');
    btn.className    = 'material-btn';
    btn.dataset.key  = mat.key;
    btn.dataset.name = mat.displayName.toLowerCase();
    btn.dataset.id   = String(mat.id);

    btn.innerHTML = `
      <span class="material-swatch"
            style="background:${hex}; box-shadow:0 0 5px ${hex}66;"></span>
      <span class="material-info">
        <span class="material-display-name">${mat.displayName}</span>
        <span class="material-formula">${mat.formula}</span>
      </span>
      <span class="material-state ${stateName}">${stateName.slice(0, 3).toUpperCase()}</span>
    `;

    btn.addEventListener('click', () => {
      this._setActive(btn);
      this._engine.setActiveMaterial(mat.id);
    });

    return btn;
  }

  // ── Active state management ───────────────────────────────────────────────

  /**
   * Moves the .active class to the given button.
   * Calling with null clears the active state entirely.
   * @param {HTMLButtonElement|null} btn
   */
  _setActive(btn) {
    if (this._activeBtn) this._activeBtn.classList.remove('active');
    this._activeBtn = btn;
    if (btn) btn.classList.add('active');
  }

  /**
   * Programmatically select a material by ID (e.g. from a scenario loader).
   * @param {number} matId
   */
  selectById(matId) {
    const btn = this._container.querySelector(`.material-btn[data-id="${matId}"]`);
    if (btn) {
      this._setActive(btn);
      this._engine.setActiveMaterial(matId);
    }
  }

  // ── Search / filter ───────────────────────────────────────────────────────

  /**
   * Binds the #palette-search-input element.
   * Filters by displayName (lowercase) and material key.
   * Hides/shows buttons with the .hidden class (defined in palette.css).
   */
  _bindSearch() {
    const input = document.getElementById('palette-search-input');
    if (!input) return;

    input.addEventListener('input', () => {
      const q = input.value.toLowerCase().trim();
      this._container.querySelectorAll('.material-btn').forEach(btn => {
        const match = !q
          || btn.dataset.name.includes(q)
          || btn.dataset.key.toLowerCase().includes(q);
        btn.classList.toggle('hidden', !match);
      });
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Updates the #palette-count badge to show the current material count.
   */
  _updateCount() {
    const el = document.getElementById('palette-count');
    if (el) el.textContent = this._registry.count;
  }
}
