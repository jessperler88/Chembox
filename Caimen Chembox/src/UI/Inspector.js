/**
 * Caimen Chembox — Inspector.js
 *
 * Manages the right-side Inspector panel. Shows live cell data when the probe
 * tool is used and reaction detail when a reaction item is clicked (whether
 * from the "possible reactions" list or from ReactionLog.js).
 *
 * Panel states:
 *   IDLE    — no cell has been probed yet (#inspector-idle shown)
 *   CELL    — cell data is displayed (#inspector-content shown)
 *   REACTION — reaction education detail (#education-panel shown)
 *
 * Constructor:
 *   new Inspector(panelEl, engine, reactions)
 *     panelEl   — #inspector-panel aside element
 *     engine    — Engine instance (getCellInfo only)
 *     reactions — raw REACTIONS array from data/reactions.js (passed in from
 *                 main.js — no direct data import needed from this module)
 *
 * Public API (called by main.js to wire cross-module callbacks):
 *   inspector.probe(gx, gy)          — probe a cell and display its data
 *   inspector.showReaction(reaction) — display education panel for a reaction
 *   inspector.onReactionClick(cb)    — register callback fired when the user
 *                                      clicks a "possible reaction" item
 *
 * Architecture: zero imports from /core, /systems, or /reactions.
 */

import { STATE } from '../utils/constants.js';

// Human-readable state names
const STATE_NAMES = {
  [STATE.SOLID]:     'Solid',
  [STATE.LIQUID]:    'Liquid',
  [STATE.GAS]:       'Gas',
  [STATE.DISSOLVED]: 'Dissolved',
};

// Colour tints for reaction energy-change badges
const ENERGY_COLOUR = {
  'Exothermic':  'var(--amber)',
  'Endothermic': 'var(--blue)',
  'Neutral':     'var(--text-dim)',
};

export class Inspector {
  /**
   * @param {HTMLElement}                               panelEl
   * @param {import('../core/Engine.js').Engine}        engine
   * @param {Array<object>}                             reactions  REACTIONS array
   */
  constructor(panelEl, engine, reactions) {
    this._panel     = panelEl;
    this._engine    = engine;
    this._reactions = reactions;

    /** Callbacks registered by ReactionLog for two-way cross-wiring */
    this._reactionClickCallbacks = [];

    // ── Element refs ───────────────────────────────────────────────────────
    this._idle    = document.getElementById('inspector-idle');
    this._content = document.getElementById('inspector-content');
    this._eduPanel = document.getElementById('education-panel');

    // Cell data elements
    this._swatch   = document.getElementById('insp-swatch');
    this._name     = document.getElementById('insp-name');
    this._formula  = document.getElementById('insp-formula');
    this._category = document.getElementById('insp-category');
    this._state    = document.getElementById('insp-state');
    this._temp     = document.getElementById('insp-temp');
    this._density  = document.getElementById('insp-density');
    this._conc     = document.getElementById('insp-conc');
    this._desc     = document.getElementById('insp-desc');
    this._rxns     = document.getElementById('insp-reactions');

    // Education panel elements
    this._eduEq    = document.getElementById('edu-equation');
    this._eduType  = document.getElementById('edu-type');
    this._eduEnergy = document.getElementById('edu-energy');
    this._eduObs   = document.getElementById('edu-observations');

    // Back button — shown in panel header when education panel is open
    this._backBtn  = document.getElementById('insp-back');
    if (this._backBtn) {
      this._backBtn.addEventListener('click', () => {
        // Return to cell view if we have one, otherwise idle
        if (this._lastCellInfo) {
          this._liveProbeCoords = { gx: this._lastCellInfo.x, gy: this._lastCellInfo.y };
          this._setState('cell');
        } else {
          this._setState('idle');
        }
      });
    }

    /** Last probed cell info — used by back button to restore cell view */
    this._lastCellInfo = null;

    /** Live probe coords — set on probe(), cleared when leaving cell state */
    this._liveProbeCoords = null;

    this._setState('idle');
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Probe the cell at (gx, gy) and update the inspector panel.
   * Called by Tools.js on right-click or probe-tool click.
   * @param {number} gx
   * @param {number} gy
   */
  probe(gx, gy) {
    const info = this._engine.getCellInfo(gx, gy);

    if (!info.material) {
      this._liveProbeCoords = null;
      this._setState('idle');
      return;
    }

    this._lastCellInfo = info;
    this._liveProbeCoords = { gx, gy };
    this._populateCell(info);
    this._setState('cell');
  }

  /**
   * Called once per tick by main.js to update live temperature readout.
   * Only acts when a cell is being probed — keeps the temp value current
   * without re-probing the full cell.
   * @param {object} engine  Engine instance (passed in from main.js)
   */
  tick(engine) {
    if (!this._liveProbeCoords || this._currentState !== 'cell') return;
    const { gx, gy } = this._liveProbeCoords;
    const grid = engine.grid;
    if (grid.inBounds(gx, gy)) {
      const temp = grid.temperature[grid.index(gx, gy)];
      if (this._temp) this._temp.textContent = `${temp.toFixed(1)} °C`;
    }
  }

  /**
   * Display the education panel for a specific reaction.
   * Called by ReactionLog.js when a log entry is clicked, and internally
   * when a "possible reactions" item in the cell view is clicked.
   * @param {object} reaction  Reaction definition object from reactions.js
   */
  showReaction(reaction) {
    const edu = reaction.education ?? {};

    this._setText(this._eduEq,     edu.equation    ?? reaction.id);
    this._setText(this._eduType,   edu.type        ?? '—');
    this._setText(this._eduEnergy, edu.energyChange ?? '—');
    this._setText(this._eduObs,    edu.observations ?? '—');

    // Colour the energy value to match exo/endo theme
    if (this._eduEnergy) {
      this._eduEnergy.style.color =
        ENERGY_COLOUR[edu.energyChange] ?? 'var(--text-secondary)';
    }

    this._setState('reaction');
  }

  /**
   * Register a callback to be fired when the user clicks a reaction item
   * in the "Reactions Possible" list. Allows ReactionLog to stay in sync.
   * @param {function} cb  Receives the reaction object
   */
  onReactionClick(cb) {
    this._reactionClickCallbacks.push(cb);
  }

  // ── Panel state management ────────────────────────────────────────────────

  /**
   * Show one panel section and hide the others.
   * @param {'idle'|'cell'|'reaction'} state
   */
  _setState(state) {
    this._currentState = state;
    this._hide(this._idle);
    this._hide(this._content);
    this._hide(this._eduPanel);

    // Clear live probe when leaving cell view (idle or reaction panels)
    if (state === 'idle' || state === 'reaction') this._liveProbeCoords = null;

    // Back button only visible when education panel is shown
    if (this._backBtn) {
      if (state === 'reaction') {
        this._backBtn.removeAttribute('hidden');
      } else {
        this._backBtn.setAttribute('hidden', '');
      }
    }

    switch (state) {
      case 'idle':     this._show(this._idle);    break;
      case 'cell':     this._show(this._content); break;
      case 'reaction': this._show(this._eduPanel); break;
    }
  }

  _show(el) { if (el) el.removeAttribute('hidden'); }
  _hide(el) { if (el) el.setAttribute('hidden', ''); }

  // ── Cell data population ──────────────────────────────────────────────────

  /**
   * Fills all cell data fields from a getCellInfo() snapshot.
   * @param {object} info  Return value of engine.getCellInfo()
   */
  _populateCell(info) {
    const mat = info.material;

    // Swatch
    if (this._swatch) {
      const hex = '#' + mat.colour
        .map(c => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0'))
        .join('');
      this._swatch.style.background = hex;
      this._swatch.style.boxShadow  = `0 0 8px ${hex}66`;
    }

    // Header
    this._setText(this._name,     mat.displayName);
    this._setText(this._formula,  mat.formula);

    // Data grid
    this._setText(this._category, mat.category?.toUpperCase() ?? '—');
    this._setText(this._state,    STATE_NAMES[info.state] ?? String(info.state));
    this._setText(this._temp,     `${info.temperature?.toFixed(1) ?? '—'} °C`);
    this._setText(this._density,  mat.density != null ? String(mat.density) : '—');
    this._setText(this._conc,     `${((info.concentration ?? 1) * 100).toFixed(0)}%`);

    // Description
    this._setText(this._desc, mat.description ?? '—');

    // Possible reactions list
    this._buildReactionList(mat);
  }

  // ── Reaction list ─────────────────────────────────────────────────────────

  /**
   * Builds the "Reactions Possible" list for the given material.
   * Checks each reaction definition to see whether reactantA or reactantB
   * would match this material via tag or key.
   * @param {object} mat  Material definition from registry
   */
  _buildReactionList(mat) {
    if (!this._rxns) return;
    this._rxns.innerHTML = '';

    const matching = this._findMatchingReactions(mat);

    if (matching.length === 0) {
      this._rxns.innerHTML =
        '<span style="font-family:var(--font-mono);font-size:11px;color:var(--text-dim)">None observed for this material.</span>';
      return;
    }

    for (const reaction of matching) {
      const item = this._buildReactionItem(reaction);
      this._rxns.appendChild(item);
    }
  }

  /**
   * Returns every reaction definition where reactantA or reactantB would
   * match the given material (by tag or key).
   * Mirrors the ReactionEngine's _matchesSpec logic without importing it.
   * @param {object} mat
   * @returns {Array<object>}
   */
  _findMatchingReactions(mat) {
    return this._reactions.filter(rxn => {
      return this._specMatches(rxn.reactantA, mat)
          || this._specMatches(rxn.reactantB, mat);
    });
  }

  /**
   * Returns true if a reactant spec matches a material definition.
   * @param {{ tag?: string, key?: string }} spec
   * @param {object} mat
   */
  _specMatches(spec, mat) {
    if (!spec) return false;
    if (spec.key) return mat.key === spec.key;
    if (spec.tag) return Array.isArray(mat.tags) && mat.tags.includes(spec.tag);
    return false;
  }

  /**
   * Creates a single clickable .insp-reaction-item button.
   * @param {object} reaction
   * @returns {HTMLButtonElement}
   */
  _buildReactionItem(reaction) {
    const edu        = reaction.education ?? {};
    const energyKey  = edu.energyChange ?? 'Neutral';
    const dotColour  = ENERGY_COLOUR[energyKey] ?? 'var(--text-dim)';

    const item = document.createElement('button');
    item.className = 'insp-reaction-item';
    item.innerHTML = `
      <span class="insp-reaction-dot" style="background:${dotColour};"></span>
      <span>${edu.equation ?? reaction.id}</span>
    `;
    item.title = edu.type ?? reaction.id;

    item.addEventListener('click', () => {
      this.showReaction(reaction);
      // Notify any registered listeners (e.g. ReactionLog highlighting)
      for (const cb of this._reactionClickCallbacks) cb(reaction);
    });

    return item;
  }

  // ── Utility ───────────────────────────────────────────────────────────────

  /**
   * Safe inner-text setter — no-ops on null elements.
   * @param {HTMLElement|null} el
   * @param {string} text
   */
  _setText(el, text) {
    if (el) el.textContent = text;
  }
}
