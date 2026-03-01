/**
 * Caimen Chembox — data/materials.js
 *
 * Pure data — zero imports, no logic. This file is intentionally dumb.
 * All chemical and physical properties live here. The MaterialRegistry
 * reads this array at startup; nothing else should import it directly.
 *
 * IDs 1–15 are fixed and must never be renumbered — they are stored in
 * grid.material[] as Uint8 values and referenced by reactions.js by key.
 *
 * Colour: [r, g, b]  0–255 each — used by Renderer for ImageData writes.
 * State constants match STATE enum: SOLID=0, LIQUID=1, GAS=2, DISSOLVED=3.
 * Density is relative (g/cm³ approx.) — used by DensitySystem for
 * displacement checks (denser sinks through lighter).
 */

export const MATERIALS = [

  // ── Liquids ──────────────────────────────────────────────────────────────

  {
    id: 1,
    key: 'WATER',
    displayName: 'Water',
    formula: 'H₂O',
    category: 'liquid',
    defaultState: 1,                    // STATE.LIQUID
    colour: [100, 180, 255],
    density: 1.0,
    viscosity: 0.3,                     // lateral spread tendency (0–1)
    thermalConductivity: 0.5,
    tags: ['aqueous', 'solvent'],
    boilingPoint: 100,
    freezingPoint: 0,
    spawnTemp: 20,
    solubility: null,
    // Phase 9.7.7c — water is an excellent neutron moderator and gamma absorber.
    // A 1-air-cell-deep layer of water (4 particle cells at 4× downscale) applies
    // (1 - 0.35)^4 ≈ 0.18 per tick — 82% neutron attenuation.  Strong enough to
    // visibly suppress fission chains behind a water shield.
    neutronAbsorption:   0.35,
    radiationAbsorption: 0.60,
    description: 'Universal solvent. Carrier for dissolved species. ' +
                 'Produced by neutralisation and many other reactions.',
  },

  {
    id: 2,
    key: 'HCL',
    displayName: 'Hydrochloric Acid',
    formula: 'HCl (aq)',
    category: 'acid',
    defaultState: 1,
    colour: [160, 225, 160],
    density: 1.18,
    viscosity: 0.25,
    thermalConductivity: 0.5,
    tags: ['acid', 'aqueous', 'strong-acid'],
    boilingPoint: 110,
    freezingPoint: -30,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Strong mineral acid. Reacts vigorously with carbonates, ' +
                 'metals, and bases. Produces CO₂ with CaCO₃ and H₂ with Zn.',
  },

  {
    id: 3,
    key: 'NAOH',
    displayName: 'Sodium Hydroxide',
    formula: 'NaOH (aq)',
    category: 'base',
    defaultState: 1,
    colour: [130, 160, 255],
    density: 1.5,
    viscosity: 0.4,
    thermalConductivity: 0.55,
    tags: ['base', 'aqueous', 'alkali', 'strong-base'],
    boilingPoint: 140,
    freezingPoint: 12,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Strong alkali. Neutralises acids in an exothermic reaction ' +
                 'producing NaCl and water. Turns phenolphthalein pink.',
  },

  {
    id: 4,
    key: 'H2O2',
    displayName: 'Hydrogen Peroxide',
    formula: 'H₂O₂',
    category: 'liquid',
    defaultState: 1,
    colour: [210, 232, 255],
    density: 1.45,
    viscosity: 0.3,
    thermalConductivity: 0.45,
    tags: ['oxidiser', 'aqueous', 'peroxide'],
    boilingPoint: 150,
    freezingPoint: -1,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Oxidising agent. Decomposes rapidly in the presence of ' +
                 'MnO₂ catalyst, producing O₂ bubbles and water.',
  },

  // ── Salts ────────────────────────────────────────────────────────────────

  {
    id: 5,
    key: 'NACL',
    displayName: 'Sodium Chloride',
    formula: 'NaCl',
    category: 'salt',
    defaultState: 0,                    // STATE.SOLID
    colour: [232, 224, 204],
    density: 2.17,
    viscosity: 0,
    thermalConductivity: 0.1,
    tags: ['salt', 'soluble', 'ionic'],
    boilingPoint: 1413,
    freezingPoint: 801,
    spawnTemp: 20,
    solubility: 'moderate',
    molarMass:         58.44,   // g/mol — NaCl
    molarIncrement:    0.25,    // mol/L added per dissolution event
    saturationMolarity: 6.1,   // ~360 g/L at 20°C; above this → precipitation
    precipitateKey:   'NACL',  // precipitates back as solid NaCl
    description: 'Table salt. Product of HCl + NaOH neutralisation and ' +
                 'AgNO₃ + KI precipitation. Dissolves in water.',
  },

  {
    id: 6,
    key: 'CUSO4',
    displayName: 'Copper(II) Sulfate',
    formula: 'CuSO₄',
    category: 'salt',
    defaultState: 0,
    colour: [28, 116, 255],
    density: 3.6,
    viscosity: 0,
    thermalConductivity: 0.08,
    tags: ['salt', 'soluble', 'copper-compound', 'transition-metal-salt'],
    boilingPoint: 650,
    freezingPoint: 200,
    spawnTemp: 20,
    solubility: 'moderate',
    molarMass:        159.61,   // g/mol — CuSO₄
    molarIncrement:    0.20,    // mol/L per dissolution
    saturationMolarity: 1.4,   // ~224 g/L at 20°C
    description: 'Vivid blue copper salt. Reacts with zinc metal by ' +
                 'displacement redox — the blue fades as copper deposits.',
  },

  {
    id: 7,
    key: 'CACO3',
    displayName: 'Calcium Carbonate',
    formula: 'CaCO₃',
    category: 'salt',
    defaultState: 0,
    colour: [240, 235, 220],
    density: 2.71,
    viscosity: 0,
    thermalConductivity: 0.1,
    tags: ['carbonate', 'salt', 'limestone', 'insoluble'],
    boilingPoint: 900,
    freezingPoint: 825,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Limestone / chalk. Fizzes in acid, releasing CO₂. ' +
                 'The solid dissolves as the reaction proceeds.',
  },

  {
    id: 8,
    key: 'AGNO3',
    displayName: 'Silver Nitrate',
    formula: 'AgNO₃',
    category: 'salt',
    defaultState: 0,
    colour: [200, 200, 205],
    density: 4.35,
    viscosity: 0,
    thermalConductivity: 0.07,
    tags: ['salt', 'soluble', 'silver-compound', 'ionic'],
    boilingPoint: 440,
    freezingPoint: 210,
    spawnTemp: 20,
    solubility: 'moderate',
    description: 'Forms white AgCl precipitate on contact with chloride ' +
                 'ions (NaCl, HCl). Precipitation clouds the solution.',
  },

  {
    id: 9,
    key: 'KI',
    displayName: 'Potassium Iodide',
    formula: 'KI',
    category: 'salt',
    defaultState: 0,
    colour: [245, 245, 248],
    density: 3.12,
    viscosity: 0,
    thermalConductivity: 0.09,
    tags: ['salt', 'soluble', 'iodide', 'ionic'],
    boilingPoint: 1330,
    freezingPoint: 680,
    spawnTemp: 20,
    solubility: 'moderate',
    description: 'White crystalline salt. Provides iodide ions for ' +
                 'precipitation reactions with silver nitrate.',
  },

  // ── Metals ───────────────────────────────────────────────────────────────

  {
    id: 10,
    key: 'ZN',
    displayName: 'Zinc',
    formula: 'Zn',
    category: 'metal',
    defaultState: 0,
    colour: [176, 196, 200],
    density: 7.14,
    viscosity: 0,
    thermalConductivity: 0.8,
    tags: ['metal', 'reactive-metal', 'reducing-agent'],
    boilingPoint: 907,
    freezingPoint: 420,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Reactive metal. Dissolves in HCl producing H₂ gas. ' +
                 'Displaces copper from CuSO₄ solution in a redox reaction.',
  },

  {
    id: 11,
    key: 'FE',
    displayName: 'Iron',
    formula: 'Fe',
    category: 'metal',
    defaultState: 0,
    colour: [128, 128, 135],
    density: 7.87,
    viscosity: 0,
    thermalConductivity: 0.85,
    tags: ['metal', 'transition-metal', 'ferrous', 'reducing-agent'],
    boilingPoint: 2862,
    freezingPoint: 1538,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Common structural metal. Reacts slowly with dilute acid. ' +
                 'Dense — sinks through most liquids.',
  },

  // ── Indicator ────────────────────────────────────────────────────────────

  {
    id: 12,
    key: 'PHPH',
    displayName: 'Phenolphthalein',
    formula: 'C₂₀H₁₄O₄',
    category: 'indicator',
    defaultState: 1,
    colour: [255, 200, 220],
    density: 1.3,
    viscosity: 0.35,
    thermalConductivity: 0.3,
    tags: ['indicator', 'aqueous', 'pH-indicator'],
    boilingPoint: 100,
    freezingPoint: -5,
    spawnTemp: 20,
    solubility: 'low',
    description: 'pH indicator. Colourless in acid; turns vivid pink/magenta ' +
                 'in alkaline conditions. Useful for detecting bases.',
  },

  // ── Catalyst ─────────────────────────────────────────────────────────────

  {
    id: 13,
    key: 'MNO2',
    displayName: 'Manganese Dioxide',
    formula: 'MnO₂',
    category: 'catalyst',
    defaultState: 0,
    colour: [78, 38, 38],
    density: 5.03,
    viscosity: 0,
    thermalConductivity: 0.06,
    tags: ['catalyst', 'oxidiser', 'insoluble'],
    boilingPoint: 535,
    freezingPoint: 530,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Dark brown catalyst. Dramatically accelerates the ' +
                 'decomposition of H₂O₂ into O₂ and water without being consumed.',
  },

  // ── Gases ────────────────────────────────────────────────────────────────

  {
    id: 14,
    key: 'CO2',
    displayName: 'Carbon Dioxide',
    formula: 'CO₂',
    category: 'gas',
    defaultState: 2,                    // STATE.GAS
    colour: [195, 218, 195],
    density: 0.0018,
    viscosity: 0,
    thermalConductivity: 0.02,
    tags: ['gas', 'acidic-gas', 'product'],
    upwardBias: 0.3,                    // heavier than air — drifts down-sideways
    diffusionRate: 0.6,
    boilingPoint: -78,
    freezingPoint: -78,
    spawnTemp: 20,
    solubility: 'gas',
    description: 'Dense gas produced by acid-carbonate reactions. ' +
                 'Heavier than air, so it tends to pool rather than rise.',
  },

  {
    id: 15,
    key: 'H2',
    displayName: 'Hydrogen',
    formula: 'H₂',
    category: 'gas',
    defaultState: 2,
    colour: [232, 232, 255],
    density: 0.00009,
    viscosity: 0,
    thermalConductivity: 0.03,
    tags: ['gas', 'flammable', 'product'],
    upwardBias: 0.95,                   // lightest element — shoots upward
    diffusionRate: 0.9,
    boilingPoint: -253,
    freezingPoint: -259,
    spawnTemp: 20,
    flammable: true,
    combustionTemp: 150,
    burnDuration: 20,
    burnProduct: null,                  // combusts instantly, no residue
    solubility: 'gas',
    description: 'Lightest gas. Produced when zinc or iron react with ' +
                 'hydrochloric acid. Rises rapidly and escapes.',
  },

  // ── Phase 4 reaction products ─────────────────────────────────────────────
  // IDs 16–18 are required as product materials for the ReactionEngine.
  // They are first-class materials: they appear in the palette, can be placed
  // manually, and fully participate in the physics and future reactions.

  {
    id: 16,
    key: 'O2',
    displayName: 'Oxygen',
    formula: 'O₂',
    category: 'gas',
    defaultState: 2,                    // STATE.GAS
    colour: [200, 232, 255],            // pale sky blue — visually distinct from H₂
    density: 0.00143,
    viscosity: 0,
    thermalConductivity: 0.026,
    tags: ['gas', 'oxidiser', 'product'],
    upwardBias: 0.55,                   // slightly buoyant but not as light as H₂
    diffusionRate: 0.75,
    boilingPoint: -183,
    freezingPoint: -218,
    spawnTemp: 20,
    solubility: 'gas',
    description: 'Oxygen gas. Produced by catalytic decomposition of H₂O₂ ' +
                 'over MnO₂. Moderately buoyant; rises and disperses.',
  },

  {
    id: 17,
    key: 'AGCL',
    displayName: 'Silver Chloride',
    formula: 'AgCl',
    category: 'salt',
    defaultState: 0,                    // STATE.SOLID — precipitate
    colour: [245, 242, 230],            // creamy white / pale yellow
    density: 5.56,                      // very dense — sinks rapidly through liquids
    viscosity: 0,
    thermalConductivity: 0.06,
    tags: ['salt', 'insoluble', 'precipitate', 'silver-compound'],
    boilingPoint: 1547,
    freezingPoint: 455,
    spawnTemp: 20,
    solubility: 'low',
    description: 'White insoluble precipitate. Formed when silver nitrate ' +
                 'meets any chloride source. Rapidly sinks through solution.',
  },

  {
    id: 18,
    key: 'CU',
    displayName: 'Copper',
    formula: 'Cu',
    category: 'metal',
    defaultState: 0,                    // STATE.SOLID
    colour: [184, 115, 51],             // characteristic reddish-brown
    density: 8.96,
    viscosity: 0,
    thermalConductivity: 0.92,
    tags: ['metal', 'transition-metal', 'product', 'reducing-agent'],
    boilingPoint: 2562,
    freezingPoint: 1085,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Copper metal. Deposited when zinc displaces Cu²⁺ ions from ' +
                 'CuSO₄ solution. The characteristic reddish deposit is ' +
                 'a classic observation of displacement redox.',
  },

  // ── Phase 7.3 materials — IDs 19–33 ─────────────────────────────────────
  // Products and new reactants for 12 additional reactions.
  // IDs are fixed. Never renumber.

  {
    id: 19,
    key: 'FECL2',
    displayName: 'Iron(II) Chloride',
    formula: 'FeCl₂',
    category: 'salt',
    defaultState: 0,                    // STATE.SOLID
    colour: [120, 140, 160],
    density: 3.16,
    viscosity: 0,
    thermalConductivity: 0.09,
    tags: ['salt', 'soluble', 'iron-compound', 'ferrous-salt'],
    boilingPoint: 1023,
    freezingPoint: 677,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Pale blue-green salt produced when iron reacts with ' +
                 'hydrochloric acid. Soluble; participates in Fenton oxidation.',
  },

  {
    id: 20,
    key: 'AGI',
    displayName: 'Silver Iodide',
    formula: 'AgI',
    category: 'salt',
    defaultState: 0,
    colour: [230, 210, 80],
    density: 5.68,
    viscosity: 0,
    thermalConductivity: 0.06,
    tags: ['salt', 'insoluble', 'precipitate', 'silver-compound'],
    boilingPoint: 1506,
    freezingPoint: 558,
    spawnTemp: 20,
    solubility: 'low',
    description: 'Vivid yellow precipitate. Forms instantly when silver ' +
                 'nitrate contacts iodide ions. Insoluble and very dense.',
  },

  {
    id: 21,
    key: 'HNO3',
    displayName: 'Nitric Acid',
    formula: 'HNO₃',
    category: 'acid',
    defaultState: 1,                    // STATE.LIQUID
    colour: [200, 240, 200],
    density: 1.51,
    viscosity: 0.25,
    thermalConductivity: 0.47,
    tags: ['acid', 'aqueous', 'strong-acid', 'oxidising-acid'],
    boilingPoint: 83,
    freezingPoint: -42,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Strong oxidising acid. Byproduct of AgNO₃ + HCl reaction. ' +
                 'Participates in acid reactions as an oxidising acid.',
  },

  {
    id: 22,
    key: 'KNO3',
    displayName: 'Potassium Nitrate',
    formula: 'KNO₃',
    category: 'salt',
    defaultState: 0,
    colour: [242, 242, 242],
    density: 2.11,
    viscosity: 0,
    thermalConductivity: 0.08,
    tags: ['salt', 'soluble', 'ionic', 'oxidiser'],
    boilingPoint: 400,
    freezingPoint: 334,
    spawnTemp: 20,
    solubility: 'moderate',
    description: 'White crystalline salt. Formed when silver nitrate reacts ' +
                 'with potassium iodide. Soluble oxidising salt.',
  },

  {
    id: 23,
    key: 'ZNCL2',
    displayName: 'Zinc Chloride',
    formula: 'ZnCl₂',
    category: 'salt',
    defaultState: 0,
    colour: [200, 215, 215],
    density: 2.91,
    viscosity: 0,
    thermalConductivity: 0.08,
    tags: ['salt', 'soluble', 'zinc-compound'],
    boilingPoint: 732,
    freezingPoint: 290,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Colourless soluble salt. Produced when zinc dissolves in ' +
                 'hydrochloric acid alongside hydrogen gas.',
  },

  {
    id: 24,
    key: 'CUNO32',
    displayName: 'Copper(II) Nitrate',
    formula: 'Cu(NO₃)₂',
    category: 'salt',
    defaultState: 0,
    colour: [60, 130, 220],
    density: 3.05,
    viscosity: 0,
    thermalConductivity: 0.08,
    tags: ['salt', 'soluble', 'copper-compound'],
    boilingPoint: 170,
    freezingPoint: 114,
    spawnTemp: 20,
    solubility: 'moderate',
    description: 'Deep blue copper salt. Formed when copper displaces silver ' +
                 'from silver nitrate solution. The blue colour is diagnostic.',
  },

  {
    id: 25,
    key: 'AG',
    displayName: 'Silver',
    formula: 'Ag',
    category: 'metal',
    defaultState: 0,
    colour: [210, 210, 220],
    density: 10.49,
    viscosity: 0,
    thermalConductivity: 0.95,
    tags: ['metal', 'transition-metal', 'product'],
    boilingPoint: 2162,
    freezingPoint: 962,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Lustrous silver metal. Deposited when a more reactive ' +
                 'metal (copper, zinc) displaces Ag⁺ from silver nitrate solution.',
  },

  {
    id: 26,
    key: 'ZNNO32',
    displayName: 'Zinc Nitrate',
    formula: 'Zn(NO₃)₂',
    category: 'salt',
    defaultState: 0,
    colour: [235, 240, 235],
    density: 2.07,
    viscosity: 0,
    thermalConductivity: 0.08,
    tags: ['salt', 'soluble', 'zinc-compound', 'oxidiser'],
    boilingPoint: 125,
    freezingPoint: 36,
    spawnTemp: 20,
    solubility: 'moderate',
    description: 'Colourless soluble salt formed when zinc displaces silver ' +
                 'from silver nitrate. Mildly oxidising.',
  },

  {
    id: 27,
    key: 'FESO4',
    displayName: 'Iron(II) Sulfate',
    formula: 'FeSO₄',
    category: 'salt',
    defaultState: 0,
    colour: [150, 180, 130],
    density: 3.65,
    viscosity: 0,
    thermalConductivity: 0.08,
    tags: ['salt', 'soluble', 'iron-compound', 'ferrous-salt'],
    boilingPoint: 330,
    freezingPoint: 690,
    spawnTemp: 20,
    solubility: 'moderate',
    description: 'Pale green soluble salt. Forms when iron displaces copper ' +
                 'from copper sulfate solution in a single displacement reaction.',
  },

  {
    id: 28,
    key: 'CAO',
    displayName: 'Calcium Oxide',
    formula: 'CaO',
    category: 'oxide',
    defaultState: 0,
    colour: [230, 225, 210],
    density: 3.35,
    viscosity: 0,
    thermalConductivity: 0.12,
    tags: ['oxide', 'insoluble', 'basic-oxide'],
    boilingPoint: 2613,
    freezingPoint: 2613,
    spawnTemp: 20,
    solubility: 'low',
    description: 'Quicklime. Produced by thermal decomposition of calcium ' +
                 'carbonate above 825 °C. Highly reactive with water.',
  },

  {
    id: 29,
    key: 'CUO',
    displayName: 'Copper(II) Oxide',
    formula: 'CuO',
    category: 'oxide',
    defaultState: 0,
    colour: [35, 25, 20],
    density: 6.31,
    viscosity: 0,
    thermalConductivity: 0.09,
    tags: ['oxide', 'insoluble', 'basic-oxide', 'copper-compound'],
    boilingPoint: 1800,
    freezingPoint: 1326,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Black copper oxide. Forms on copper surfaces when heated ' +
                 'in oxygen above 200 °C. Insoluble basic oxide.',
  },

  {
    id: 30,
    key: 'FE2O3',
    displayName: 'Iron(III) Oxide',
    formula: 'Fe₂O₃',
    category: 'oxide',
    defaultState: 0,
    colour: [160, 60, 30],
    density: 5.24,
    viscosity: 0,
    thermalConductivity: 0.07,
    tags: ['oxide', 'insoluble', 'ferric-oxide'],
    boilingPoint: 1565,
    freezingPoint: 1565,
    spawnTemp: 20,
    solubility: 'insoluble',
    description: 'Rust. The rust-red product of iron oxidation by oxygen, ' +
                 'especially in the presence of moisture and heat.',
  },

  {
    id: 31,
    key: 'NA2CO3',
    displayName: 'Sodium Carbonate',
    formula: 'Na₂CO₃',
    category: 'salt',
    defaultState: 0,
    colour: [240, 240, 248],
    density: 2.54,
    viscosity: 0,
    thermalConductivity: 0.09,
    tags: ['salt', 'soluble', 'carbonate', 'ionic'],
    boilingPoint: 851,
    freezingPoint: 851,
    spawnTemp: 20,
    solubility: 'moderate',
    description: 'Washing soda. Produced when CO₂ gas is absorbed by sodium ' +
                 'hydroxide solution. Soluble alkaline carbonate.',
  },

  {
    id: 32,
    key: 'CACL2',
    displayName: 'Calcium Chloride',
    formula: 'CaCl₂',
    category: 'salt',
    defaultState: 0,
    colour: [245, 245, 250],
    density: 2.15,
    viscosity: 0,
    thermalConductivity: 0.09,
    tags: ['salt', 'soluble', 'calcium-compound'],
    boilingPoint: 1935,
    freezingPoint: 772,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Highly soluble calcium salt. A dissolved byproduct of the ' +
                 'acid-carbonate reaction; forms in solution.',
  },

  {
    id: 33,
    key: 'FE3',
    displayName: 'Iron(III) Ion Solution',
    formula: 'Fe³⁺ (aq)',
    category: 'liquid',
    defaultState: 1,                    // STATE.LIQUID — aqueous
    colour: [195, 150, 60],
    density: 1.05,
    viscosity: 0.3,
    thermalConductivity: 0.45,
    tags: ['aqueous', 'ferric-ion', 'iron-compound'],
    boilingPoint: 100,
    freezingPoint: 0,
    spawnTemp: 20,
    solubility: 'high',
    description: 'Yellow-brown ferric ion solution. The oxidised product of ' +
                 'Fenton oxidation: Fe²⁺ + H₂O₂ → Fe³⁺ + radicals.',
  },

  // ── Phase 7.5 materials — IDs 34–39 ─────────────────────────────────────
  // Fire, plasma, and combustible materials.
  // IDs are fixed. Never renumber.

  {
    id: 34,
    key: 'FIRE',
    displayName: 'Fire',
    formula: 'Fire',
    category: 'energy',
    defaultState: 2,            // GAS — rises, displaced by solids/liquids
    colour: [255, 140, 20],     // base orange; Renderer animates this each frame
    density: 0.0001,
    viscosity: 0,
    thermalConductivity: 0.01,
    tags: ['fire', 'energy', 'hot'],
    upwardBias: 0.85,
    diffusionRate: 0.6,
    boilingPoint: 9999,
    freezingPoint: -9999,
    spawnTemp: 800,
    isFireParticle: true,       // CombustionSystem key flag
    fireLifetime: 80,           // ticks, stored in grid.velocityX[i]
    solubility: null,
    flammable: false,
    description: 'A self-sustaining exothermic reaction front. Radiates intense heat, ' +
                 'spreads to adjacent flammable materials, and is sustained by nearby oxygen.',
  },

  {
    id: 35,
    key: 'PLASMA',
    displayName: 'Plasma',
    formula: 'Plasma',
    category: 'energy',
    defaultState: 2,
    colour: [140, 200, 255],    // pale blue-white base; animated in Renderer
    density: 0.00001,
    viscosity: 0,
    thermalConductivity: 0.01,
    tags: ['plasma', 'energy', 'hot'],
    upwardBias: 0.95,
    diffusionRate: 0.8,
    boilingPoint: 9999,
    freezingPoint: -9999,
    spawnTemp: 1400,
    isPlasmaParticle: true,     // CombustionSystem key flag
    fireLifetime: 40,           // shorter lifetime; transitions to fire on burnout
    solubility: null,
    flammable: false,
    paletteHidden: true,        // spawned only via Plasma tool — not manually placeable
    description: 'Ionised superheated gas. Burns at extreme temperatures, ' +
                 'rapidly ignites everything nearby, and decays into fire before extinguishing.',
  },

  {
    id: 36,
    key: 'MG',
    displayName: 'Magnesium',
    formula: 'Mg',
    category: 'metal',
    defaultState: 0,
    colour: [200, 205, 210],    // silvery-grey
    density: 1.74,
    viscosity: 9999,
    thermalConductivity: 0.9,
    tags: ['metal', 'reactive-metal', 'flammable', 'reducing-agent'],
    flammable: true,
    combustionTemp: 650,        // °C
    burnDuration: 120,
    burnProduct: 'MGO',
    solubility: 'insoluble',
    spawnTemp: 20,
    description: 'Light reactive metal. Ignites at ~650°C and burns with ' +
                 'an intensely bright white flame, producing magnesium oxide.',
  },

  {
    id: 37,
    key: 'MGO',
    displayName: 'Magnesium Oxide',
    formula: 'MgO',
    category: 'base',
    defaultState: 0,
    colour: [230, 230, 225],    // white powder
    density: 3.58,
    viscosity: 9999,
    thermalConductivity: 0.45,
    tags: ['metal-oxide', 'base', 'insoluble', 'product'],
    flammable: false,
    solubility: 'low',
    spawnTemp: 20,
    description: 'White powdery oxide produced when magnesium burns. ' +
                 'Slightly basic — reacts slowly with water and acids.',
  },

  {
    id: 38,
    key: 'WOOD',
    displayName: 'Wood',
    formula: 'Wood',
    category: 'organic',
    defaultState: 0,
    colour: [120, 80, 40],      // brown
    density: 0.6,
    viscosity: 9999,
    thermalConductivity: 0.15,
    tags: ['organic', 'flammable', 'solid'],
    flammable: true,
    combustionTemp: 300,
    burnDuration: 200,
    burnProduct: 'CHAR',
    solubility: 'insoluble',
    spawnTemp: 20,
    description: 'Organic solid. Ignites at 300°C and burns slowly, ' +
                 'leaving charcoal residue.',
  },

  {
    id: 39,
    key: 'CHAR',
    displayName: 'Charcoal',
    formula: 'C',
    category: 'organic',
    defaultState: 0,
    colour: [35, 30, 28],       // near-black
    density: 0.5,
    viscosity: 9999,
    thermalConductivity: 0.08,
    tags: ['organic', 'flammable', 'carbon', 'solid', 'product'],
    flammable: true,
    combustionTemp: 500,
    burnDuration: 350,
    burnProduct: null,          // burns away completely
    solubility: 'insoluble',
    spawnTemp: 20,
    description: 'Carbon-rich residue from burnt wood. Burns at a higher ' +
                 'temperature than wood, producing CO₂.',
  },

  // ── Phase 7.9.3 materials — IDs 40–41 ────────────────────────────────────
  // Aqueous solution materials produced by dissolution + molar reactions.
  // Their concentration field carries mol/L (0–10) instead of the usual 0–1 opacity.

  {
    id: 40,
    key: 'NACLAQ',
    displayName: 'NaCl Solution',
    formula: 'NaCl(aq)',
    category: 'liquid',
    defaultState: 1,                    // STATE.LIQUID
    colour: [232, 244, 248],            // pale blue-white — nearly transparent
    density: 1.04,
    viscosity: 0.3,
    thermalConductivity: 0.6,
    tags: ['aqueous', 'salt-solution', 'ionic'],
    boilingPoint: 101,
    freezingPoint: -2,
    spawnTemp: 20,
    solubility: null,                   // solutions don't dissolve further
    molarMass:         58.44,           // g/mol — matches NACL
    molarIncrement:    0.25,
    saturationMolarity: 6.1,
    precipitateKey:   'NACL',          // precipitates as solid NaCl crystals
    description: 'Aqueous sodium chloride solution. Formed when NaCl dissolves ' +
                 'in water. At high concentrations (>6 mol/L) it precipitates ' +
                 'as white salt crystals.',
  },

  {
    id: 41,
    key: 'CACL2AQ',
    displayName: 'CaCl₂ Solution',
    formula: 'CaCl₂(aq)',
    category: 'liquid',
    defaultState: 1,                    // STATE.LIQUID
    colour: [240, 248, 232],            // pale green-white
    density: 1.09,
    viscosity: 0.3,
    thermalConductivity: 0.6,
    tags: ['aqueous', 'salt-solution', 'calcium-compound'],
    boilingPoint: 101,
    freezingPoint: -3,
    spawnTemp: 20,
    solubility: null,
    molarMass:        110.98,           // g/mol — CaCl₂
    molarIncrement:    0.20,
    saturationMolarity: 6.7,           // ~744 g/L at 20°C — very soluble
    description: 'Aqueous calcium chloride solution. Formed by the acid-carbonate ' +
                 'reaction (HCl + CaCO₃). Highly soluble; rarely precipitates under ' +
                 'normal conditions.',
  },

  // ── Wall Materials (Phase 9.7.4) — IDs 42–51 ─────────────────────────────
  //
  // Wall-class materials are gravity-immune while in STATE.SOLID (isWallMaterial: true).
  // They remain pinned until destroyed by one of two pathways:
  //   • Heat   — TemperatureSystem drives state to LIQUID/GAS at freezingPoint/boilingPoint
  //   • Stress — PressureSystem._passWallStress converts to fragment or crush product
  //
  // IDs 42–47: the six placeable wall tiles.
  // IDs 48–51: fragment / failure products (paletteHidden — spawned by shattering only).
  //
  // Architecture note: fragment products intentionally omit isWallMaterial so
  // they fall under gravity immediately after being spawned by _shatterWallCell.

  // ── Lab-Themed Wall Materials ─────────────────────────────────────────────

  {
    id: 42,
    key: 'BOROSILICATE',
    displayName: 'Borosilicate Glass',
    formula: 'SiO₂·B₂O₃',
    category: 'wall-material',
    // defaultState: 1 (LIQUID) means between freezingPoint and boilingPoint the
    // material flows. Below freezingPoint it is SOLID (wall). Above boilingPoint
    // it becomes GAS (vapour). Spawn temp (20 °C) is well below freezingPoint
    // so it spawns as SOLID.
    defaultState: 1,
    colour: [210, 230, 240],      // faint cool blue-white
    density: 2.23,
    viscosity: 9999,              // does not spread as liquid
    thermalConductivity: 0.28,
    tags: ['glass', 'wall-material', 'brittle', 'lab-material'],
    isWallMaterial: true,
    freezingPoint: 1650,          // melts at ~1,650 °C
    boilingPoint:  2800,
    spawnTemp:     20,
    solubility:    'insoluble',
    pressureResistanceMPa: 1000,  // compressive — very high
    shatterStrengthMPa:    40,    // tensile / sharp-impact threshold
    shatterProductKey:     'GLASS_FRAG',
    description:
      'Heat-resistant lab glass (Pyrex-type). Immune to thermal shock. ' +
      'Shatters under sharp pressure spikes or explosions above ~40 MPa. ' +
      'Melts above 1,650 °C.',
  },

  {
    id: 43,
    key: 'HEAT_PLATE',
    displayName: 'Lab Heat Plate',
    formula: 'Steel/Ceramic',
    category: 'wall-material',
    defaultState: 1,
    colour: [60, 60, 65],         // dark metal grey
    density: 7.5,
    viscosity: 9999,
    thermalConductivity: 0.60,
    tags: ['wall-material', 'heat-source', 'lab-material', 'electrical'],
    isWallMaterial: true,
    isHeatPlate:    true,         // flag read by TemperatureSystem._passWallHeating
    heatPlateCap:   175,          // regulated output ceiling in °C
    freezingPoint:  1450,         // steel-housing structural failure
    boilingPoint:   2700,
    spawnTemp:      20,
    solubility:     'insoluble',
    pressureResistanceMPa: 400,   // structural steel yield — deforms under extreme blast
    crushProductKey:       'FE',  // collapses to iron fragments
    description:
      'Embedded electric heating element in a ceramic-steel housing. ' +
      'Actively heats adjacent cells up to 175 °C each tick. ' +
      'Deforms under extreme pressure (>400 MPa). Melts above ~1,450 °C.',
  },

  {
    id: 44,
    key: 'ALUMINA',
    displayName: 'Alumina Ceramic',
    formula: 'Al₂O₃',
    category: 'wall-material',
    defaultState: 1,
    colour: [245, 240, 230],      // off-white / ivory
    density: 3.95,
    viscosity: 9999,
    thermalConductivity: 0.35,
    tags: ['ceramic', 'wall-material', 'brittle', 'lab-material', 'insulator'],
    isWallMaterial: true,
    freezingPoint:  2072,
    boilingPoint:   3000,
    spawnTemp:      20,
    solubility:     'insoluble',
    pressureResistanceMPa: 2750,  // compressive — midpoint 2,500–3,000 MPa
    shatterStrengthMPa:    350,   // tensile — midpoint 300–400 MPa
    shatterProductKey:     'CERAMIC_FRAG',
    description:
      'High-purity technical ceramic used in crucibles and high-temp insulators. ' +
      'Extremely hard and heat-resistant. Fails catastrophically — ' +
      'no gradual cracking, only sudden fracture above 350 MPa.',
  },

  // ── General / Industrial Wall Materials ────────────────────────────────────

  {
    id: 45,
    key: 'R_CONCRETE',
    displayName: 'Reinforced Concrete',
    formula: 'SiO₂/CaCO₃/Fe',
    category: 'wall-material',
    // Concrete has no clean molten phase — it crumbles at high temp.
    // defaultState: 0 means it stays SOLID until it hits freezingPoint (structural
    // failure at ~1,350 °C). boilingPoint is unreachably high.
    defaultState: 0,
    colour: [150, 148, 144],      // medium warm grey
    density: 2.4,
    viscosity: 9999,
    thermalConductivity: 0.25,
    tags: ['concrete', 'wall-material', 'structural', 'composite'],
    isWallMaterial: true,
    freezingPoint:  1350,         // structural failure (cement decomp. begins ~600 °C)
    boilingPoint:   9999,
    spawnTemp:      20,
    solubility:     'insoluble',
    pressureResistanceMPa: 32,    // compressive — midpoint 25–40 MPa
    shatterStrengthMPa:     4,    // tensile — midpoint 3–5 MPa; weak to explosions
    shatterProductKey:     'CONC_RUBBLE',
    description:
      'Composite material with embedded steel rebar. Strong against sustained ' +
      'static loads but weak to explosive pressure spikes. ' +
      'Structurally compromised above ~600 °C; fails completely at ~1,350 °C.',
  },

  {
    id: 46,
    key: 'H_STEEL',
    displayName: 'Hardened Steel',
    formula: 'Fe·C alloy',
    category: 'wall-material',
    defaultState: 1,
    colour: [90, 95, 100],        // blue-grey metal
    density: 7.85,
    viscosity: 9999,
    thermalConductivity: 0.75,
    tags: ['metal', 'wall-material', 'structural', 'ductile'],
    isWallMaterial: true,
    freezingPoint:  1440,         // midpoint 1,370–1,510 °C
    boilingPoint:   2900,
    spawnTemp:      20,
    solubility:     'insoluble',
    pressureResistanceMPa: 325,   // yield strength — midpoint 250–400 MPa
    // Steel yields plastically — no shatterProductKey.
    // Converts to iron (FE) representing deformed scrap metal.
    crushProductKey: 'FE',
    description:
      'Dense structural alloy. Absorbs shock and deforms rather than shattering — ' +
      'the best blast containment material available. ' +
      'Melts above ~1,440 °C.',
  },

  {
    id: 47,
    key: 'DIAMOND',
    displayName: 'Diamond',
    formula: 'C',
    category: 'wall-material',
    // Diamond sublimates / burns rather than melting cleanly. defaultState: 0
    // keeps it SOLID through its full temperature range until the phase thresholds.
    defaultState: 0,
    colour: [200, 230, 255],      // pale icy blue-white
    density: 3.51,
    viscosity: 9999,
    thermalConductivity: 0.95,    // exceptionally high — spreads heat rapidly
    tags: ['carbon', 'wall-material', 'crystal', 'ultra-hard'],
    isWallMaterial: true,
    freezingPoint:  3550,         // sublimation point in inert atmosphere
    boilingPoint:   3600,
    spawnTemp:      20,
    solubility:     'insoluble',
    pressureResistanceMPa: 9000,  // midpoint 8,000–10,000 MPa — near-immune
    shatterStrengthMPa:    800,   // cleaves along crystal planes under directional shock
    shatterProductKey:     'DIAMOND_SHARD',
    // TODO: oxidation reaction (burns in O₂ above ~800 °C → CO₂) once an O₂
    // gas material is added to the simulation.
    description:
      'Crystalline carbon with extreme hardness. Nearly immune to pressure waves. ' +
      'Cleaves under sharp directional shocks above 800 MPa. ' +
      'Conducts heat rapidly. Burns in oxygen above ~800 °C (not yet modelled).',
  },

  // ── Fragment / Failure Products — IDs 48–51 ────────────────────────────────
  // These are plain solids produced by _shatterWallCell / _crushWallCell.
  // No isWallMaterial flag — they fall under gravity immediately.
  // paletteHidden: true — not selectable in the palette; spawn only.

  {
    id: 48,
    key: 'GLASS_FRAG',
    displayName: 'Glass Fragments',
    formula: 'SiO₂·B₂O₃',
    category: 'wall-material-product',
    defaultState: 0,
    colour: [190, 215, 225],      // slightly darker than parent glass
    density: 2.23,
    viscosity: 0,                 // falls freely as loose shards
    thermalConductivity: 0.28,
    tags: ['glass', 'fragment', 'product', 'sharp'],
    isWallMaterial: false,
    paletteHidden:  true,
    freezingPoint:  1650,
    boilingPoint:   2800,
    spawnTemp:      20,
    solubility:     'insoluble',
    description:
      'Shattered borosilicate glass fragments. Subject to gravity. ' +
      'Re-melts above 1,650 °C.',
  },

  {
    id: 49,
    key: 'CERAMIC_FRAG',
    displayName: 'Ceramic Fragments',
    formula: 'Al₂O₃',
    category: 'wall-material-product',
    defaultState: 0,
    colour: [220, 215, 205],
    density: 3.95,
    viscosity: 0,
    thermalConductivity: 0.35,
    tags: ['ceramic', 'fragment', 'product'],
    isWallMaterial: false,
    paletteHidden:  true,
    freezingPoint:  2072,
    boilingPoint:   3000,
    spawnTemp:      20,
    solubility:     'insoluble',
    description:
      'Alumina ceramic shards. Dense and hard but no longer load-bearing. ' +
      'Subject to gravity.',
  },

  {
    id: 50,
    key: 'CONC_RUBBLE',
    displayName: 'Concrete Rubble',
    formula: 'SiO₂/CaCO₃',
    category: 'wall-material-product',
    defaultState: 0,
    colour: [130, 128, 124],
    density: 2.4,
    viscosity: 0,
    thermalConductivity: 0.25,
    tags: ['concrete', 'rubble', 'fragment', 'product'],
    isWallMaterial: false,
    paletteHidden:  true,
    freezingPoint:  1350,
    boilingPoint:   9999,
    spawnTemp:      20,
    solubility:     'insoluble',
    description:
      'Broken concrete rubble. Falls freely. Structurally inert.',
  },

  {
    id: 51,
    key: 'DIAMOND_SHARD',
    displayName: 'Diamond Shards',
    formula: 'C',
    category: 'wall-material-product',
    defaultState: 0,
    colour: [185, 215, 245],
    density: 3.51,
    viscosity: 0,
    thermalConductivity: 0.95,
    tags: ['carbon', 'fragment', 'product', 'crystal'],
    isWallMaterial: false,
    paletteHidden:  true,
    freezingPoint:  3550,
    boilingPoint:   3600,
    spawnTemp:      20,
    solubility:     'insoluble',
    description:
      'Diamond crystal fragments — still extremely hard but no longer anchored. ' +
      'Subject to gravity.',
  },


  // —— Nuclear materials (Phase 9.7.6) ————————————————————————————

  {
    id: 52,
    key: 'PLUTONIUM',
    displayName: 'Plutonium',
    formula: 'Pu-239',
    category: 'nuclear',
    defaultState: 1,
    colour: [58, 122, 58],
    density: 19.8,
    viscosity: 9999,
    thermalConductivity: 0.06,
    tags: ['radioactive', 'fissile', 'nuclear', 'metal'],
    isWallMaterial: true,
    isRadioactive: true,
    isFissile: true,
    decayHeatPerTick: 0.06,         // °C per tick (reduced 5× for gradual self-heating)
    radiationEmissionPerTick: 0.4,  // flux units per tick (reduced 5×)
    spontaneousNeutronRate: 0.005,
    radiationAbsorption: 0.85,      // dense metal — absorbs most radiation it receives
    neutronAbsorption: 0.05,        // fissile — low neutron absorption (triggers fission instead)
    // Phase 9.7.7: fission trigger properties
    fissionNeutronThreshold:  5.0,  // neutronFlux required to trigger fission (Pu-239 is very reactive)
    fissionHeatRelease:    1200,    // °C spike on fission event
    // Reduced from 2.5 (9.7.7c) → 1.4 (9.7.7d): each fission produces fewer
    // secondary neutrons so chain propagation is slower and requires larger masses.
    fissionNeutronMultiplier: 1.4,
    fissionRadiationBurst: 80.0,    // radiationFlux units injected in burst radius
    // Phase 9.7.7d: Pu is susceptible to pressure wave perturbation.
    // PressureSystem._passParticleNudge reads this flag to bypass the isWallMaterial
    // solid immunity and the SOLID_NUDGE_MAX_DENSITY cap during blast shockwaves,
    // and to use a reduced effective density for liquid-state nudge threshold.
    // This lets fission pressure waves visibly push and scatter molten/solid Pu.
    fissionPressureSensitive: true,
    freezingPoint: 640,
    boilingPoint:  3230,
    spawnTemp:     20,
    solubility:    'insoluble',
    description:
      'Plutonium-239. Fissile metal with continuous alpha decay and self-heating. ' +
      'Passive emitter — fission chain reactions need a neutron source (Phase 9.7.7).',
  },

  {
    id: 53,
    key: 'THORIUM',
    displayName: 'Thorium',
    formula: 'Th-232',
    category: 'nuclear',
    defaultState: 1,
    colour: [74, 90, 58],
    density: 11.7,
    viscosity: 9999,
    thermalConductivity: 0.054,
    tags: ['radioactive', 'fertile', 'nuclear', 'metal'],
    isWallMaterial: true,
    isRadioactive: true,
    isFertile: true,
    decayHeatPerTick: 0.01,         // very slow decay — long half-life (reduced 5×)
    radiationEmissionPerTick: 0.06, // very weak emitter (reduced 5×)
    spontaneousNeutronRate: 0.0,
    radiationAbsorption: 0.80,
    neutronAbsorption: 0.30,
    freezingPoint: 1750,
    boilingPoint:  4820,
    spawnTemp:     20,
    solubility:    'insoluble',
    description:
      'Thorium-232. Fertile metal; absorbs neutrons and breeds into fissile ' +
      'material. Long half-life — very low heat and radiation output at rest.',
  },


  {
    id: 54,
    key: 'NEUTRON',
    displayName: 'Neutron',
    formula: 'n⁰',
    category: 'nuclear',
    // STATE.GAS so GasDiffusionSystem can scan it — but diffusionRate: 0 opts
    // it out of gas diffusion entirely.  All movement handled by
    // NuclearSystem._passNeutronParticles (ballistic, 4 cells/tick).
    defaultState: 2,
    colour: [180, 230, 255],       // pale cyan-white
    density: 0.001,                // essentially massless
    viscosity: 0,
    diffusionRate: 0.0,            // opt out of GasDiffusionSystem
    isNeutronParticle: true,       // gate flag for NuclearSystem particle pass
    neutronAbsorption: 0.0,        // doesn't attenuate its own kind
    radiationAbsorption: 0.0,      // doesn't heat up from radiation
    spawnTemp: 20,
    solubility: 'insoluble',
    tags: ['neutron', 'nuclear', 'particle'],
    description:
      'Free neutron particle. Travels ballistically at high speed, ' +
      'injecting neutron flux along its path. Contact with Plutonium ' +
      'immediately triggers fission. Short-lived — decays after ~40 ticks.',
  },

  // ── Phase 9.7.7c ─────────────────────────────────────────────────────────

  {
    id: 55,
    key: 'DEPLETED_PU',
    displayName: 'Depleted Plutonium',
    formula: 'Pu (depleted)',
    category: 'nuclear',
    defaultState: 1,
    colour: [38, 72, 38],             // darker, desaturated green vs Pu [58,122,58]
    density: 19.8,
    viscosity: 9999,
    thermalConductivity: 0.06,
    tags: ['radioactive', 'nuclear', 'metal', 'depleted'],
    isRadioactive: true,              // still emits, but weakly
    isFissile: false,                 // cannot be triggered to fission again
    decayHeatPerTick: 0.008,          // residual heat — dissipates over ~60 s
    // Per-material activity decay override — faster fade than Pu (0.9999).
    // 0.9995^3600 ≈ 0.165 — fades to ~17% at 60 s (3600 ticks at 60 ticks/s).
    // Read in NuclearSystem._passPassiveDecay via:
    //   def.depletedActivityDecay ?? NUCLEAR.RADIOACTIVE_ACTIVITY_DECAY
    depletedActivityDecay: 0.9995,
    radiationEmissionPerTick: 0.08,   // weak residual emission
    spontaneousNeutronRate: 0.0,      // no longer emits neutrons
    radiationAbsorption: 0.85,
    neutronAbsorption: 0.05,
    freezingPoint: 640,
    boilingPoint:  3230,
    spawnTemp:     20,
    solubility:    'insoluble',
    description:
      'Depleted Plutonium — post-fission residue. Retains residual radioactivity ' +
      'and heat that dissipates over ~60 seconds. Cannot undergo further fission.',
  },

];