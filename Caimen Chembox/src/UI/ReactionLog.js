/**
 * Caimen Chembox — ReactionLog.js
 *
 * Manages the scrolling reaction event log below the canvas.
 *
 * Responsibilities:
 *   - Subscribes to reactionEngine's 'reaction' CustomEvent
 *   - Builds .log-entry elements (equation + energy badge) and prepends them
 *   - Caps the list at LOG_MAX entries, removing the oldest
 *   - Groups rapid repeat reactions into a single entry with an incrementing
 *     count badge rather than flooding the list with duplicates
 *   - Wires the CLR button (#log-clear)
 *   - Fires onEntryClick callbacks when an entry is clicked (cross-wires with
 *     Inspector.showReaction() in main.js)
 *
 * Constructor:
 *   new ReactionLog(containerEl, reactionEngine)
 *     containerEl   — #reaction-log-entries div
 *     reactionEngine — ReactionEngine EventTarget instance
 *
 * Public API:
 *   log.onEntryClick(cb) — register a callback receiving a reaction object,
 *                          fired when the user clicks any log entry
 *
 * Architecture: zero imports from /core, /systems, or /reactions.
 */

const LOG_MAX        = 50;    // maximum entries before oldest is removed
const DEDUP_WINDOW   = 5000;  // ms within which identical reactions merge

// Maps education.energyChange string to the CSS modifier class in main.css
const ENERGY_BADGE_CLASS = {
  'Exothermic':  'exothermic',
  'Endothermic': 'endothermic',
  'Neutral':     '',
};

export class ReactionLog {
  /**
   * @param {HTMLElement} containerEl   #reaction-log-entries
   * @param {EventTarget} reactionEngine  ReactionEngine instance
   */
  constructor(containerEl, reactionEngine) {
    this._container     = containerEl;
    this._reactionEngine = reactionEngine;

    /** Callbacks notified when user clicks a log entry */
    this._entryClickCallbacks = [];

    /**
     * Deduplication map: reactionId → { entry, count, lastSeen }
     * Entries reuse the same DOM element and update the count badge
     * while DEDUP_WINDOW ms have not elapsed since the last firing.
     * @type {Map<string, { entry: HTMLElement, countEl: HTMLElement, count: number, lastSeen: number }>}
     */
    this._dedup = new Map();

    /** Placeholder element — removed on first real reaction */
    this._placeholder = containerEl.querySelector('.log-placeholder');

    this._bindReactionEvent();
    this._bindClearButton();
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Register a callback fired when the user clicks a log entry.
   * Receives the full reaction definition object.
   * Used by main.js to wire: log.onEntryClick(rxn => inspector.showReaction(rxn))
   * @param {function} cb
   */
  onEntryClick(cb) {
    this._entryClickCallbacks.push(cb);
  }

  /**
   * Clear all log entries and reset the dedup map.
   * Called programmatically by the CLR button and by engine.clearGrid().
   */
  clear() {
    this._container.innerHTML =
      '<div class="log-placeholder">No reactions observed yet. Place materials and watch them interact.</div>';
    this._placeholder = this._container.querySelector('.log-placeholder');
    this._dedup.clear();
  }

  // ── Event binding ─────────────────────────────────────────────────────────

  _bindReactionEvent() {
    this._reactionEngine.addEventListener('reaction', ({ detail }) => {
      this._handleReaction(detail.reaction);
    });
  }

  _bindClearButton() {
    const btn = document.getElementById('log-clear');
    if (btn) btn.addEventListener('click', () => this.clear());
  }

  // ── Reaction handling ─────────────────────────────────────────────────────

  /**
   * Adds or updates a log entry for the given reaction.
   * @param {object} reaction  Reaction definition from reactions.js
   */
  _handleReaction(reaction) {
    // Remove the placeholder on first entry
    if (this._placeholder && this._placeholder.parentNode) {
      this._placeholder.remove();
      this._placeholder = null;
    }

    const now = Date.now();
    const existing = this._dedup.get(reaction.id);

    // ── Deduplication: merge rapid repeats into a count badge ───────────
    if (existing && (now - existing.lastSeen) < DEDUP_WINDOW) {
      existing.count++;
      existing.lastSeen = now;
      existing.countEl.textContent = `×${existing.count}`;
      // Animate the updated entry briefly
      existing.entry.classList.remove('log-entry-bump');
      // Force reflow to restart animation
      void existing.entry.offsetWidth;
      existing.entry.classList.add('log-entry-bump');
      return;
    }

    // ── New entry ────────────────────────────────────────────────────────
    const entry = this._buildEntry(reaction);

    // Prepend (newest at top)
    this._container.insertBefore(entry, this._container.firstChild);

    // Store in dedup map
    const countEl = entry.querySelector('.log-entry-count');
    this._dedup.set(reaction.id, {
      entry,
      countEl,
      count:    1,
      lastSeen: now,
    });

    // Enforce maximum length
    const allEntries = this._container.querySelectorAll('.log-entry');
    if (allEntries.length > LOG_MAX) {
      const oldest = allEntries[allEntries.length - 1];
      // Clean up dedup map for the removed entry
      const removedId = oldest.dataset.reactionId;
      if (removedId) this._dedup.delete(removedId);
      oldest.remove();
    }
  }

  // ── DOM construction ──────────────────────────────────────────────────────

  /**
   * Builds a complete .log-entry div for a reaction.
   * Uses CSS classes from main.css: log-entry, log-entry-equation,
   * log-entry-badge (+ exothermic / endothermic modifier), log-entry-count.
   * @param {object} reaction
   * @returns {HTMLDivElement}
   */
  _buildEntry(reaction) {
    const edu        = reaction.education ?? {};
    const badgeClass = ENERGY_BADGE_CLASS[edu.energyChange] ?? '';
    const badgeLabel = edu.energyChange ?? 'NEUTRAL';

    const entry = document.createElement('div');
    entry.className           = 'log-entry';
    entry.dataset.reactionId  = reaction.id;
    entry.title               = edu.type
      ? `${edu.type}\n${edu.observations ?? ''}`
      : reaction.id;

    entry.innerHTML = `
      <span class="log-entry-equation">${edu.equation ?? reaction.id}</span>
      <span class="log-entry-badge ${badgeClass}">${badgeLabel.toUpperCase()}</span>
      <span class="log-entry-count"></span>
    `;

    entry.addEventListener('click', () => {
      // Highlight active state in the log
      this._container.querySelectorAll('.log-entry.selected')
        .forEach(e => e.classList.remove('selected'));
      entry.classList.add('selected');

      // Notify cross-module listeners (Inspector.showReaction)
      for (const cb of this._entryClickCallbacks) cb(reaction);
    });

    return entry;
  }
}
