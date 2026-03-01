/**
 * Caimen Chembox — colourUtils.js
 * Colour manipulation helpers. Used by Renderer and EffectsLayer.
 * All colours are represented as [r, g, b] arrays (0–255 each).
 */

import { clamp } from './mathUtils.js';

/**
 * Blend colour a toward colour b by factor t (0 = a, 1 = b).
 * @param {[number,number,number]} a
 * @param {[number,number,number]} b
 * @param {number} t  0–1
 * @returns {[number,number,number]}
 */
export function blendColour(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

/**
 * Apply a heat tint to a base colour.
 * Below threshold: returns base unchanged.
 * Above threshold: shifts toward red-orange glow.
 *
 * @param {[number,number,number]} base
 * @param {number} temp   current cell temperature °C
 * @param {number} [threshold=60]  °C at which tinting begins
 * @returns {[number,number,number]}
 */
export function heatTint(base, temp, threshold = 60) {
  if (temp <= threshold) return base;
  const t = clamp((temp - threshold) / 300, 0, 1);
  return [
    clamp(base[0] + Math.round(t * 120), 0, 255),
    clamp(base[1] - Math.round(t * 80),  0, 255),
    clamp(base[2] - Math.round(t * 100), 0, 255),
  ];
}

/**
 * Darken a colour by factor (0 = black, 1 = unchanged).
 * @param {[number,number,number]} colour
 * @param {number} factor  0–1
 * @returns {[number,number,number]}
 */
export function darken(colour, factor) {
  return [
    Math.round(colour[0] * factor),
    Math.round(colour[1] * factor),
    Math.round(colour[2] * factor),
  ];
}

/**
 * Lighten/brighten a colour by additive amount.
 * @param {[number,number,number]} colour
 * @param {number} amount  0–255
 * @returns {[number,number,number]}
 */
export function lighten(colour, amount) {
  return [
    clamp(colour[0] + amount, 0, 255),
    clamp(colour[1] + amount, 0, 255),
    clamp(colour[2] + amount, 0, 255),
  ];
}

/**
 * Add subtle per-pixel noise to a colour for a grainy material texture.
 * @param {[number,number,number]} colour
 * @param {number} amount  max noise magnitude per channel
 * @returns {[number,number,number]}
 */
export function addNoise(colour, amount) {
  const n = (Math.random() - 0.5) * 2 * amount;
  return [
    clamp(Math.round(colour[0] + n), 0, 255),
    clamp(Math.round(colour[1] + n), 0, 255),
    clamp(Math.round(colour[2] + n), 0, 255),
  ];
}

/**
 * Convert an [r,g,b] array to a CSS hex string.
 * @param {[number,number,number]} colour
 * @returns {string}  e.g. "#3dffb0"
 */
export function toHex(colour) {
  return '#' + colour.map(c => clamp(c, 0, 255).toString(16).padStart(2, '0')).join('');
}

/**
 * Convert a CSS hex string to an [r,g,b] array.
 * Accepts "#rrggbb" or "#rgb" forms.
 * @param {string} hex
 * @returns {[number,number,number]}
 */
export function fromHex(hex) {
  const h = hex.replace('#', '');
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}
