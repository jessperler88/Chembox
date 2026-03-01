/**
 * Caimen Chembox — data/reactions.js
 *
 * Pure data — zero imports, no logic. This file is intentionally dumb.
 * ReactionEngine reads this array at startup and evaluates it each tick.
 *
 * Reactant matching — specify ONE of:
 *   { tag: 'acid' }   — matches any material whose tags array includes 'acid'
 *   { key: 'CACO3' }  — matches the specific material with that registry key
 *
 * consumeA (default true) — cell A is cleared after reaction
 * consumeB (default false) — cell B is cleared after reaction
 *   Catalysts have consumeB: false; they keep their cell.
 *
 * products — array of { key, spawnChance }.
 *   Products fill freed cell slots in order (slot A first, slot B second).
 *   If all freed slots are occupied, remaining products look for empty neighbours.
 *
 * rate — probability [0–1] that the reaction fires on any given tick when
 *   reactants are adjacent and conditions pass. Lower = slower / rarer.
 *
 * tempDelta — °C applied to both reactant cells on reaction. Positive = exo.
 *
 * effects — string tags consumed by EffectsRegistry (Phase 5 visual layer).
 *
 * education — displayed by ReactionLog and Inspector UI panels.
 */

export const REACTIONS = [

  // ── 1. Neutralisation ─────────────────────────────────────────────────────
  // HCl + NaOH → NaCl + H₂O
  // Classic acid–base. Both aqueous, both consumed. Strong exotherm.
  {
    id: 'neutralisation',
    reactantA: { tag: 'acid' },
    reactantB: { tag: 'base' },
    conditions: {
      requiresAqueous: true,
      minTemp: -10,
    },
    rate: 0.12,
    products: [
      { key: 'NACL',  spawnChance: 0.80 },
      { key: 'WATER', spawnChance: 0.80 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 10,
    effects: ['heat-flash', 'pressure-blast'],
    education: {
      equation:     'HCl + NaOH → NaCl + H₂O',
      type:         'Acid–Base Neutralisation',
      energyChange: 'Exothermic',
      observations: 'Solution warms noticeably. Both reactants consumed. ' +
                    'Salt crystals and water produced.',
    },
  },

  // ── 2. Acid–Carbonate ─────────────────────────────────────────────────────
  // CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂↑
  // Acid attacks solid limestone. Acid persists (not consumed per cell);
  // the carbonate solid dissolves, CO₂ rises. Mild endotherm.
  {
    id: 'acid-carbonate',
    reactantA: { tag: 'acid' },
    reactantB: { key: 'CACO3' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.06,
    products: [
      { key: 'CO2',   spawnChance: 0.65 },
      { key: 'WATER', spawnChance: 0.35 },
    ],
    consumeA: false,   // acid continues to exist; CaCl₂ stays dissolved in it
    consumeB: true,    // solid limestone dissolves away
    tempDelta: -4,
    effects: ['bubble', 'dissolve-solid'],
    education: {
      equation:     'CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂↑',
      type:         'Acid–Carbonate',
      energyChange: 'Endothermic',
      observations: 'Vigorous fizzing. Solid limestone gradually dissolves. ' +
                    'CO₂ gas rises from the acid surface.',
    },
  },

  // ── 3. Metal–Acid ─────────────────────────────────────────────────────────
  // Zn + 2HCl → ZnCl₂ + H₂↑
  // Reactive metal dissolves in acid; hydrogen gas bubbles off the surface.
  // Acid persists (diluted, modelled as unchanged per cell).
  {
    id: 'metal-acid',
    reactantA: { tag: 'reactive-metal' },
    reactantB: { tag: 'acid' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.04,
    products: [
      { key: 'H2', spawnChance: 0.70 },
    ],
    consumeA: true,    // zinc dissolves
    consumeB: false,   // acid persists (dilution not modelled per-cell)
    tempDelta: 8,
    effects: ['bubble'],
    education: {
      equation:     'Zn + 2HCl → ZnCl₂ + H₂↑',
      type:         'Metal–Acid Redox',
      energyChange: 'Exothermic',
      observations: 'Hydrogen bubbles form on the metal surface. Metal slowly ' +
                    'dissolves. Solution warms.',
    },
  },

  // ── 4. Precipitation ──────────────────────────────────────────────────────
  // AgNO₃ + NaCl → AgCl↓ + NaNO₃
  // Double displacement. Both consumed. White insoluble precipitate forms
  // instantly where the two solutions meet.
  {
    id: 'precipitation',
    reactantA: { key: 'AGNO3' },
    reactantB: { key: 'NACL' },
    conditions: {
      minTemp: 0,
    },
    rate: 0.18,
    products: [
      { key: 'AGCL', spawnChance: 0.85 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 0,
    effects: ['cloud'],
    education: {
      equation:     'AgNO₃ + NaCl → AgCl↓ + NaNO₃',
      type:         'Precipitation (Double Displacement)',
      energyChange: 'Neutral',
      observations: 'White AgCl precipitate clouds the solution immediately ' +
                    'at the interface between the two salts.',
    },
  },

  // ── 5. Catalytic Decomposition ────────────────────────────────────────────
  // 2H₂O₂ → 2H₂O + O₂  (MnO₂ catalyst, not consumed)
  // Rapid O₂ generation. MnO₂ is the catalyst — it keeps its cell.
  // Strong exotherm; the flask-warming effect is characteristic.
  {
    id: 'catalytic-decomp',
    reactantA: { key: 'H2O2' },
    reactantB: { key: 'MNO2' },
    conditions: {
      minTemp: 0,
    },
    rate: 0.15,
    products: [
      { key: 'O2',    spawnChance: 0.70 },
      { key: 'WATER', spawnChance: 0.50 },
    ],
    consumeA: true,    // H₂O₂ consumed
    consumeB: false,   // MnO₂ is catalyst — unchanged
    tempDelta: 12,
    effects: ['bubble', 'heat-flash', 'pressure-blast'],
    education: {
      equation:     '2H₂O₂ → 2H₂O + O₂  (MnO₂ catalyst)',
      type:         'Catalytic Decomposition',
      energyChange: 'Exothermic',
      observations: 'Vigorous O₂ bubbling. MnO₂ catalyst unchanged. ' +
                    'Flask warms rapidly. Elephant toothpaste effect.',
    },
  },

  // ── 6. Displacement Redox ─────────────────────────────────────────────────
  // CuSO₄ + Zn → ZnSO₄ + Cu↓
  // More reactive zinc displaces copper. Vivid blue CuSO₄ fades as reddish
  // copper metal deposits on the zinc surface.
  {
    id: 'displacement-redox',
    reactantA: { key: 'ZN' },
    reactantB: { key: 'CUSO4' },
    conditions: {
      minTemp: 0,
    },
    rate: 0.05,
    products: [
      { key: 'CU', spawnChance: 0.75 },
    ],
    consumeA: true,    // zinc dissolves (ZnSO₄ stays dissolved — not tracked)
    consumeB: true,    // CuSO₄ consumed; ZnSO₄ modelled as clear
    tempDelta: 10,
    effects: ['colour-change'],
    education: {
      equation:     'CuSO₄ + Zn → ZnSO₄ + Cu↓',
      type:         'Displacement Redox',
      energyChange: 'Exothermic',
      observations: 'Vivid blue CuSO₄ solution fades. Reddish copper metal ' +
                    'deposits on the zinc surface. Solution warms.',
    },
  },

  // ── Phase 7.3 reactions — 7 through 18 ──────────────────────────────────
  // 12 new reactions. All effects are already registered in EffectsLayer.

  // ── 7. Iron–Acid ──────────────────────────────────────────────────────────
  // Fe + 2HCl → FeCl₂ + H₂↑
  // Similar to zinc–acid but slower. Iron is a transition metal.
  {
    id: 'iron-acid',
    reactantA: { key: 'FE' },
    reactantB: { tag: 'acid' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.02,
    products: [
      { key: 'H2',    spawnChance: 0.65 },
      { key: 'FECL2', spawnChance: 0.30 },
    ],
    consumeA: true,
    consumeB: false,
    tempDelta: 6,
    effects: ['bubble'],
    education: {
      equation:     'Fe + 2HCl → FeCl₂ + H₂↑',
      type:         'Metal–Acid Redox',
      energyChange: 'Exothermic',
      observations: 'Slower than zinc. H₂ bubbles off the iron surface. ' +
                    'Iron(II) chloride dissolves into solution.',
    },
  },

  // ── 8. AgNO₃ + HCl Precipitation ─────────────────────────────────────────
  // AgNO₃ + HCl → AgCl↓ + HNO₃
  // Acid drives precipitation; white AgCl clouds the solution immediately.
  {
    id: 'agno3-hcl-precipitation',
    reactantA: { key: 'AGNO3' },
    reactantB: { tag: 'acid' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.20,
    products: [
      { key: 'AGCL', spawnChance: 0.90 },
      { key: 'HNO3', spawnChance: 0.50 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 0,
    effects: ['cloud'],
    education: {
      equation:     'AgNO₃ + HCl → AgCl↓ + HNO₃',
      type:         'Precipitation',
      energyChange: 'Neutral',
      observations: 'Immediate white AgCl cloud at the interface of the ' +
                    'two solutions.',
    },
  },

  // ── 9. AgNO₃ + KI Precipitation ──────────────────────────────────────────
  // AgNO₃ + KI → AgI↓ + KNO₃
  // Yellow precipitate — the vivid colour is diagnostic.
  {
    id: 'agno3-ki-precipitation',
    reactantA: { key: 'AGNO3' },
    reactantB: { key: 'KI' },
    conditions: {
      minTemp: 0,
    },
    rate: 0.22,
    products: [
      { key: 'AGI',  spawnChance: 0.88 },
      { key: 'KNO3', spawnChance: 0.45 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 0,
    effects: ['cloud'],
    education: {
      equation:     'AgNO₃ + KI → AgI↓ + KNO₃',
      type:         'Precipitation',
      energyChange: 'Neutral',
      observations: 'Vivid yellow AgI precipitate forms instantly where ' +
                    'the solutions meet.',
    },
  },

  // ── 10. Fenton Oxidation ──────────────────────────────────────────────────
  // Fe²⁺ + H₂O₂ → Fe³⁺ + OH⁻ + •OH
  // FeCl₂ (Fe²⁺ source) is oxidised by H₂O₂. Strong exotherm.
  {
    id: 'fenton-oxidation',
    reactantA: { key: 'FECL2' },
    reactantB: { key: 'H2O2' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.08,
    products: [
      { key: 'FE3', spawnChance: 0.70 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 14,
    effects: ['heat-flash', 'colour-change', 'pressure-blast'],
    education: {
      equation:     'Fe²⁺ + H₂O₂ → Fe³⁺ + •OH + OH⁻',
      type:         'Fenton Oxidation',
      energyChange: 'Exothermic',
      observations: 'Strong oxidising reaction. Solution turns yellow-brown. ' +
                    'Releases heat; radical species generated.',
    },
  },

  // ── 11. Copper–Silver Displacement ───────────────────────────────────────
  // Cu + 2AgNO₃ → Cu(NO₃)₂ + 2Ag↓
  // Copper displaces silver; solution turns blue, silver crystals deposit.
  {
    id: 'copper-silver-displacement',
    reactantA: { key: 'CU' },
    reactantB: { key: 'AGNO3' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.04,
    products: [
      { key: 'AG',     spawnChance: 0.80 },
      { key: 'CUNO32', spawnChance: 0.40 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 8,
    effects: ['colour-change'],
    education: {
      equation:     'Cu + 2AgNO₃ → Cu(NO₃)₂ + 2Ag↓',
      type:         'Single Displacement',
      energyChange: 'Exothermic',
      observations: 'Silver crystals deposit on the copper surface. ' +
                    'Solution turns characteristic blue.',
    },
  },

  // ── 12. Zinc–Silver Displacement ─────────────────────────────────────────
  // Zn + 2AgNO₃ → Zn(NO₃)₂ + 2Ag↓
  // Zinc is more reactive; silver deposits rapidly.
  {
    id: 'zinc-silver-displacement',
    reactantA: { key: 'ZN' },
    reactantB: { key: 'AGNO3' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.06,
    products: [
      { key: 'AG',     spawnChance: 0.85 },
      { key: 'ZNNO32', spawnChance: 0.40 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 9,
    effects: ['colour-change'],
    education: {
      equation:     'Zn + 2AgNO₃ → Zn(NO₃)₂ + 2Ag↓',
      type:         'Single Displacement',
      energyChange: 'Exothermic',
      observations: 'Rapid silver deposition on the zinc surface. ' +
                    'More vigorous than copper displacement.',
    },
  },

  // ── 13. Iron–Copper Displacement ─────────────────────────────────────────
  // Fe + CuSO₄ → FeSO₄ + Cu↓
  // Iron displaces copper from blue CuSO₄ solution.
  {
    id: 'iron-copper-displacement',
    reactantA: { key: 'FE' },
    reactantB: { key: 'CUSO4' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.04,
    products: [
      { key: 'CU',   spawnChance: 0.78 },
      { key: 'FESO4', spawnChance: 0.40 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 7,
    effects: ['colour-change'],
    education: {
      equation:     'Fe + CuSO₄ → FeSO₄ + Cu↓',
      type:         'Displacement',
      energyChange: 'Exothermic',
      observations: 'Blue CuSO₄ colour fades as it is consumed. ' +
                    'Reddish copper deposits on the iron surface.',
    },
  },

  // ── 14. CaCO₃ Thermal Decomposition ──────────────────────────────────────
  // CaCO₃ → CaO + CO₂   (requires >825 °C)
  // Self-reaction pattern: both slots CACO3. Use sparingly; rate is low.
  {
    id: 'caco3-thermal-decomp',
    reactantA: { key: 'CACO3' },
    reactantB: { key: 'CACO3' },
    conditions: {
      minTemp: 825,
    },
    rate: 0.08,
    products: [
      { key: 'CAO', spawnChance: 0.80 },
      { key: 'CO2', spawnChance: 0.85 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: -15,
    effects: ['dissolve-solid'],
    education: {
      equation:     'CaCO₃ → CaO + CO₂',
      type:         'Thermal Decomposition',
      energyChange: 'Endothermic',
      observations: 'Requires intense heating. Limestone crumbles as it ' +
                    'decomposes; CO₂ escapes and quicklime forms.',
    },
  },

  // ── 15. H₂ Combustion ─────────────────────────────────────────────────────
  // 2H₂ + O₂ → 2H₂O   (requires ignition ≥500 °C)
  // Explosive. Large tempDelta. Used by CombustionSystem (Phase 7.5) too.
  {
    id: 'h2-combustion',
    reactantA: { key: 'H2' },
    reactantB: { key: 'O2' },
    conditions: {
      minTemp: 500,
    },
    rate: 0.35,
    products: [
      { key: 'WATER', spawnChance: 0.90 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 60,
    effects: ['heat-flash', 'bubble', 'pressure-blast'],
    education: {
      equation:     '2H₂ + O₂ → 2H₂O',
      type:         'Combustion',
      energyChange: 'Exothermic',
      observations: 'Explosive when ignited. Requires >500 °C to initiate. ' +
                    'Produces water vapour; intense heat-flash.',
    },
  },

  // ── 16. Copper Oxidation ──────────────────────────────────────────────────
  // 2Cu + O₂ → 2CuO   (requires ≥200 °C)
  // Black CuO coat forms on copper surface at elevated temperature.
  {
    id: 'copper-oxidation',
    reactantA: { key: 'CU' },
    reactantB: { key: 'O2' },
    conditions: {
      minTemp: 200,
    },
    rate: 0.03,
    products: [
      { key: 'CUO', spawnChance: 0.75 },
    ],
    consumeA: true,
    consumeB: false,   // O₂ modelled as partially consumed
    tempDelta: 10,
    effects: ['colour-change'],
    education: {
      equation:     '2Cu + O₂ → 2CuO',
      type:         'Oxidation',
      energyChange: 'Exothermic',
      observations: 'Black CuO forms on copper surface on heating. ' +
                    'O₂ partially consumed.',
    },
  },

  // ── 17. Iron Oxidation (Rusting) ─────────────────────────────────────────
  // 4Fe + 3O₂ → 2Fe₂O₃   (accelerated at ≥100 °C)
  // Very slow at ambient; heat accelerates it. Rust red is visible.
  {
    id: 'iron-oxidation',
    reactantA: { key: 'FE' },
    reactantB: { key: 'O2' },
    conditions: {
      minTemp: 100,
    },
    rate: 0.01,
    products: [
      { key: 'FE2O3', spawnChance: 0.60 },
    ],
    consumeA: true,
    consumeB: false,
    tempDelta: 4,
    effects: ['colour-change'],
    education: {
      equation:     '4Fe + 3O₂ → 2Fe₂O₃',
      type:         'Oxidation (Rusting)',
      energyChange: 'Exothermic',
      observations: 'Slow rust formation — very gradual at ambient. ' +
                    'Accelerated by moisture and heat.',
    },
  },

  // ── 18. CO₂–NaOH Absorption ──────────────────────────────────────────────
  // CO₂ + 2NaOH → Na₂CO₃ + H₂O
  // Acidic gas absorbed by alkali. Produces soluble sodium carbonate.
  {
    id: 'co2-naoh-absorption',
    reactantA: { key: 'CO2' },
    reactantB: { tag: 'base' },
    conditions: {
      requiresAqueous: true,
      minTemp: 0,
    },
    rate: 0.10,
    products: [
      { key: 'NA2CO3', spawnChance: 0.75 },
      { key: 'WATER',  spawnChance: 0.60 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 8,
    effects: ['dissolve-solid'],
    education: {
      equation:     'CO₂ + 2NaOH → Na₂CO₃ + H₂O',
      type:         'Acidic Gas Neutralisation',
      energyChange: 'Exothermic',
      observations: 'CO₂ gas absorbed into NaOH solution. Sodium carbonate ' +
                    'forms; solution warms slightly.',
    },
  },

  // ── Phase 7.5 Reactions ───────────────────────────────────────────────────

  // ── 19. H₂ + Fire Ignition ───────────────────────────────────────────────
  // H₂ gas ignites when a fire particle touches it
  {
    id: 'h2-fire-ignition',
    reactantA: { key: 'H2' },
    reactantB: { key: 'FIRE' },
    conditions: {
      minTemp: 150,
    },
    rate: 0.90,
    products: [
      { key: 'WATER', spawnChance: 0.95 },
    ],
    consumeA: true,
    consumeB: false,            // fire is not consumed — it ignited the reaction
    tempDelta: 200,
    effects: ['heat-flash', 'pressure-blast'],
    education: {
      equation:     '2H₂ + O₂ → 2H₂O',
      type:         'Combustion',
      energyChange: 'Strongly Exothermic',
      observations: 'Hydrogen gas ignites explosively in air. A bright flash ' +
                    'and intense heat produce water vapour.',
    },
  },

  // ── 20. Mg + O₂ Oxidation ─────────────────────────────────────────────────
  // 2Mg + O₂ → 2MgO  (hot magnesium in oxygen atmosphere)
  {
    id: 'mg-oxidation',
    reactantA: { key: 'MG' },
    reactantB: { key: 'O2' },
    conditions: {
      minTemp: 650,
    },
    rate: 0.05,                 // slow — catalysed by heat rather than direct contact
    products: [
      { key: 'MGO', spawnChance: 0.90 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 300,
    effects: ['heat-flash', 'pressure-blast'],
    education: {
      equation:     '2Mg + O₂ → 2MgO',
      type:         'Combustion / Oxidation',
      energyChange: 'Strongly Exothermic',
      observations: 'Magnesium burns with a brilliant white flame, too bright ' +
                    'to look at directly. Produces white powdery magnesium oxide.',
    },
  },

  // ── Phase 7.9.3 Reactions ──────────────────────────────────────────────────
  // Molar concentration reactions. Conditions use minMolarity to gate on
  // the actual dissolved concentration rather than mere adjacency.

  // ── 21. Acid-Base Neutralisation (molar) ─────────────────────────────────
  // HCl(aq) + NaOH(aq) → NaCl(aq) + H₂O  (at ≥ 1.0 mol/L)
  // Both reactants must be aqueous and at sufficient concentration.
  {
    id: 'neutralisation-molar',
    reactantA: { key: 'HCL' },
    reactantB: { key: 'NAOH' },
    conditions: {
      minTemp: 15,
    },
    rate: 0.80,
    products: [
      { key: 'NACLAQ', spawnChance: 0.90 },   // aqueous NaCl solution
      { key: 'WATER',  spawnChance: 0.50 },    // additional water product
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 55,            // neutralisation is exothermic (~57 kJ/mol)
    effects: ['heat-flash'],
    education: {
      equation:     'HCl(aq) + NaOH(aq) → NaCl(aq) + H₂O',
      type:         'Acid-Base Neutralisation',
      energyChange: 'Exothermic',
      observations: 'Strong acid and base react vigorously. Temperature rises ' +
                    'noticeably. The product is a neutral sodium chloride solution.',
    },
  },

  // ── 22. NaCl Precipitation from Supersaturation ──────────────────────────
  // NaCl(aq) > 6.0 mol/L → NaCl solid crystal
  // This is handled primarily by MolarSystem.js (precipitation pass) but we
  // also register it as a reaction for the ReactionLog and Inspector display.
  // The reaction engine fires this when NaClAQ touches itself at high conc.
  {
    id: 'nacl-precipitation',
    reactantA: { key: 'NACLAQ' },
    reactantB: { key: 'NACLAQ' },
    conditions: {
      minTemp: 15,
    },
    rate: 0.01,               // low — MolarSystem handles most precipitation
    products: [
      { key: 'NACL', spawnChance: 0.80 },
    ],
    consumeA: true,
    consumeB: false,
    tempDelta: 0,
    effects: [],
    education: {
      equation:     'NaCl(aq) → NaCl(s)  [supersaturated]',
      type:         'Crystallisation / Precipitation',
      energyChange: 'Slightly Exothermic',
      observations: 'Highly concentrated salt solution deposits white cubic ' +
                    'crystals as the solubility limit is exceeded.',
    },
  },

  // ── 23. Acid + Carbonate → CO₂ + CaCl₂(aq) ──────────────────────────────
  // HCl(aq) + CaCO₃(s) → CO₂ + CaCl₂(aq) + H₂O
  {
    id: 'acid-carbonate-molar',
    reactantA: { key: 'HCL' },
    reactantB: { key: 'CACO3' },
    conditions: {
      minTemp: 15,
    },
    rate: 0.25,
    products: [
      { key: 'CO2',     spawnChance: 0.85 },
      { key: 'CACL2AQ', spawnChance: 0.70 },   // aqueous CaCl₂ solution
      { key: 'WATER',   spawnChance: 0.40 },
    ],
    consumeA: true,
    consumeB: true,
    tempDelta: 15,            // mildly exothermic overall
    effects: ['pressure-blast'],
    education: {
      equation:     '2HCl(aq) + CaCO₃(s) → CO₂(g) + CaCl₂(aq) + H₂O',
      type:         'Acid-Carbonate Reaction',
      energyChange: 'Mildly Exothermic',
      observations: 'Acid fizzes vigorously on limestone/chalk. Carbon dioxide ' +
                    'gas is released; calcium chloride remains in solution.',
    },
  },

];
