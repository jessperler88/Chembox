/**
 * Caimen Chembox — mathUtils.js
 * Pure math helpers. No imports, no side effects.
 */

/**
 * Linear interpolation between a and b by t (0–1).
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Clamp value between min and max (inclusive).
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Returns a random integer in [min, max] inclusive.
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Returns true with probability p (0–1).
 * @param {number} p
 * @returns {boolean}
 */
export function chance(p) {
  return Math.random() < p;
}

/**
 * Shuffles an array in place using Fisher-Yates.
 * Returns the same array for chaining.
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Manhattan distance between two grid cells.
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @returns {number}
 */
export function manhattan(x1, y1, x2, y2) {
  return Math.abs(x2 - x1) + Math.abs(y2 - y1);
}

/**
 * Returns all [dx, dy] offsets for the 4 cardinal neighbours.
 * @returns {[number, number][]}
 */
export function cardinalOffsets() {
  return [[0, -1], [1, 0], [0, 1], [-1, 0]];
}

/**
 * Returns all [dx, dy] offsets for 8 neighbours (cardinal + diagonal).
 * @returns {[number, number][]}
 */
export function allNeighbourOffsets() {
  return [
    [-1, -1], [0, -1], [1, -1],
    [-1,  0],           [1,  0],
    [-1,  1], [0,  1], [1,  1],
  ];
}
