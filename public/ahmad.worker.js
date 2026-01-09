// public/ahmad.worker.js
// Stronger JS engine core (negamax, better TT, better move ordering, correct UCI position parsing)
// Note: With chess.js movegen, you will NOT reach true ~3000 Elo, but this is a big strength upgrade.

importScripts('https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js');

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

let game = new Chess(START_FEN);

const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

// -------------------- PSTs (yours, unchanged) --------------------
const PAWN_TABLE = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 25, 25, 10,  5,  5,
   0,  0,  0, 20, 20,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-20,-20, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0
];

const KNIGHT_TABLE = [
 -50,-40,-30,-30,-30,-30,-40,-50,
 -40,-20,  0,  0,  0,  0,-20,-40,
 -30,  0, 10, 15, 15, 10,  0,-30,
 -30,  5, 15, 20, 20, 15,  5,-30,
 -30,  0, 15, 20, 20, 15,  0,-30,
 -30,  5, 10, 15, 15, 10,  5,-30,
 -40,-20,  0,  5,  5,  0,-20,-40,
 -50,-40,-30,-30,-30,-30,-40,-50
];

const BISHOP_TABLE = [
 -20,-10,-10,-10,-10,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5, 10, 10,  5,  0,-10,
 -10,  5,  5, 10, 10,  5,  5,-10,
 -10,  0, 10, 10, 10, 10,  0,-10,
 -10, 10, 10, 10, 10, 10, 10,-10,
 -10,  5,  0,  0,  0,  0,  5,-10,
 -20,-10,-10,-10,-10,-10,-10,-20
];

const ROOK_TABLE = [
  0,  0,  0,  0,  0,  0,  0,  0,
  5, 10, 10, 10, 10, 10, 10,  5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
 -5,  0,  0,  0,  0,  0,  0, -5,
  0,  0,  0,  5,  5,  0,  0,  0
];

const QUEEN_TABLE = [
 -20,-10,-10, -5, -5,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5,  5,  5,  5,  0,-10,
  -5,  0,  5,  5,  5,  5,  0, -5,
   0,  0,  5,  5,  5,  5,  0, -5,
 -10,  5,  5,  5,  5,  5,  0,-10,
 -10,  0,  5,  0,  0,  0,  0,-10,
 -20,-10,-10, -5, -5,-10,-10,-20
];

const KING_MIDGAME = [
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -20,-30,-30,-40,-40,-30,-30,-20,
 -10,-20,-20,-20,-20,-20,-20,-10,
  20, 20,  0,  0,  0,  0, 20, 20,
  20, 30, 10,  0,  0, 10, 30, 20
];
// ---------------------------------------------------------------


const MATE_SCORE = 100000;
const TT_FLAG = { EXACT: 0, LOWER: 1, UPPER: 2 };

// TT: key -> { depth, flag, score, bestMoveUci }
const transpositionTable = new Map();

// Killer moves & history heuristic
const killerMoves = Array.from({ length: 128 }, () => [null, null]);
const historyHeuristic = new Int32Array(64 * 64);
// -------------------- Opening Book --------------------
let openingBook = new Map(); // key -> [{ uci, weight }]
let bookReady = false;

const BOOK_MAX_PLIES = 14;     // how deep to follow book
const BOOK_MIN_WEIGHT = 2;
const BOOK_USE_PROB = 0.9;
// ---------------- Personality ----------------
let personality = "ITALIAN"; // ITALIAN | CARO | SICILIAN | FRENCH | LONDON


function quickEval(depth = 3) {
  // returns score from WHITE perspective (centipawns-ish)
  nodes = 0;

  const savedStop = stopTime;
  stopTime = Date.now() + 80; // keep it fast

  // score for side-to-move (negamax convention)
  const scoreStm = negamax(game, depth, -Infinity, Infinity, 0);

  stopTime = savedStop;

  const whiteScore = (game.turn() === "w") ? scoreStm : -scoreStm;
  return Math.max(-50000, Math.min(50000, whiteScore));
}


function weightedPick(arr) {
  let total = 0;
  for (const a of arr) total += a.weight;
  let r = Math.random() * total;
  for (const a of arr) {
    r -= a.weight;
    if (r <= 0) return a.uci;
  }
  return arr[0]?.uci || null;
}

async function loadBookJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}`);
  return await res.json();
}

function resultScore(result, side) {
  if (result === "1/2-1/2") return 0.6;
  if (result === "*") return 0.5;
  const whiteWin = result === "1-0";
  return side === "w" ? (whiteWin ? 1 : 0) : (whiteWin ? 0 : 1);
}

function addBookMove(key, uci, weight) {
  const arr = openingBook.get(key) || [];
  const found = arr.find(x => x.uci === uci);
  if (found) found.weight += weight;
  else arr.push({ uci, weight });
  openingBook.set(key, arr);
}

function buildBookFromGames(games, baseWeight = 1.0) {
  for (const gObj of games) {
    const g = new Chess(START_FEN);
    for (let ply = 0; ply < Math.min(gObj.moves.length, BOOK_MAX_PLIES); ply++) {
      const key = ttKey(g);
      const side = g.turn();
      const move = g.move(gObj.moves[ply], { sloppy: true });
      if (!move) break;

      const score = resultScore(gObj.result, side);
      const uci = move.from + move.to + (move.promotion || "");
      addBookMove(key, uci, baseWeight * (0.3 + 0.7 * score));
    }
  }

  // prune noise
  for (const [k, v] of openingBook.entries()) {
    const f = v.filter(x => x.weight >= BOOK_MIN_WEIGHT);
    if (f.length) openingBook.set(k, f);
    else openingBook.delete(k);
  }
}

let stopTime = 0;
let nodes = 0;

function now() { return Date.now(); }
function timeUp() { return now() >= stopTime; }

function squareToIndex(sq) {
  const file = sq.charCodeAt(0) - 97;     // a..h => 0..7
  const rank = parseInt(sq[1], 10) - 1;   // 1..8 => 0..7
  return rank * 8 + file;
}

function moveToUci(m) {
  return m.from + m.to + (m.promotion || '');
}

function getPST(piece, row, col) {
  const idx = piece.color === 'w' ? row * 8 + col : (7 - row) * 8 + col;
  switch (piece.type) {
    case 'p': return PAWN_TABLE[idx];
    case 'n': return KNIGHT_TABLE[idx];
    case 'b': return BISHOP_TABLE[idx];
    case 'r': return ROOK_TABLE[idx];
    case 'q': return QUEEN_TABLE[idx];
    case 'k': return KING_MIDGAME[idx];
    default: return 0;
  }
}

// Eval from White perspective: positive = good for White
function evaluateWhite(g) {
  if (g.in_checkmate()) return g.turn() === 'w' ? -MATE_SCORE : MATE_SCORE;
  if (g.in_draw() || g.in_stalemate() || g.in_threefold_repetition()) return 0;

  let score = 0;
  const board = g.board();

  let whiteBishops = 0, blackBishops = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;

      const v = PIECE_VALUES[p.type] + getPST(p, r, c);

      if (p.type === 'b') {
        if (p.color === 'w') whiteBishops++;
        else blackBishops++;
      }

      score += (p.color === 'w') ? v : -v;
    }
  }

  // Bishop pair bonus
  if (whiteBishops >= 2) score += 35;
  if (blackBishops >= 2) score -= 35;

  // -------- King safety heuristic (midgame-ish) --------
  function kingFile(color) {
    const b = g.board();
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (p && p.type === "k" && p.color === color) return c; // 0..7
    }
    return 4;
  }

  function kingSafetyBonus(color) {
    const file = kingFile(color);
    if (file === 2 || file === 6) return 60; // castled-ish
    if (file === 4) return -35;              // king stuck on e-file
    return 0;
  }

  score += kingSafetyBonus("w");
  score -= kingSafetyBonus("b");

  // Mobility (cheap)
  const mobility = g.moves().length;
  score += (g.turn() === 'w') ? mobility * 4 : -mobility * 4;

  // If side to move is in check => bad for that side
  if (g.in_check()) score += (g.turn() === 'w') ? -50 : 50;

  // -------- Endgame scaling: king activity matters --------
  function endgamePhase(board) {
    let mat = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.type === "q") mat += 9;
      else if (p.type === "r") mat += 5;
      else if (p.type === "b" || p.type === "n") mat += 3;
    }
    return Math.max(0, Math.min(1, (32 - mat) / 32)); // 0..1
  }

  function kingCenterBonus(color) {
    const b = g.board();
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = b[r][c];
      if (p && p.type === "k" && p.color === color) {
        const dist = Math.abs(r - 3.5) + Math.abs(c - 3.5);
        return Math.round((6 - dist) * 12);
      }
    }
    return 0;
  }

  const phase = endgamePhase(board);
  score += Math.round(phase * kingCenterBonus("w"));
  score -= Math.round(phase * kingCenterBonus("b"));

  return score;
}


// Negamax eval: positive = good for side to move
function evaluate(g) {
  const w = evaluateWhite(g);
  return g.turn() === 'w' ? w : -w;
}

function quiescence(g, alpha, beta, ply) {
  nodes++;
  if (timeUp()) return 0;

  const standPat = evaluate(g);
  if (standPat >= beta) return beta;
  if (alpha < standPat) alpha = standPat;

  const moves = g.moves({ verbose: true }).filter(m => {
  if (m.captured) return true;
  g.move(m);
  const chk = g.in_check();
  g.undo();
  return chk;
  });


  // MVV-LVA
  moves.sort((a, b) => {
    const sa = 100 * PIECE_VALUES[a.captured] - PIECE_VALUES[a.piece];
    const sb = 100 * PIECE_VALUES[b.captured] - PIECE_VALUES[b.piece];
    return sb - sa;
  });

  for (const m of moves) {
    if (timeUp()) break;
    g.move(m);
    const givesCheck = g.in_check();

    const score = -quiescence(g, -beta, -alpha, ply + 1);
    g.undo();

    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

function ttKey(g) {
  // Smaller than full FEN; first 4 fields define position for search purposes
  return g.fen().split(' ').slice(0, 4).join(' ');
}

function storeKiller(ply, uci) {
  const k0 = killerMoves[ply][0];
  const k1 = killerMoves[ply][1];
  if (uci === k0) return;
  killerMoves[ply][1] = k0;
  killerMoves[ply][0] = uci;
}

function scoreMove(g, m, ply, ttBestUci) {
  const uci = moveToUci(m);

  // TT best first
  if (ttBestUci && uci === ttBestUci) return 10_000_000;
// Prefer castling (quiet king safety)
if (m.flags && (m.flags.includes("k") || m.flags.includes("q"))) {
  return 2_000_000; // below captures/killer, above normal quiets
}

  // Captures first
  if (m.captured) {
    return 5_000_000 + 100 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece];
  }

  // Killer moves
  if (uci === killerMoves[ply][0]) return 4_000_000;
  if (uci === killerMoves[ply][1]) return 3_900_000;

  // History heuristic for quiet moves
  const from = squareToIndex(m.from);
  const to = squareToIndex(m.to);
  return historyHeuristic[from * 64 + to];
}

function orderMoves(g, moves, ply, ttBestUci) {
  moves.sort((a, b) => scoreMove(g, b, ply, ttBestUci) - scoreMove(g, a, ply, ttBestUci));
  return moves;
}

function negamax(g, depth, alpha, beta, ply) {
  nodes++;
  if (timeUp()) return 0;

  const key = ttKey(g);
  const tt = transpositionTable.get(key);

  if (tt && tt.depth >= depth) {
    if (tt.flag === TT_FLAG.EXACT) return tt.score;
    if (tt.flag === TT_FLAG.LOWER) alpha = Math.max(alpha, tt.score);
    else if (tt.flag === TT_FLAG.UPPER) beta = Math.min(beta, tt.score);
    if (alpha >= beta) return tt.score;
  }

  if (depth === 0) return quiescence(g, alpha, beta, ply);

  const moves = g.moves({ verbose: true });
  if (moves.length === 0) return evaluate(g);

  const ttBestUci = tt?.bestMoveUci || null;
  orderMoves(g, moves, ply, ttBestUci);

  const alphaOrig = alpha;
  let bestScore = -Infinity;
  let bestMoveUci = null;

  let moveCount = 0;

  for (const m of moves) {
    if (timeUp()) break;

    moveCount++;
g.move(m);

const givesCheck = g.in_check();
const isQuiet = !m.captured && !m.promotion;

let childDepth = depth - 1;

// Check extension
if (givesCheck && depth >= 2) {
  childDepth = depth;
} else if (isQuiet && depth >= 3 && moveCount > 4) {
  childDepth = depth - 2;
}

const score = -negamax(g, childDepth, -beta, -alpha, ply + 1);
g.undo();



    if (score > bestScore) {
      bestScore = score;
      bestMoveUci = moveToUci(m);
    }

    if (score > alpha) {
      alpha = score;

      // History update when a quiet move improves alpha
      if (isQuiet) {
        const from = squareToIndex(m.from);
        const to = squareToIndex(m.to);
        historyHeuristic[from * 64 + to] += depth * depth;
      }
    }

    if (alpha >= beta) {
      // Beta cutoff: store killer if quiet
      if (isQuiet) storeKiller(ply, moveToUci(m));
      break;
    }
  }

  // Store TT with bounds
  let flag = TT_FLAG.EXACT;
  if (bestScore <= alphaOrig) flag = TT_FLAG.UPPER;
  else if (bestScore >= beta) flag = TT_FLAG.LOWER;

  transpositionTable.set(key, { depth, flag, score: bestScore, bestMoveUci });

  // Keep TT bounded
  if (transpositionTable.size > 200000) transpositionTable.clear();

  return bestScore;
}
function buildPV(maxPlies = 12) {
  // Follow TT best moves to produce a PV for "info pv ..."
  const pv = [];
  const seen = new Set();

  for (let i = 0; i < maxPlies; i++) {
    const key = ttKey(game);
    if (seen.has(key)) break; // repetition loop guard
    seen.add(key);

    const entry = transpositionTable.get(key);
    if (!entry || !entry.bestMoveUci) break;

    const uci = entry.bestMoveUci;
    const moveObj = uciToMoveObject(uci);
    if (!moveObj) break;

    const made = game.move(moveObj);
    if (!made) break;

    pv.push(uci);
  }

  // Undo PV moves
  for (let i = 0; i < pv.length; i++) game.undo();

  return pv;
}

function uciToMoveObject(uci) {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4] : undefined;
  return promotion ? { from, to, promotion } : { from, to };
}

function applyUciMoveString(uci) {
  const obj = uciToMoveObject(uci);
  if (!obj) return false;
  const made = game.move(obj);
  return !!made;
}

function resetHeuristics() {
  transpositionTable.clear();
  for (let i = 0; i < killerMoves.length; i++) {
    killerMoves[i][0] = null;
    killerMoves[i][1] = null;
  }
  historyHeuristic.fill(0);
}

function personalityBonus(uci) {
  if (personality === "CARO" && uci === "c7c6") return 60;
  if (personality === "SICILIAN" && uci === "c7c5") return 60;
  if (personality === "FRENCH" && uci === "e7e6") return 60;

  if (personality === "ITALIAN" && (uci === "f1c4" || uci === "f8c5")) return 25;

  if (personality === "LONDON" && (uci === "d2d4" || uci === "c1f4")) return 25;

  return 0;
}

function getBookMoveUci() {
  if (!bookReady) return null;
  const key = ttKey(game);
  const arr = openingBook.get(key);
  if (!arr || !arr.length) return null;
  if (Math.random() > BOOK_USE_PROB) return null;

  // Apply personality bias
  const boosted = arr.map(x => ({
    uci: x.uci,
    weight: x.weight + personalityBonus(x.uci),
  }));

  return weightedPick(boosted);
}

function onePlyPunishScore(g) {
  const moves = g.moves({ verbose: true });
  let best = -Infinity;

  for (const m of moves) {
    g.move(m);

    // Immediate mate is catastrophic
    if (g.in_checkmate()) {
      g.undo();
      return 999999;
    }

    let s = 0;

    // Captures are dangerous
    if (m.captured) {
      s += 100 * PIECE_VALUES[m.captured] - PIECE_VALUES[m.piece];
    }

    // Checks are dangerous
    if (g.in_check()) s += 80;

    best = Math.max(best, s);
    g.undo();
  }

  return best === -Infinity ? 0 : best;
}

function getBestMove(maxDepth, movetimeMs) {
  stopTime = now() + movetimeMs;
  nodes = 0;

  const rootMoves = game.moves({ verbose: true });
  if (rootMoves.length === 0) return null;

  // Fast mate-in-1 check
  for (const m of rootMoves) {
    game.move(m);
    const isMate = game.in_checkmate();
    game.undo();
    if (isMate) return m;
  }
  // -------- Opening Book move (fast & strong) --------
  const bookUci = getBookMoveUci();
  if (bookUci) {
    const obj = uciToMoveObject(bookUci);
    const m = obj ? game.move(obj) : null;
    if (m) {
      game.undo();
      return m;
    }
  }

  let bestMove = rootMoves[0];
  let bestScore = -Infinity;

  // Iterative deepening
  for (let depth = 1; depth <= maxDepth; depth++) {
    if (timeUp()) break;

    const startDepthTime = now();
    const key = ttKey(game);
    const tt = transpositionTable.get(key);
    const ttBestUci = tt?.bestMoveUci || null;

    // Order root moves (TT move, captures, killers, history)
    const ordered = orderMoves(game, rootMoves.slice(), 0, ttBestUci);

// -------- Root blunder shield (cheap but very strong) --------
const SAFE_TOP = Math.min(8, ordered.length);
const scoredRoot = [];

for (let i = 0; i < SAFE_TOP; i++) {
  const m = ordered[i];
  game.move(m);

  // opponent punishes us
  const punish = onePlyPunishScore(game);

  game.undo();

  scoredRoot.push({ m, punish });
}

// Prefer moves with LOWER punish score
scoredRoot.sort((a, b) => a.punish - b.punish);

// Use this safer ordering for the real search
const safeOrdered =
  scoredRoot.map(x => x.m).concat(ordered.slice(SAFE_TOP));



    let depthBestMove = null;
    let depthBestScore = -Infinity;

    // Aspiration window (small window speeds up search a bit)
    let alpha = -Infinity, beta = Infinity;
     if (Number.isFinite(bestScore)) {
     alpha = bestScore - 50;
      beta = bestScore + 50;
      }
     const windowAlpha = alpha, windowBeta = beta;


    for (let attempt = 0; attempt < 2; attempt++) {
      if (timeUp()) break;

      depthBestMove = null;
      depthBestScore = -Infinity;

      for (const m of safeOrdered) {
        if (timeUp()) break;

        game.move(m);
        const score = -negamax(game, depth - 1, -beta, -alpha, 1);
        game.undo();

        if (score > depthBestScore) {
          depthBestScore = score;
          depthBestMove = m;
        }

        if (score > alpha) alpha = score;
      }

      // If aspiration failed, widen and re-search once
      if (depthBestScore <= windowAlpha || depthBestScore >= windowBeta) {

        alpha = -Infinity;
        beta = Infinity;
        continue;
      }
      break;
    }

    if (depthBestMove) {
      bestMove = depthBestMove;
      bestScore = depthBestScore;

      const elapsed = Math.max(1, now() - startDepthTime);
      const nps = Math.floor((nodes * 1000) / Math.max(1, now() - (stopTime - movetimeMs)));
      const pv = buildPV(10).join(' ');

      // UCI info: score is in centipawns from side-to-move (negamax)
      self.postMessage(
        `info depth ${depth} score cp ${bestScore} nodes ${nodes} nps ${nps} time ${now() - (stopTime - movetimeMs)} pv ${pv}`
      );
    }
  }

  return bestMove;
}

// -------------------- UCI handling --------------------

self.postMessage('STOCKFISH_READY');
(async () => {
  try {
    const yourGames = await loadBookJson('/ahmad_user_games.json');
    buildBookFromGames(yourGames, 2.0);
    bookReady = true;
    self.postMessage(`info string opening book ready (${openingBook.size} positions)`);
  } catch (e) {
    self.postMessage(`info string opening book failed`);
  }
})();

self.onmessage = (e) => {
  const msg = String(e.data || '').trim();

  if (msg === 'uci') {
    self.postMessage('id name Ahmad Super Intelligent');
    self.postMessage('id author Ahmed');
    self.postMessage('uciok');
    return;
  }

  if (msg === 'isready') {
    self.postMessage('readyok');
    return;
  }

  if (msg === 'ucinewgame') {
    game = new Chess(START_FEN);
    resetHeuristics();
    self.postMessage('readyok');
    return;
  }

  if (msg.startsWith('position')) {
    // Supports:
    // position startpos
    // position startpos moves e2e4 e7e5 ...
    // position fen <fen> moves ...
    const tokens = msg.split(/\s+/);

    const fenIndex = tokens.indexOf('fen');
    const movesIndex = tokens.indexOf('moves');

    if (tokens[1] === 'startpos') {
      game = new Chess(START_FEN);
    } else if (fenIndex !== -1) {
      // fen is 6 fields (piece/turn/castling/ep/halfmove/fullmove)
      const fenTokens = [];
      for (let i = fenIndex + 1; i < tokens.length; i++) {
        if (tokens[i] === 'moves') break;
        fenTokens.push(tokens[i]);
      }
      const fen = fenTokens.join(' ');
      game = new Chess(fen);
    } else {
      // Fallback
      game = new Chess(START_FEN);
    }

    if (movesIndex !== -1) {
      for (let i = movesIndex + 1; i < tokens.length; i++) {
        const uci = tokens[i];
        if (!applyUciMoveString(uci)) break; // stop if illegal
      }
    }
    return;
  }
  if (msg.startsWith("eval")) {
    // expects: eval depth 4
    const tokens = msg.split(/\s+/);
    const depthIdx = tokens.indexOf("depth");
    let d = 3;
    if (depthIdx !== -1 && tokens[depthIdx + 1]) {
      d = Math.max(1, parseInt(tokens[depthIdx + 1], 10) || 3);
    }

    const cp = quickEval(d);
    self.postMessage(`evalscore ${cp}`);
    return;
  }

  if (msg.startsWith('go')) {
    // Typical forms:
    // go movetime 1000
    // go depth 6
    // go wtime 60000 btime 60000 winc 0 binc 0  (we'll simplify)
    const tokens = msg.split(/\s+/);

    let movetime = 4000;
    let depth = 7;

    const movetimeIdx = tokens.indexOf('movetime');
    if (movetimeIdx !== -1 && tokens[movetimeIdx + 1]) {
      movetime = Math.max(50, parseInt(tokens[movetimeIdx + 1], 10) || movetime);
    }

    const depthIdx = tokens.indexOf('depth');
    if (depthIdx !== -1 && tokens[depthIdx + 1]) {
      depth = Math.max(1, parseInt(tokens[depthIdx + 1], 10) || depth);
    }

    // Simple time management from wtime/btime if provided (very basic)
    const wtimeIdx = tokens.indexOf('wtime');
    const btimeIdx = tokens.indexOf('btime');
    if (wtimeIdx !== -1 && btimeIdx !== -1) {
      const wtime = parseInt(tokens[wtimeIdx + 1], 10);
      const btime = parseInt(tokens[btimeIdx + 1], 10);
      const sideTime = game.turn() === 'w' ? wtime : btime;

      if (Number.isFinite(sideTime) && sideTime > 0) {
        // Use ~1/30 of remaining time, min 50ms, cap 4000ms
        movetime = Math.max(50, Math.min(4000, Math.floor(sideTime / 30)));
      }
    }

    setTimeout(() => {
      const start = now();
      const best = getBestMove(depth, movetime);
      const elapsed = now() - start;

      if (!best) {
        self.postMessage('bestmove (none)');
        return;
      }

      const bestUci = moveToUci(best);
      self.postMessage(`info time ${elapsed}`);
      self.postMessage(`bestmove ${bestUci}`);
    }, 0);

    return;
  }

      if (msg.startsWith("setoption")) {
    const lower = msg.toLowerCase();

    if (lower.includes("name personality")) {
      const v = msg.split("value")[1]?.trim() || "ITALIAN";
      personality = v.toUpperCase();
      self.postMessage(`info string personality ${personality}`);
    }

    self.postMessage("readyok");
    return;
  }


};