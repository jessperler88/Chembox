/**
 * Caimen Chembox — render/EffectsLayer.js
 *
 * Manages short-lived visual particles drawn onto the #fx-canvas overlay.
 * The fx-canvas sits above the sim-canvas (z-index: 1, pointer-events: none)
 * and is resized to the CSS display size (600×400) so particles are drawn at
 * screen resolution rather than the coarser grid resolution.
 *
 * Architecture role:
 *   - Subscribes to ReactionEngine's 'reaction' CustomEvent
 *   - Replaces the five no-op stubs in EffectsRegistry with real handlers
 *   - Maintains a local particle array; NEVER reads or writes the simulation grid
 *   - Runs its own requestAnimationFrame loop, fully decoupled from the sim tick
 *
 * Effects implemented:
 *   bubble          — rising translucent circles (H₂ from metal-acid, CO₂ from
 *                     acid-carbonate, O₂ from catalytic decomposition)
 *   dissolve-solid  — outward fragment shower when a solid dissolves (CaCO₃)
 *   heat-flash      — expanding amber ring for exothermic events (neutralisation,
 *                     catalytic decomp)
 *   cloud           — white opacity burst at interface (precipitation)
 *   colour-change   — animated fill transition from CuSO₄ blue → Cu brown
 *                     (displacement redox)
 *
 * Coordinate system:
 *   Grid coords (0–299 x, 0–199 y) are multiplied by CELL_SCALE (= 2) to map
 *   to the 600×400 canvas. Grid cell centre = (gridX + 0.5) * CELL_SCALE.
 *
 * Performance:
 *   - Particle array is capped at MAX_PARTICLES to prevent runaway allocation
 *     when reactions fire at high rates
 *   - Dead particles are removed with a single reverse-splice pass per frame
 *   - ctx.save()/restore() used per particle to isolate globalAlpha changes
 */

/** Grid-coordinate → fx-canvas-pixel multiplier.  600 / 300 = 2 */
const CELL_SCALE = 2;

/** Displayed canvas dimensions (matches CSS width/height on both canvases) */
const DISPLAY_W = 600;
const DISPLAY_H = 400;

/** Hard cap on live particles — oldest are dropped when exceeded */
const MAX_PARTICLES = 900;

// ── Per-effect spawn configuration ────────────────────────────────────────────

const BUBBLE_CFG = {
  COUNT_MIN : 1,
  COUNT_MAX : 3,
  RADIUS_MIN: 1.2,
  RADIUS_MAX: 2.4,
  SPEED_MIN : 0.6,
  SPEED_MAX : 1.6,
  WOBBLE    : 0.4,       // max horizontal drift per frame
  LIFE_DECAY: 0.012,     // life lost per frame (~83 frames at 60 fps)
};

const HEAT_FLASH_CFG = {
  START_R    : 2,
  END_R      : 18,
  EXPAND_EASE: 0.18,     // lerp factor toward target radius
  LIFE_DECAY : 0.10,
};

const CLOUD_CFG = {
  COUNT_MIN : 3,
  COUNT_MAX : 6,
  RADIUS_MIN: 1.5,
  RADIUS_MAX: 3.5,
  SPEED_MIN : 0.2,
  SPEED_MAX : 0.8,
  LIFE_DECAY: 0.018,
};

const DISSOLVE_CFG = {
  COUNT_MIN  : 4,
  COUNT_MAX  : 7,
  UPWARD_BIAS: 0.4,      // negative vy bonus
  SPEED_MIN  : 0.6,
  SPEED_MAX  : 1.4,
  LIFE_DECAY : 0.035,
  COLOUR     : [190, 175, 145],  // limestone / carbonate beige
};

const COLOUR_CHANGE_CFG = {
  RADIUS    : 5,
  LIFE_DECAY: 0.020,
  COLOUR_A  : [72,  130, 200],   // CuSO₄ blue
  COLOUR_B  : [180, 85,  30],    // Cu copper-brown
};

// ── Phase 7.5 effect configs ──────────────────────────────────────────────────

const EMBER_CFG = {
  COUNT_MIN : 1,
  COUNT_MAX : 2,
  RADIUS_MIN: 0.8,
  RADIUS_MAX: 1.6,
  SPEED_MIN : 0.3,
  SPEED_MAX : 0.9,
  WOBBLE    : 0.6,
  LIFE_DECAY: 0.025,
  COLOUR    : [255, 100, 20],
};

const IGNITION_FLASH_CFG = {
  START_R    : 2,
  END_R      : 28,               // larger than heat-flash
  EXPAND_EASE: 0.16,
  LIFE_DECAY : 0.08,
};

const PLASMA_ARC_CFG = {
  COUNT_MIN : 3,
  COUNT_MAX : 5,
  RADIUS_MIN: 0.6,
  RADIUS_MAX: 1.4,
  SPEED_MIN : 1.0,
  SPEED_MAX : 2.5,
  LIFE_DECAY: 0.06,             // rapid fade
  COLOUR    : [160, 210, 255],  // blue-white
};

// ── Phase 9.7.7d fission detonation configs ───────────────────────────────────

/** Prompt-critical core flash: rapid white→yellow expanding ring */
const FISSION_CORE_FLASH_CFG = {
  START_R    : 3,
  END_R      : 40,
  EXPAND_EASE: 0.22,
  LIFE_DECAY : 0.10,
};

/** UV/Cherenkov ionisation ring: violet, smaller, same timing */
const FISSION_UV_RING_CFG = {
  START_R    : 2,
  END_R      : 20,
  EXPAND_EASE: 0.22,
  LIFE_DECAY : 0.12,
};

/** Ejected fissile material shards: white-hot → orange → dim-red fragments */
const FISSION_SHARD_CFG = {
  COUNT_MIN : 12,
  COUNT_MAX : 18,
  SPEED_MIN : 1.5,
  SPEED_MAX : 4.0,
  RADIUS_MIN: 0.8,
  RADIUS_MAX: 2.2,
  LIFE_DECAY: 0.018,   // slow fade — shards travel far before dying
  GRAVITY   : 0.04,    // downward acceleration per frame
};

/** Gamma/neutron field haze: slow green ring, spawned 5 frames after detonation */
const FISSION_RAD_HAZE_CFG = {
  START_R    : 10,
  END_R      : 65,
  EXPAND_EASE: 0.055,
  LIFE_DECAY : 0.016,
  DELAY_FRAMES: 5,
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function rand(min, max) { return min + Math.random() * (max - min); }
function randInt(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }

/** Convert a grid x coordinate to fx-canvas pixel (cell centre). */
function toCx(gx) { return (gx + 0.5) * CELL_SCALE; }

/** Convert a grid y coordinate to fx-canvas pixel (cell centre). */
function toCy(gy) { return (gy + 0.5) * CELL_SCALE; }

// ─────────────────────────────────────────────────────────────────────────────

export class EffectsLayer {

  /**
   * @param {HTMLCanvasElement} canvas          The #fx-canvas element
   * @param {EventTarget}       reactionEngine  ReactionEngine instance (Phase 4)
   * @param {import('../reactions/EffectsRegistry.js').EffectsRegistry} fx
   */
  constructor(canvas, reactionEngine, fx) {
    // Resize the overlay canvas to the CSS display size so particles are
    // drawn at screen resolution rather than the coarse 300×200 grid size.
    canvas.width  = DISPLAY_W;
    canvas.height = DISPLAY_H;

    this._canvas = canvas;
    this._ctx    = canvas.getContext('2d');

    /** @type {Array<object>} Live particle objects */
    this._particles = [];

    /**
     * Frame counter — incremented each _update() tick.
     * Used by the pending queue to schedule delayed effect spawns (Phase 9.7.7d).
     * @type {number}
     */
    this._frameTick = 0;

    /**
     * Pending effect queue — entries are spawned when _frameTick reaches spawnAt.
     * Each entry: { spawnAt: number, type: string, gx: number, gy: number }
     * Currently used only by spawnFissionDetonation's Phase C radiation haze.
     * @type {Array<{spawnAt: number, type: string, gx: number, gy: number}>}
     */
    this._pending = [];

    this._running = false;

    // ── Wire EffectsRegistry — replace Phase 4 stubs with real handlers ──────
    fx.register('bubble',         (x, y) => this._spawnBubbles(x, y));
    fx.register('dissolve-solid', (x, y) => this._spawnDissolve(x, y));
    fx.register('heat-flash',     (x, y) => this._spawnHeatFlash(x, y));
    fx.register('cloud',          (x, y) => this._spawnCloud(x, y));
    fx.register('colour-change',  (x, y) => this._spawnColourChange(x, y));
    fx.register('ignition',       (x, y) => this._spawnIgnition(x, y));
    fx.register('ember',          (x, y) => this._spawnEmbers(x, y));
    fx.register('plasma-arc',     (x, y) => this._spawnPlasmaArc(x, y));

    // ── Start the rAF loop ───────────────────────────────────────────────────
    this._start();
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  _start() {
    this._running = true;
    const frame = () => {
      if (!this._running) return;
      this._update();
      this._draw();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** Stop the rAF loop (useful for testing / cleanup). */
  stop() {
    this._running = false;
  }

  // ── Spawn methods ──────────────────────────────────────────────────────────

  /**
   * Rising bubble — used by: bubble (acid-carbonate, metal-acid, catalytic-decomp)
   */
  _spawnBubbles(gx, gy) {
    const cx = toCx(gx);
    const cy = toCy(gy);
    const count = randInt(BUBBLE_CFG.COUNT_MIN, BUBBLE_CFG.COUNT_MAX);

    for (let i = 0; i < count; i++) {
      this._addParticle({
        type : 'bubble',
        x    : cx + rand(-CELL_SCALE, CELL_SCALE),
        y    : cy,
        vx   : rand(-BUBBLE_CFG.WOBBLE, BUBBLE_CFG.WOBBLE),
        vy   : -rand(BUBBLE_CFG.SPEED_MIN, BUBBLE_CFG.SPEED_MAX),
        r    : rand(BUBBLE_CFG.RADIUS_MIN, BUBBLE_CFG.RADIUS_MAX),
        life : 1.0,
        decay: BUBBLE_CFG.LIFE_DECAY + rand(0, 0.008),
      });
    }
  }

  /**
   * Expanding amber ring — used by: heat-flash (neutralisation, catalytic-decomp)
   */
  _spawnHeatFlash(gx, gy) {
    this._addParticle({
      type   : 'ring',
      x      : toCx(gx),
      y      : toCy(gy),
      radius : HEAT_FLASH_CFG.START_R,
      maxR   : HEAT_FLASH_CFG.END_R,
      ease   : HEAT_FLASH_CFG.EXPAND_EASE,
      life   : 1.0,
      decay  : HEAT_FLASH_CFG.LIFE_DECAY,
      r      : 255, g: 155, b: 35,  // amber
    });
  }

  /**
   * White cloud puff spray — used by: cloud (precipitation)
   */
  _spawnCloud(gx, gy) {
    const cx = toCx(gx);
    const cy = toCy(gy);
    const count = randInt(CLOUD_CFG.COUNT_MIN, CLOUD_CFG.COUNT_MAX);

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = rand(CLOUD_CFG.SPEED_MIN, CLOUD_CFG.SPEED_MAX);
      this._addParticle({
        type : 'cloud',
        x    : cx,
        y    : cy,
        vx   : Math.cos(angle) * speed,
        vy   : Math.sin(angle) * speed,
        r    : rand(CLOUD_CFG.RADIUS_MIN, CLOUD_CFG.RADIUS_MAX),
        life : 1.0,
        decay: CLOUD_CFG.LIFE_DECAY + rand(0, 0.008),
      });
    }
  }

  /**
   * Fragment shower — used by: dissolve-solid (acid-carbonate: CaCO₃ dissolving)
   */
  _spawnDissolve(gx, gy) {
    const cx = toCx(gx);
    const cy = toCy(gy);
    const count = randInt(DISSOLVE_CFG.COUNT_MIN, DISSOLVE_CFG.COUNT_MAX);

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = rand(DISSOLVE_CFG.SPEED_MIN, DISSOLVE_CFG.SPEED_MAX);
      this._addParticle({
        type : 'fragment',
        x    : cx + rand(-CELL_SCALE, CELL_SCALE),
        y    : cy,
        vx   : Math.cos(angle) * speed,
        vy   : Math.sin(angle) * speed - DISSOLVE_CFG.UPWARD_BIAS,
        r    : rand(0.8, 1.8),
        life : 1.0,
        decay: DISSOLVE_CFG.LIFE_DECAY + rand(0, 0.02),
        cr   : DISSOLVE_CFG.COLOUR[0],
        cg   : DISSOLVE_CFG.COLOUR[1],
        cb   : DISSOLVE_CFG.COLOUR[2],
      });
    }
  }

  /**
   * Colour-transition pulse — used by: colour-change (displacement-redox)
   * Renders a filled circle that transitions from CuSO₄ blue to Cu brown
   * as it fades, representing the colour change of the solution.
   */
  _spawnColourChange(gx, gy) {
    this._addParticle({
      type  : 'colour-pulse',
      x     : toCx(gx),
      y     : toCy(gy),
      r     : COLOUR_CHANGE_CFG.RADIUS,
      life  : 1.0,
      decay : COLOUR_CHANGE_CFG.LIFE_DECAY,
      ar    : COLOUR_CHANGE_CFG.COLOUR_A[0],
      ag    : COLOUR_CHANGE_CFG.COLOUR_A[1],
      ab    : COLOUR_CHANGE_CFG.COLOUR_A[2],
      br    : COLOUR_CHANGE_CFG.COLOUR_B[0],
      bg_   : COLOUR_CHANGE_CFG.COLOUR_B[1],   // avoid shadowing 'bg'
      bb    : COLOUR_CHANGE_CFG.COLOUR_B[2],
    });
  }

  // ── Phase 7.5 spawn methods ────────────────────────────────────────────────

  /**
   * Ignition flash — bright white expanding ring + orange embers.
   * Triggered when a flammable cell first catches fire.
   */
  _spawnIgnition(gx, gy) {
    const cx = toCx(gx);
    const cy = toCy(gy);

    // Large expanding ring: white-to-orange
    this._addParticle({
      type   : 'ignition-ring',
      x      : cx,
      y      : cy,
      radius : IGNITION_FLASH_CFG.START_R,
      maxR   : IGNITION_FLASH_CFG.END_R,
      ease   : IGNITION_FLASH_CFG.EXPAND_EASE,
      life   : 1.0,
      decay  : IGNITION_FLASH_CFG.LIFE_DECAY,
    });

    // Orange embers burst outward
    const count = randInt(4, 8);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = rand(0.4, 1.2);
      this._addParticle({
        type : 'ember',
        x    : cx + rand(-CELL_SCALE, CELL_SCALE),
        y    : cy,
        vx   : Math.cos(angle) * speed,
        vy   : Math.sin(angle) * speed - 0.5,
        r    : rand(EMBER_CFG.RADIUS_MIN, EMBER_CFG.RADIUS_MAX),
        life : 1.0,
        decay: EMBER_CFG.LIFE_DECAY + rand(0, 0.01),
        cr   : EMBER_CFG.COLOUR[0],
        cg   : EMBER_CFG.COLOUR[1],
        cb   : EMBER_CFG.COLOUR[2],
      });
    }
  }

  /**
   * Ember drift — small orange sparks drifting upward.
   * Spawned periodically from live fire cells.
   */
  _spawnEmbers(gx, gy) {
    const cx = toCx(gx);
    const cy = toCy(gy);
    const count = randInt(EMBER_CFG.COUNT_MIN, EMBER_CFG.COUNT_MAX);

    for (let i = 0; i < count; i++) {
      this._addParticle({
        type : 'ember',
        x    : cx + rand(-CELL_SCALE, CELL_SCALE),
        y    : cy,
        vx   : rand(-EMBER_CFG.WOBBLE, EMBER_CFG.WOBBLE),
        vy   : -rand(EMBER_CFG.SPEED_MIN, EMBER_CFG.SPEED_MAX),
        r    : rand(EMBER_CFG.RADIUS_MIN, EMBER_CFG.RADIUS_MAX),
        life : 1.0,
        decay: EMBER_CFG.LIFE_DECAY + rand(0, 0.01),
        cr   : EMBER_CFG.COLOUR[0],
        cg   : EMBER_CFG.COLOUR[1],
        cb   : EMBER_CFG.COLOUR[2],
      });
    }
  }

  /**
   * Plasma arc burst — blue-white streaks radiating outward, rapid fade.
   * Triggered when a plasma cell is spawned.
   */
  _spawnPlasmaArc(gx, gy) {
    const cx = toCx(gx);
    const cy = toCy(gy);
    const count = randInt(PLASMA_ARC_CFG.COUNT_MIN, PLASMA_ARC_CFG.COUNT_MAX);

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = rand(PLASMA_ARC_CFG.SPEED_MIN, PLASMA_ARC_CFG.SPEED_MAX);
      this._addParticle({
        type : 'plasma-spark',
        x    : cx,
        y    : cy,
        vx   : Math.cos(angle) * speed,
        vy   : Math.sin(angle) * speed,
        r    : rand(PLASMA_ARC_CFG.RADIUS_MIN, PLASMA_ARC_CFG.RADIUS_MAX),
        life : 1.0,
        decay: PLASMA_ARC_CFG.LIFE_DECAY + rand(0, 0.02),
        cr   : PLASMA_ARC_CFG.COLOUR[0],
        cg   : PLASMA_ARC_CFG.COLOUR[1],
        cb   : PLASMA_ARC_CFG.COLOUR[2],
      });
    }
  }

  // ── Phase 9.7.7d — Fission detonation ─────────────────────────────────────

  /**
   * Multi-stage nuclear fission detonation effect.  Called by NuclearSystem
   * via the fission callback wired in main.js; receives grid coordinates
   * of the fissioning cell.
   *
   * Three temporal phases:
   *   A (frame 0) — Core flash: white→yellow ring + Cherenkov UV violet ring
   *   B (frame 0) — Shard ejection: 12–18 white-hot fragment particles
   *   C (frame +5) — Radiation haze: slow-expanding green ring (pending queue)
   *
   * Because _passFission fires per-cell with a cooldown stagger, this method
   * is called multiple times over ~20 ticks as a chain reaction propagates.
   * Each call produces its own complete effect at that cell — the visual result
   * is a rolling cascade of individual detonations across the Pu mass.
   *
   * @param {number} gx  Grid x coordinate of the fissioning cell
   * @param {number} gy  Grid y coordinate of the fissioning cell
   */
  spawnFissionDetonation(gx, gy) {
    // ── Phase A: Core flash rings ────────────────────────────────────────────
    const cx = toCx(gx);
    const cy = toCy(gy);

    // White→yellow prompt-critical flash ring
    this._addParticle({
      type  : 'fission-flash',
      x     : cx,
      y     : cy,
      radius: FISSION_CORE_FLASH_CFG.START_R,
      maxR  : FISSION_CORE_FLASH_CFG.END_R,
      ease  : FISSION_CORE_FLASH_CFG.EXPAND_EASE,
      life  : 1.0,
      decay : FISSION_CORE_FLASH_CFG.LIFE_DECAY,
    });

    // Cherenkov UV violet ring (smaller, faster die)
    this._addParticle({
      type  : 'fission-uv',
      x     : cx,
      y     : cy,
      radius: FISSION_UV_RING_CFG.START_R,
      maxR  : FISSION_UV_RING_CFG.END_R,
      ease  : FISSION_UV_RING_CFG.EXPAND_EASE,
      life  : 1.0,
      decay : FISSION_UV_RING_CFG.LIFE_DECAY,
    });

    // ── Phase B: Ejected material shards ────────────────────────────────────
    const count = randInt(FISSION_SHARD_CFG.COUNT_MIN, FISSION_SHARD_CFG.COUNT_MAX);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = rand(FISSION_SHARD_CFG.SPEED_MIN, FISSION_SHARD_CFG.SPEED_MAX);
      this._addParticle({
        type : 'fission-shard',
        x    : cx + rand(-CELL_SCALE, CELL_SCALE),
        y    : cy + rand(-CELL_SCALE, CELL_SCALE),
        vx   : Math.cos(angle) * speed,
        vy   : Math.sin(angle) * speed,
        r    : rand(FISSION_SHARD_CFG.RADIUS_MIN, FISSION_SHARD_CFG.RADIUS_MAX),
        life : 1.0,
        decay: FISSION_SHARD_CFG.LIFE_DECAY + rand(0, 0.006),
      });
    }

    // ── Phase C: Radiation haze — queued for 5 frames later ─────────────────
    this._pending.push({
      spawnAt: this._frameTick + FISSION_RAD_HAZE_CFG.DELAY_FRAMES,
      type   : 'fission-haze',
      gx,
      gy,
    });
  }

  /** Spawn the Phase C green radiation haze ring (called from pending queue). */
  _spawnFissionHaze(gx, gy) {
    this._addParticle({
      type  : 'fission-haze',
      x     : toCx(gx),
      y     : toCy(gy),
      radius: FISSION_RAD_HAZE_CFG.START_R,
      maxR  : FISSION_RAD_HAZE_CFG.END_R,
      ease  : FISSION_RAD_HAZE_CFG.EXPAND_EASE,
      life  : 1.0,
      decay : FISSION_RAD_HAZE_CFG.LIFE_DECAY,
    });
  }

  // ── Particle pool helper ───────────────────────────────────────────────────

  /**
   * Add a particle, dropping the oldest if MAX_PARTICLES would be exceeded.
   * @param {object} p
   */
  _addParticle(p) {
    if (this._particles.length >= MAX_PARTICLES) {
      this._particles.shift(); // drop oldest
    }
    this._particles.push(p);
  }

  // ── Update ─────────────────────────────────────────────────────────────────

  _update() {
    this._frameTick++;

    // ── Flush pending queue: spawn effects whose scheduled frame has arrived ──
    if (this._pending.length > 0) {
      for (let i = this._pending.length - 1; i >= 0; i--) {
        const entry = this._pending[i];
        if (this._frameTick >= entry.spawnAt) {
          if (entry.type === 'fission-haze') this._spawnFissionHaze(entry.gx, entry.gy);
          this._pending.splice(i, 1);
        }
      }
    }

    const ps = this._particles;

    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];

      // Advance life
      p.life -= p.decay;
      if (p.life <= 0) {
        ps.splice(i, 1);
        continue;
      }

      // Translate position for moving particles
      if (p.vx !== undefined) {
        p.x += p.vx;
        p.y += p.vy;
      }

      // Ring expands toward maxR using exponential ease
      if (p.type === 'ring' || p.type === 'ignition-ring' ||
          p.type === 'fission-flash' || p.type === 'fission-uv' || p.type === 'fission-haze') {
        p.radius += (p.maxR - p.radius) * p.ease;
      }

      // Fission shards: apply downward gravity per frame
      if (p.type === 'fission-shard') {
        p.vy += FISSION_SHARD_CFG.GRAVITY;
      }

      // Bubbles get a subtle horizontal wobble each frame
      if (p.type === 'bubble') {
        p.vx += rand(-0.06, 0.06);
        // Clamp horizontal drift to prevent extreme deviation
        if (p.vx >  BUBBLE_CFG.WOBBLE) p.vx =  BUBBLE_CFG.WOBBLE;
        if (p.vx < -BUBBLE_CFG.WOBBLE) p.vx = -BUBBLE_CFG.WOBBLE;
      }
    }
  }

  // ── Draw ───────────────────────────────────────────────────────────────────

  _draw() {
    const ctx = this._ctx;
    ctx.clearRect(0, 0, DISPLAY_W, DISPLAY_H);

    for (const p of this._particles) {
      const alpha = Math.max(0, p.life);
      ctx.save();

      switch (p.type) {

        // ── Bubble: outlined circle, pale blue-white ─────────────────────────
        case 'bubble':
          ctx.globalAlpha = alpha * 0.85;
          ctx.strokeStyle = `rgb(190, 225, 255)`;
          ctx.lineWidth   = 0.7;
          // Faint specular highlight
          ctx.shadowColor = 'rgba(200, 235, 255, 0.6)';
          ctx.shadowBlur  = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.stroke();
          break;

        // ── Ring: expanding amber glow ring for heat flash ───────────────────
        case 'ring':
          ctx.globalAlpha = alpha * 0.9;
          ctx.strokeStyle = `rgb(${p.r}, ${p.g}, ${p.b})`;
          ctx.lineWidth   = 1.8;
          ctx.shadowColor = `rgba(${p.r}, ${p.g}, ${p.b}, 0.7)`;
          ctx.shadowBlur  = 6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.stroke();
          break;

        // ── Cloud: soft white filled circle ─────────────────────────────────
        case 'cloud':
          ctx.globalAlpha = alpha * 0.65;
          ctx.fillStyle   = `rgb(230, 240, 255)`;
          ctx.shadowColor = 'rgba(200, 215, 255, 0.4)';
          ctx.shadowBlur  = 3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          break;

        // ── Fragment: tiny square shard with material colour ─────────────────
        case 'fragment':
          ctx.globalAlpha = alpha;
          ctx.fillStyle   = `rgb(${p.cr}, ${p.cg}, ${p.cb})`;
          ctx.fillRect(p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r);
          break;

        // ── Colour-pulse: filled circle transitioning A → B ──────────────────
        case 'colour-pulse': {
          // t goes from 0 (fresh spawn, life=1) to 1 (about to die, life≈0)
          const t  = 1 - p.life;
          const cr = Math.round(p.ar + (p.br  - p.ar)  * t);
          const cg = Math.round(p.ag + (p.bg_ - p.ag)  * t);
          const cb = Math.round(p.ab + (p.bb  - p.ab)  * t);
          ctx.globalAlpha = alpha * 0.75;
          ctx.fillStyle   = `rgb(${cr}, ${cg}, ${cb})`;
          ctx.shadowColor = `rgba(${cr}, ${cg}, ${cb}, 0.5)`;
          ctx.shadowBlur  = 5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          break;
        }

        // ── Ignition ring: white-to-orange expanding ring ─────────────────────
        case 'ignition-ring': {
          // Colour transitions white → orange as ring expands
          const t  = 1 - p.life;
          const cr = 255;
          const cg = Math.round(255 - t * 155);  // 255 → 100
          const cb = Math.round(255 - t * 255);  // 255 → 0
          ctx.globalAlpha = alpha * 0.95;
          ctx.strokeStyle = `rgb(${cr}, ${cg}, ${cb})`;
          ctx.lineWidth   = 2.5;
          ctx.shadowColor = `rgba(${cr}, ${cg}, ${cb}, 0.8)`;
          ctx.shadowBlur  = 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }

        // ── Ember: tiny glowing orange square ────────────────────────────────
        case 'ember':
          ctx.globalAlpha = alpha * 0.90;
          ctx.fillStyle   = `rgb(${p.cr}, ${p.cg}, ${p.cb})`;
          ctx.shadowColor = `rgba(${p.cr}, ${p.cg}, ${p.cb}, 0.7)`;
          ctx.shadowBlur  = 3;
          ctx.fillRect(p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r);
          break;

        // ── Plasma spark: blue-white dot streak ───────────────────────────────
        case 'plasma-spark':
          ctx.globalAlpha = alpha * 0.95;
          ctx.fillStyle   = `rgb(${p.cr}, ${p.cg}, ${p.cb})`;
          ctx.shadowColor = `rgba(${p.cr}, ${p.cg}, ${p.cb}, 0.9)`;
          ctx.shadowBlur  = 6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          break;

        // ── Fission core flash: white → hot-yellow expanding ring ─────────────
        case 'fission-flash': {
          // Colour transitions white → hot yellow as ring expands (life decreases)
          const t  = 1 - p.life;
          const cr = 255;
          const cg = Math.round(255 - t * 100);  // 255 → 155
          const cb = Math.round(255 - t * 255);  // 255 → 0
          ctx.globalAlpha = alpha * 0.95;
          ctx.strokeStyle = `rgb(${cr}, ${cg}, ${cb})`;
          ctx.lineWidth   = 3.0;
          ctx.shadowColor = `rgba(${cr}, ${cg}, ${cb}, 0.85)`;
          ctx.shadowBlur  = 14;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }

        // ── Fission UV ring: violet Cherenkov / ionisation flash ──────────────
        case 'fission-uv':
          ctx.globalAlpha = alpha * 0.80;
          ctx.strokeStyle = `rgba(180, 60, 255, ${alpha.toFixed(3)})`;
          ctx.lineWidth   = 2.0;
          ctx.shadowColor = 'rgba(180, 60, 255, 0.75)';
          ctx.shadowBlur  = 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.stroke();
          break;

        // ── Fission shard: white-hot → orange → dim-red ejected fragment ──────
        case 'fission-shard': {
          // Colour transitions by life value:
          //   life > 0.7 → near-white  (255, 240, 200)
          //   0.3–0.7   → orange       (255, 140, 20)
          //   life < 0.3 → dim red     (180, 40, 5)
          let sr, sg, sb;
          if (p.life > 0.7) {
            const f = (p.life - 0.7) / 0.3;   // 0→1 as life goes 0.7→1.0
            sr = 255;
            sg = Math.round(140 + f * 100);   // 140 → 240
            sb = Math.round(20  + f * 180);   // 20  → 200
          } else if (p.life > 0.3) {
            const f = (p.life - 0.3) / 0.4;   // 0→1 as life goes 0.3→0.7
            sr = 255;
            sg = Math.round(40  + f * 100);   // 40  → 140
            sb = Math.round(5   + f * 15);    // 5   → 20
          } else {
            const f = p.life / 0.3;            // 0→1 as life goes 0→0.3
            sr = Math.round(100 + f * 80);    // 100 → 180
            sg = Math.round(f * 40);          // 0   → 40
            sb = Math.round(f * 5);           // 0   → 5
          }
          ctx.globalAlpha = alpha * 0.92;
          ctx.fillStyle   = `rgb(${sr}, ${sg}, ${sb})`;
          ctx.shadowColor = `rgba(${sr}, ${sg}, ${sb}, 0.7)`;
          ctx.shadowBlur  = 4;
          ctx.fillRect(p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r);
          break;
        }

        // ── Fission haze: slow-expanding green gamma/neutron field ring ────────
        case 'fission-haze':
          ctx.globalAlpha = alpha * 0.70;
          ctx.strokeStyle = `rgba(80, 255, 120, ${(alpha * 0.4).toFixed(3)})`;
          ctx.lineWidth   = 4.0;
          ctx.shadowColor = 'rgba(80, 255, 120, 0.5)';
          ctx.shadowBlur  = 12;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.stroke();
          break;
      }

      ctx.restore();
    }
  }
}
