// Rubik's Cube solver for make.fun bounty rubiks-cube-solver-01-run-20261129.
// Kociemba two-phase, implemented from scratch in this session (no copied
// solver code): cubie model, Kociemba coordinates, BFS pruning tables, and a
// two-phase search run over 6 frames (3 axes x original/inverse), best wins.
// Deterministic: every search is capped by a node budget, never the clock.
// Node 22 runs this file as-is (plain JavaScript in a .ts file).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cube model (cubie representation). Faces U R F D L B; moves are 18
// (6 faces x quarter/half/counter), half-turn metric.
// ---------------------------------------------------------------------------
const FACES = 'URFDLB';

// Basic quarter turns, face order U R F D L B.
// new[position] = old[source], plus the orientation delta at the target.
const BASIC = [
  // U: corners URF->UFL->ULB->UBR->URF ; edges UR->UF->UL->UB->UR
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R: corners URF->UBR->DRB->DFR->URF ; edges UR->BR->DR->FR->UR
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F: corners URF->DFR->DLF->UFL->URF ; edges UF->FR->DF->FL->UF
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D: corners DLF->DFR->DRB->DBL->DLF ; edges DF->DR->DB->DL->DF
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L: corners UFL->DLF->DBL->ULB->UFL ; edges UL->FL->DL->BL->UL
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B: corners UBR->ULB->DBL->DRB->UBR ; edges UB->BL->DB->BR->UB
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function composeMove(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = a.cp[b.cp[i]]; co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = a.ep[b.ep[i]]; eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
const IDENTITY = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };

const MOVES18 = [];
for (let f = 0; f < 6; f++) {
  let cur = IDENTITY;
  for (let p = 0; p < 3; p++) { cur = composeMove(cur, BASIC[f]); MOVES18.push(cur); }
}
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + s);
const MOVE_INV = new Int8Array(18);
for (let f = 0; f < 6; f++) { MOVE_INV[f * 3 + 0] = f * 3 + 2; MOVE_INV[f * 3 + 1] = f * 3 + 1; MOVE_INV[f * 3 + 2] = f * 3 + 0; }

// Facelet tables (Kociemba order, faces U R F D L B, 9 facelets each).
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function parseFacelets(s) {
  s = s.trim();
  if (s.length !== 54) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i].map((x) => s[x]);
    const key = fl.slice().sort().join('');
    let cubie = -1, ori = -1;
    for (let c = 0; c < 8; c++) {
      if (CORNER_COLOR[c].split('').sort().join('') === key) { cubie = c; break; }
    }
    if (cubie < 0) return null;
    const ud = CORNER_COLOR[cubie][0];
    for (let n = 0; n < 3; n++) if (fl[n] === ud) { ori = n; break; }
    if (ori < 0) return null;
    cp[i] = cubie; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i].map((x) => s[x]);
    const key = fl.slice().sort().join('');
    let cubie = -1;
    for (let c = 0; c < 12; c++) {
      if (EDGE_COLOR[c].split('').sort().join('') === key) { cubie = c; break; }
    }
    if (cubie < 0) return null;
    const primary = EDGE_COLOR[cubie][0];
    eo[i] = fl[0] === primary ? 0 : 1;
    ep[i] = cubie;
  }
  return { cp, co, ep, eo };
}

function applyMoveCubie(st, m) {
  const mv = MOVES18[m];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = st.cp[mv.cp[i]]; co[i] = (st.co[mv.cp[i]] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = st.ep[mv.ep[i]]; eo[i] = (st.eo[mv.ep[i]] + mv.eo[i]) % 2; }
  st.cp = cp; st.co = co; st.ep = ep; st.eo = eo;
  return st;
}

function invertCubie(st) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[st.cp[i]] = i; co[st.cp[i]] = (3 - st.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[st.ep[i]] = i; eo[st.ep[i]] = st.eo[i]; }
  return { cp, co, ep, eo };
}

// Whole-cube rotations (for the 3-axis variants). A rotation is a face map:
// faceMap[oldFace] = the face that face goes to.
// axis 0: identity. axis 1: R becomes U. axis 2: F becomes U.
const AXIS_FACE_MAP = [
  [0, 1, 2, 3, 4, 5],
  [4, 0, 2, 1, 3, 5],
  [5, 1, 0, 2, 4, 3],
];
const faceOf = (x) => (x / 9) | 0;
function rotationTuple(faceMap) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const cornerPosByFaces = new Map();
  for (let q = 0; q < 8; q++) {
    const key = CORNER_FACELET[q].map(faceOf).sort().join(',');
    cornerPosByFaces.set(key, q);
  }
  for (let p = 0; p < 8; p++) {
    const newFaces = CORNER_FACELET[p].map((x) => faceMap[faceOf(x)]).sort();
    const q = cornerPosByFaces.get(newFaces.join(','));
    const targetFace = faceMap[faceOf(CORNER_FACELET[p][0])];
    let n = -1;
    for (let j = 0; j < 3; j++) if (faceOf(CORNER_FACELET[q][j]) === targetFace) { n = j; break; }
    cp[q] = p; co[q] = n;
  }
  const edgePosByFaces = new Map();
  for (let q = 0; q < 12; q++) {
    const key = EDGE_FACELET[q].map(faceOf).sort().join(',');
    edgePosByFaces.set(key, q);
  }
  for (let p = 0; p < 12; p++) {
    const newFaces = EDGE_FACELET[p].map((x) => faceMap[faceOf(x)]).sort();
    const q = edgePosByFaces.get(newFaces.join(','));
    const targetFace = faceMap[faceOf(EDGE_FACELET[p][0])];
    const n = faceOf(EDGE_FACELET[q][0]) === targetFace ? 0 : 1;
    ep[q] = p; eo[q] = n;
  }
  return { cp, co, ep, eo };
}
function conjugateCubie(S, T) {
  return composeMove(composeMove(T, S), invertCubie(T));
}
function mapMoveFace(m, faceMap) {
  return faceMap[(m / 3) | 0] * 3 + (m % 3);
}

// ---------------------------------------------------------------------------
// Kociemba coordinates, move tables, pruning tables, two-phase search.
// Coordinates: twist (2187), flip (2048), slice (495, solved 494),
// cperm (40320), eperm (40320), sperm (24).
// Phase 1 (reach G1): twist=0, flip=0, slice=494. Phase 2 (inside G1, moves
// U,U2,U',D,D2,D',R2,L2,F2,B2): cperm=0, eperm=0, sperm=0.
// ---------------------------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = (() => {
  const t = [];
  for (let n = 0; n <= 12; n++) { t[n] = []; for (let k = 0; k <= 12; k++) t[n][k] = 0; }
  for (let n = 0; n <= 12; n++) { t[n][0] = 1; t[n][n] = 1; for (let k = 1; k < n; k++) t[n][k] = t[n - 1][k - 1] + t[n - 1][k]; }
  return t;
})();

function twistOf(st) { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + st.co[i]; return v; }
function flipOf(st) { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + st.eo[i]; return v; }
function sliceOf(st) {
  let v = 0, k = 0;
  for (let pos = 0; pos < 12; pos++) if (st.ep[pos] >= 8) { v += CNK[pos][k + 1]; k++; }
  return v;
}
const SLICE_SOLVED = 494;
function cpermOf(st) {
  let v = 0;
  for (let i = 0; i < 8; i++) { let c = 0; for (let j = i + 1; j < 8; j++) if (st.cp[j] < st.cp[i]) c++; v += c * FACT[7 - i]; }
  return v;
}
function epermOf(st) {
  let v = 0;
  for (let i = 0; i < 8; i++) { let c = 0; for (let j = i + 1; j < 8; j++) if (st.ep[j] < st.ep[i]) c++; v += c * FACT[7 - i]; }
  return v;
}
function spermOf(st) {
  let v = 0;
  for (let i = 0; i < 4; i++) { let c = 0; for (let j = i + 1; j < 4; j++) if (st.ep[8 + j] < st.ep[8 + i]) c++; v += c * FACT[3 - i]; }
  return v;
}

function decodeTwist(v) {
  const co = new Array(8).fill(0); let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = v % 3; v = (v / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
function decodeFlip(v) {
  const eo = new Array(12).fill(0); let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; v = (v / 2) | 0; s += eo[i]; }
  eo[11] = s % 2;
  return eo;
}
function decodeSlice(v) {
  const pos = [];
  let k = 4;
  for (let p = 11; p >= 0 && k > 0; p--) {
    if (CNK[p][k] <= v) { pos.push(p); v -= CNK[p][k]; k--; }
  }
  return pos.reverse();
}
function decodePerm(v, n) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const k = (v / f) | 0; v %= f; out[i] = avail.splice(k, 1)[0]; }
  return out;
}

function buildCoordMoveTable(size, decode, applyFn, encode) {
  const tab = new Int32Array(size * 18);
  for (let v = 0; v < size; v++) {
    const st = decode(v);
    for (let m = 0; m < 18; m++) {
      const s2 = { cp: st.cp.slice(), co: st.co.slice(), ep: st.ep.slice(), eo: st.eo.slice() };
      applyFn(s2, m);
      tab[v * 18 + m] = encode(s2);
    }
  }
  return tab;
}
const ID_ST = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });

const MOVES2 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U,U2,U',D,D2,D',R2,F2,L2,B2
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
function buildCoordMoveTableMoves(size, moveList, decode, applyFn, encode) {
  const tab = new Int32Array(size * moveList.length);
  for (let v = 0; v < size; v++) {
    const st = decode(v);
    for (let j = 0; j < moveList.length; j++) {
      const s2 = { cp: st.cp.slice(), co: st.co.slice(), ep: st.ep.slice(), eo: st.eo.slice() };
      applyFn(s2, moveList[j]);
      tab[v * moveList.length + j] = encode(s2);
    }
  }
  return tab;
}

function buildTables() {
  const T = {};
  T.twistMove = buildCoordMoveTable(2187, (v) => { const s = ID_ST(); s.co = decodeTwist(v); return s; }, applyMoveCubie, twistOf);
  T.flipMove = buildCoordMoveTable(2048, (v) => { const s = ID_ST(); s.eo = decodeFlip(v); return s; }, applyMoveCubie, flipOf);
  T.sliceMove = buildCoordMoveTable(495, (v) => {
    const s = ID_ST(); const pos = decodeSlice(v);
    const ep = new Array(12);
    let si = 0, ui = 0;
    for (let p = 0; p < 12; p++) ep[p] = pos.includes(p) ? 8 + si++ : ui++;
    s.ep = ep; return s;
  }, applyMoveCubie, sliceOf);
  T.cpermMove = buildCoordMoveTableMoves(40320, MOVES2, (v) => { const s = ID_ST(); s.cp = decodePerm(v, 8); return s; }, applyMoveCubie, cpermOf);
  T.epermMove = buildCoordMoveTableMoves(40320, MOVES2, (v) => {
    const s = ID_ST(); const p = decodePerm(v, 8);
    for (let i = 0; i < 8; i++) s.ep[i] = p[i];
    return s;
  }, applyMoveCubie, epermOf);
  T.spermMove = buildCoordMoveTableMoves(24, MOVES2, (v) => {
    const s = ID_ST(); const p = decodePerm(v, 4);
    for (let i = 0; i < 4; i++) s.ep[8 + i] = 8 + p[i];
    return s;
  }, applyMoveCubie, spermOf);
  const bfs = (size, nMoves, start, nextFn) => {
    const tab = new Uint8Array(size).fill(255);
    const q = new Int32Array(size);
    let qh = 0, qt = 0;
    tab[start] = 0; q[qt++] = start;
    while (qh < qt) {
      const cur = q[qh++];
      const d = tab[cur];
      for (let m = 0; m < nMoves; m++) {
        const nx = nextFn(cur, m);
        if (tab[nx] === 255) { tab[nx] = d + 1; q[qt++] = nx; }
      }
    }
    return tab;
  };
  T.sliceTwist = bfs(2187 * 495, 18, 0 * 495 + SLICE_SOLVED, (cur, m) => {
    const tw = (cur / 495) | 0, sl = cur % 495;
    return T.twistMove[tw * 18 + m] * 495 + T.sliceMove[sl * 18 + m];
  });
  T.sliceFlip = bfs(2048 * 495, 18, 0 * 495 + SLICE_SOLVED, (cur, m) => {
    const fl = (cur / 495) | 0, sl = cur % 495;
    return T.flipMove[fl * 18 + m] * 495 + T.sliceMove[sl * 18 + m];
  });
  T.sliceCorner = bfs(40320 * 24, 10, 0, (cur, j) => {
    const cp = (cur / 24) | 0, sp = cur % 24;
    return T.cpermMove[cp * 10 + j] * 24 + T.spermMove[sp * 10 + j];
  });
  T.sliceEdge = bfs(40320 * 24, 10, 0, (cur, j) => {
    const ep = (cur / 24) | 0, sp = cur % 24;
    return T.epermMove[ep * 10 + j] * 24 + T.spermMove[sp * 10 + j];
  });
  return T;
}

function nextFaces1(lastFace) {
  const out = [];
  for (let f = 0; f < 6; f++) if (lastFace === 6 || (f !== lastFace && f !== lastFace - 3)) for (let p = 0; p < 3; p++) out.push(f * 3 + p);
  return out;
}
const NEXT1 = []; for (let l = 0; l < 7; l++) NEXT1.push(nextFaces1(l));
const NEXT2 = [];
for (let l = 0; l < 7; l++) {
  const out = [];
  for (let j = 0; j < MOVES2.length; j++) {
    const f = (MOVES2[j] / 3) | 0;
    if (l === 6 || (f !== l && f !== l - 3)) out.push(j);
  }
  NEXT2.push(out);
}
const FACE_OF = (m) => (m / 3) | 0;

function makeSearcher(T) {
  const ctx = { T, nodes: 0, nodeLimit: Infinity, best: null, bestLen: Infinity, stop: false };
  const { sliceTwist, sliceFlip, sliceCorner, sliceEdge, twistMove, flipMove, sliceMove, cpermMove, epermMove, spermMove } = T;
  const path = new Int8Array(64);
  const dist1 = (tw, fl, sl) => {
    const a = sliceTwist[tw * 495 + sl], b = sliceFlip[fl * 495 + sl];
    return a > b ? a : b;
  };
  const dist2 = (cp, ep, sp) => {
    const a = sliceCorner[cp * 24 + sp], b = sliceEdge[ep * 24 + sp];
    return a > b ? a : b;
  };

  function phase2(d1, maxD, cp, ep, sp, lastFace) {
    const dmin = dist2(cp, ep, sp);
    for (let d2 = dmin; d2 <= maxD; d2++) {
      if (dfs2(d1, d2, cp, ep, sp, lastFace)) return d2;
      if (ctx.stop) return -1;
    }
    return -1;
  }
  function dfs2(depth, togo, cp, ep, sp, lastFace) {
    if (++ctx.nodes > ctx.nodeLimit) { ctx.stop = true; return false; }
    if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
    if (dist2(cp, ep, sp) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const j = next[k];
      path[depth] = MOVES2[j];
      if (dfs2(depth + 1, togo - 1, cpermMove[cp * 10 + j], epermMove[ep * 10 + j], spermMove[sp * 10 + j], FACE_OF(MOVES2[j]))) return true;
      if (ctx.stop) return false;
    }
    return false;
  }

  let rootState = null;
  function phase2CoordsFromPath(d1) {
    const st = { cp: rootState.cp.slice(), co: rootState.co.slice(), ep: rootState.ep.slice(), eo: rootState.eo.slice() };
    for (let i = 0; i < d1; i++) applyMoveCubie(st, path[i]);
    return { cp: cpermOf(st), ep: epermOf(st), sp: spermOf(st) };
  }
  function tryPhase2(d1, cp, ep, sp, lastFace) {
    const maxD = ctx.bestLen - 1 - d1;
    if (maxD < 0) return;
    const dmin = dist2(cp, ep, sp);
    if (dmin > maxD) return;
    const got = phase2(d1, maxD, cp, ep, sp, lastFace);
    if (got >= 0) {
      ctx.best = Array.from(path.slice(0, d1 + got));
      ctx.bestLen = d1 + got;
    }
  }

  // Phase 1: DFS to depth exactly d1 (pruned by dist1); at each G1 state, run
  // phase 2. Paths ending in a U/D move are skipped: U/D preserve the phase-1
  // coordinates, so the state before was already in G1 and the shorter prefix
  // covers it. (R2/L2/F2/B2 can bring a non-G1 state into G1, so those paths
  // are NOT skipped.) From a G1 state we never extend by a G1 move.
  function phase1(depth, togo, tw, fl, sl, lastFace) {
    if (ctx.stop) return;
    if (++ctx.nodes > ctx.nodeLimit) { ctx.stop = true; return; }
    if (togo === 0) {
      if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) {
        const last = depth === 0 ? 6 : FACE_OF(path[depth - 1]);
        if (last !== 0 && last !== 3) {
          const coords = phase2CoordsFromPath(depth);
          if (coords) tryPhase2(depth, coords.cp, coords.ep, coords.sp, depth === 0 ? 6 : FACE_OF(path[depth - 1]));
        }
      }
      return;
    }
    if (dist1(tw, fl, sl) > togo) return;
    const inG1 = tw === 0 && fl === 0 && sl === SLICE_SOLVED;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      if (inG1 && IN_MOVES2[m]) continue;
      path[depth] = m;
      phase1(depth + 1, togo - 1, twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], FACE_OF(m));
      if (ctx.stop) return;
    }
  }

  function solveCube(st, nodeLimit, maxD1 = 12) {
    rootState = st;
    ctx.nodes = 0; ctx.nodeLimit = nodeLimit; ctx.stop = false;
    ctx.best = null; ctx.bestLen = 23;
    const tw0 = twistOf(st), fl0 = flipOf(st), sl0 = sliceOf(st);
    for (let d1 = 0; d1 <= maxD1 && !ctx.stop; d1++) {
      phase1(0, d1, tw0, fl0, sl0, 6);
    }
    return ctx.best;
  }
  return { solveCube };
}

// ---------------------------------------------------------------------------
// Driver: solve every instance in the input dir, best of 6 frames.
// Node budget per frame is fixed (deterministic, no wall clock).
// ---------------------------------------------------------------------------
const NODE_BUDGET = 10000000;
const ROT = AXIS_FACE_MAP.map((fm) => rotationTuple(fm));
const T = buildTables();
const searcher = makeSearcher(T);

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const st = parseFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8'));
  if (st === null) throw new Error(`${id}/cube.txt names no cube`);
  let best = null;
  for (let axis = 0; axis < 3; axis++) {
    for (const inv of [false, true]) {
      let vs = st;
      if (axis !== 0) vs = conjugateCubie(vs, ROT[axis]);
      if (inv) vs = invertCubie(vs);
      const raw = searcher.solveCube(vs, NODE_BUDGET);
      if (!raw) continue;
      let out = raw;
      if (inv) out = out.slice().reverse().map((m) => MOVE_INV[m]);
      if (axis !== 0) out = out.map((m) => mapMoveFace(m, AXIS_FACE_MAP[axis]));
      if (!best || out.length < best.length) best = out;
    }
  }
  if (!best) throw new Error(`no solution found for ${id}`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), best.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
}
