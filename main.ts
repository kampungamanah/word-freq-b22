// Fastest Top-10 Word Frequency Sprint in Node.
//
// Contract: read the single test file /input/<id>.in (ASCII: lowercase
// words a-z separated by whitespace), write the 10 most frequent words to
// /output/<id>.out as "<word> <count>", ordered by count descending and
// then by word ascending in byte order. Fewer than 10 distinct words ->
// all of them; no words -> an empty file.
//
// Method, in one pass over the raw bytes:
//  * A word is a maximal run of bytes >= 'a' (the input alphabet is only
//    a-z plus space/tab/LF/CR, all below 'a'), so tokenizing is two
//    tight loops and never allocates a string per word.
//  * While scanning a word we build key11: its first 11 letters packed
//    as base-27 digits (a=1..z=26, missing letters 0) into one exact
//    double (< 27^11 < 2^53). For words of at most 11 letters key11 is
//    unique, and numeric order on key11 is exactly lexicographic byte
//    order (0 padding makes a prefix sort before its extensions).
//  * Counting uses a custom open-addressing table over typed arrays.
//    Short words compare by key11 alone; long words also fold every
//    byte past the 11th into the hash and are confirmed by a full byte
//    comparison against the stored occurrence, so hash collisions can
//    never merge two different words (counts stay exact for words of
//    3,000 letters and for the word "constructor" alike).
//  * The top 10 are selected by sweeping the table once and keeping a
//    sorted list of ten; most distinct words are rejected by a single
//    count comparison against the current 10th place, and ties at the
//    cutoff are settled by the exact word order above, never by
//    arrival order.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

// ---- locate this test's input/output pair -------------------------------
// Grading runs `node main.ts` with no arguments: the test is the only
// file in /input and the answer goes to /output/<id>.out. Explicit
// arguments (local runs) take precedence when given.
let inPath: string;
let outPath: string;
if (process.argv[2]) {
  inPath = process.argv[2];
  outPath = process.argv[3];
} else {
  const files = readdirSync('/input');
  const f = files.find((x) => x.endsWith('.in')) ?? files[0];
  const id = f.endsWith('.in') ? f.slice(0, -3) : f;
  inPath = '/input/' + f;
  outPath = '/output/' + id + '.out';
  mkdirSync('/output', { recursive: true });
}

const buf: Buffer = readFileSync(inPath);
const n = buf.length;

// POW27[k] = 27^k. A short word accumulates acc = acc*27 + letter, and
// key11 = acc * 27^(11-len) left-aligns it into the 11-digit base-27
// field, so one multiply per word replaces a table load per letter.
const POW27 = new Float64Array(12);
POW27[0] = 1;
for (let i = 1; i < 12; i++) POW27[i] = POW27[i - 1] * 27;

// ---- counting table (open addressing, linear probing) -------------------
// 2^18 slots: the heaviest tests hold ~88k distinct words, so the load
// stays near 1/3 and probe chains stay at one or two steps; grow() is
// only a safety net for inputs beyond the stated sizes.
let cap = 1 << 18;
let mask = cap - 1;
let hashA = new Uint32Array(cap);
let keyA = new Float64Array(cap);
let startA = new Int32Array(cap);
let lenA = new Int32Array(cap); // 0 marks an empty slot (words have len>=1)
let cntA = new Int32Array(cap);
let distinct = 0;
const slotList: number[] = []; // occupied slots, for the top-10 sweep

function grow(): void {
  const oHash = hashA, oKey = keyA, oStart = startA, oLen = lenA, oCnt = cntA;
  const oCap = cap;
  cap *= 2;
  mask = cap - 1;
  hashA = new Uint32Array(cap);
  keyA = new Float64Array(cap);
  startA = new Int32Array(cap);
  lenA = new Int32Array(cap);
  cntA = new Int32Array(cap);
  slotList.length = 0;
  for (let s = 0; s < oCap; s++) {
    const l = oLen[s];
    if (l === 0) continue;
    let idx = oHash[s] & mask;
    while (lenA[idx] !== 0) idx = (idx + 1) & mask;
    hashA[idx] = oHash[s];
    keyA[idx] = oKey[s];
    startA[idx] = oStart[s];
    lenA[idx] = l;
    cntA[idx] = oCnt[s];
    slotList.push(idx);
  }
}

// ---- single scan: tokenize + count --------------------------------------
let i = 0;
while (i < n) {
  while (i < n && buf[i] < 97) i++; // skip whitespace (all bytes < 'a')
  if (i >= n) break;
  const start = i;
  // First 11 letters: acc packs them as base-27 digits.
  let acc = 0;
  let pos = 0;
  while (i < n && buf[i] >= 97 && pos < 11) {
    acc = acc * 27 + (buf[i] - 96);
    pos++;
    i++;
  }
  let key: number;
  let hh: number;
  let len: number;
  if (i >= n || buf[i] < 97) {
    // Short word: left-align acc into key11 and avalanche it for the table.
    len = pos;
    key = acc * POW27[11 - len];
    hh = (key | 0) ^ Math.imul((key / 4294967296) | 0, 2654435761);
  } else {
    // Long word: key11 is the first 11 letters as-is; the table hash
    // keeps folding every remaining byte so long families that share a
    // prefix still spread across the table.
    key = acc;
    let h = (key | 0) ^ Math.imul((key / 4294967296) | 0, 2654435761);
    while (i < n && buf[i] >= 97) {
      h = Math.imul(h ^ (buf[i] - 96), 33);
      pos++;
      i++;
    }
    len = pos;
    hh = h ^ Math.imul(len, 40503);
  }
  hh ^= hh >>> 16;
  hh = Math.imul(hh, 2246822519);
  hh ^= hh >>> 13;
  hh = hh >>> 0;

  let idx = hh & mask;
  for (;;) {
    const l = lenA[idx];
    if (l === 0) {
      if ((distinct + 1) * 10 > cap * 7) {
        grow();
        idx = hh & mask;
        while (lenA[idx] !== 0) idx = (idx + 1) & mask;
      }
      hashA[idx] = hh;
      keyA[idx] = key;
      startA[idx] = start;
      lenA[idx] = len;
      cntA[idx] = 1;
      slotList.push(idx);
      distinct++;
      break;
    }
    if (len <= 11) {
      if (l === len && keyA[idx] === key) {
        cntA[idx]++;
        break;
      }
    } else if (hashA[idx] === hh && l === len && keyA[idx] === key) {
      // Long word: confirm with a full byte comparison before counting.
      const s0 = startA[idx];
      let same = true;
      for (let k = 11; k < len; k++) {
        if (buf[s0 + k] !== buf[start + k]) { same = false; break; }
      }
      if (same) {
        cntA[idx]++;
        break;
      }
    }
    idx = (idx + 1) & mask;
  }
}

// ---- top-10 selection -----------------------------------------------------
// Is the word in slot `a` strictly before the word in slot `b` in byte
// order? key11 decides unless the first 11 letters agree, in which case
// a prefix word wins, else the remaining bytes decide.
function wordLess(a: number, b: number): boolean {
  const ka = keyA[a], kb = keyA[b];
  if (ka !== kb) return ka < kb;
  const la = lenA[a], lb = lenA[b];
  if (la <= 11 || lb <= 11) return la < lb;
  const sa = startA[a], sb = startA[b];
  const m = la < lb ? la : lb;
  for (let k = 11; k < m; k++) {
    const d = buf[sa + k] - buf[sb + k];
    if (d !== 0) return d < 0;
  }
  return la < lb;
}

const top: number[] = []; // slot indices, best first, at most 10
for (const s of slotList) {
  const c = cntA[s];
  if (top.length === 10) {
    const last = top[9];
    const lc = cntA[last];
    if (c < lc) continue;
    if (c === lc && !wordLess(s, last)) continue;
    top.pop();
  }
  // Insert s keeping (count desc, word asc) order.
  let p = top.length;
  while (p > 0) {
    const o = top[p - 1];
    const oc = cntA[o];
    if (c < oc) break;
    if (c === oc && !wordLess(s, o)) break;
    p--;
  }
  top.splice(p, 0, s);
}

// ---- output ---------------------------------------------------------------
let out = '';
for (const s of top) {
  out += buf.toString('latin1', startA[s], startA[s] + lenA[s]) + ' ' + cntA[s] + '\n';
}
writeFileSync(outPath, out);
