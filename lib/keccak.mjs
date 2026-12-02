/**
 * Pure JavaScript Keccak-256 implementation (Ethereum / EVM compatible).
 * Zero external dependencies — works identically in Node.js (ESM) and browsers.
 * Uses BigInt 64-bit lanes for exact Keccak-f[1600] permutation with 0x01 padding.
 */

const MASK64 = 0xffffffffffffffffn;

const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

const ROT = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];

function rotl64(x, n) {
  const shift = BigInt(n);
  if (shift === 0n) return x;
  return ((x << shift) | (x >> (64n - shift))) & MASK64;
}

function keccakF1600(state) {
  const C = new Array(5);
  const D = new Array(5);
  const B = new Array(25);

  for (let round = 0; round < 24; round++) {
    // Theta
    for (let x = 0; x < 5; x++) {
      C[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    }
    for (let x = 0; x < 5; x++) {
      D[x] = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) {
        state[x + y] ^= D[x];
      }
    }

    // Rho & Pi
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        const idx = x + 5 * y;
        const newX = y;
        const newY = (2 * x + 3 * y) % 5;
        B[newX + 5 * newY] = rotl64(state[idx], ROT[idx]);
      }
    }

    // Chi
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x++) {
        state[x + y] = B[x + y] ^ ((~B[(x + 1) % 5 + y] & MASK64) & B[(x + 2) % 5 + y]);
      }
    }

    // Iota
    state[0] ^= RC[round];
  }
}

/**
 * Compute Keccak-256 digest of a UTF-8 string or Uint8Array.
 * @param {string | Uint8Array} input
 * @returns {string} 0x-prefixed 64-char lowercase hex string
 */
export function keccak256(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const rate = 136; // 1088 bits for Keccak-256
  const state = new Array(25).fill(0n);

  // Pad with Keccak domain separator 0x01 ... 0x80
  const paddedLen = Math.ceil((bytes.length + 1) / rate) * rate;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] ^= 0x01;
  padded[paddedLen - 1] ^= 0x80;

  // Absorb
  for (let offset = 0; offset < paddedLen; offset += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let b = 0; b < 8; b++) {
        lane |= BigInt(padded[offset + i * 8 + b]) << BigInt(b * 8);
      }
      state[i] ^= lane;
    }
    keccakF1600(state);
  }

  // Squeeze 32 bytes
  let hex = '0x';
  for (let i = 0; i < 4; i++) {
    const lane = state[i];
    for (let b = 0; b < 8; b++) {
      const byte = Number((lane >> BigInt(b * 8)) & 0xffn);
      hex += byte.toString(16).padStart(2, '0');
    }
  }
  return hex;
}

/**
 * Compute 4-byte Solidity function selector for a canonical signature.
 * @param {string} signature e.g. "transfer(address,uint256)"
 * @returns {string} 0x-prefixed 8-char hex selector
 */
export function functionSelector(signature) {
  return keccak256(signature).slice(0, 10);
}
