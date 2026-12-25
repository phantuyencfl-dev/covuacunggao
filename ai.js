/**
 * Chess AI Engine
 * Minimax with Alpha-Beta Pruning, Quiescence Search,
 * Iterative Deepening with time budget, Move Ordering (MVV-LVA),
 * and Middlegame/Endgame Piece-Square Tables.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChessAI = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PIECE_WEIGHT = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

  // Piece-Square Tables (from White's perspective, row 0 = rank 8, row 7 = rank 1)
  const PST = {
    p: [
      [ 0,  0,  0,  0,  0,  0,  0,  0],
      [50, 50, 50, 50, 50, 50, 50, 50],
      [10, 10, 20, 30, 30, 20, 10, 10],
      [ 5,  5, 10, 27, 27, 10,  5,  5],
      [ 0,  0,  0, 24, 24,  0,  0,  0],
      [ 5, -5,-10,  0,  0,-10, -5,  5],
      [ 5, 10, 10,-22,-22, 10, 10,  5],
      [ 0,  0,  0,  0,  0,  0,  0,  0]
    ],
    n: [
      [-50,-40,-30,-30,-30,-30,-40,-50],
      [-40,-20,  0,  0,  0,  0,-20,-40],
      [-30,  0, 10, 15, 15, 10,  0,-30],
      [-30,  5, 15, 20, 20, 15,  5,-30],
      [-30,  0, 15, 20, 20, 15,  0,-30],
      [-30,  5, 10, 15, 15, 10,  5,-30],
      [-40,-20,  0,  5,  5,  0,-20,-40],
      [-50,-40,-30,-30,-30,-30,-40,-50]
    ],
    b: [
      [-20,-10,-10,-10,-10,-10,-10,-20],
      [-10,  0,  0,  0,  0,  0,  0,-10],
      [-10,  0,  8, 10, 10,  8,  0,-10],
      [-10,  5,  5, 12, 12,  5,  5,-10],
      [-10,  0, 10, 12, 12, 10,  0,-10],
      [-10, 10, 10, 10, 10, 10, 10,-10],
      [-10,  5,  0,  0,  0,  0,  5,-10],
      [-20,-10,-10,-10,-10,-10,-10,-20]
    ],
    r: [
      [ 0,  0,  0,  0,  0,  0,  0,  0],
      [ 5, 10, 10, 10, 10, 10, 10,  5],
      [-5,  0,  0,  0,  0,  0,  0, -5],
      [-5,  0,  0,  0,  0,  0,  0, -5],
      [-5,  0,  0,  0,  0,  0,  0, -5],
      [-5,  0,  0,  0,  0,  0,  0, -5],
      [-5,  0,  0,  0,  0,  0,  0, -5],
      [ 0,  0,  0,  5,  5,  0,  0,  0]
    ],
    q: [
      [-20,-10,-10, -5, -5,-10,-10,-20],
      [-10,  0,  0,  0,  0,  0,  0,-10],
      [-10,  0,  5,  5,  5,  5,  0,-10],
      [ -5,  0,  5,  5,  5,  5,  0, -5],
      [  0,  0,  5,  5,  5,  5,  0, -5],
      [-10,  5,  5,  5,  5,  5,  0,-10],
      [-10,  0,  5,  0,  0,  0,  0,-10],
      [-20,-10,-10, -5, -5,-10,-10,-20]
    ],
    kMid: [
      [-30,-40,-40,-50,-50,-40,-40,-30],
      [-30,-40,-40,-50,-50,-40,-40,-30],
      [-30,-40,-40,-50,-50,-40,-40,-30],
      [-30,-40,-40,-50,-50,-40,-40,-30],
      [-20,-30,-30,-40,-40,-30,-30,-20],
      [-10,-20,-20,-20,-20,-20,-20,-10],
      [ 20, 20,  0,  0,  0,  0, 20, 20],
      [ 20, 30, 10,  0,  0, 10, 30, 20]
    ],
    kEnd: [
      [-50,-40,-30,-20,-20,-30,-40,-50],
      [-30,-20,-10,  0,  0,-10,-20,-30],
      [-30,-10, 20, 30, 30, 20,-10,-30],
      [-30,-10, 30, 40, 40, 30,-10,-30],
      [-30,-10, 30, 40, 40, 30,-10,-30],
      [-30,-10, 20, 30, 30, 20,-10,-30],
      [-30,-30,  0,  0,  0,  0,-30,-30],
      [-50,-30,-30,-30,-30,-30,-30,-50]
    ]
  };

  const DIFFICULTY_CONFIG = {
    easy:   { maxDepth: 1, timeBudgetMs: 250,  quiesce: false, randomness: 95 },
    medium: { maxDepth: 2, timeBudgetMs: 500,  quiesce: true,  randomness: 25 },
    hard:   { maxDepth: 3, timeBudgetMs: 900,  quiesce: true,  randomness: 5  },
    expert: { maxDepth: 4, timeBudgetMs: 1400, quiesce: true,  randomness: 0  }
  };

  function evaluateBoard(engine) {
    let score = 0;
    let nonPawnMaterial = 0;
    let wBishops = 0;
    let bBishops = 0;
    let wKing = null;
    let bKing = null;

    const board = engine.board;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) continue;
        const val = PIECE_WEIGHT[p.type];
        if (p.type === 'k') {
          if (p.color === 'w') wKing = { r, c };
          else bKing = { r, c };
          continue;
        }
        if (p.type !== 'p') nonPawnMaterial += val;
        if (p.type === 'b') {
          if (p.color === 'w') wBishops++;
          else bBishops++;
        }
        const table = PST[p.type];
        const pstRow = p.color === 'w' ? r : 7 - r;
        const total = val + table[pstRow][c];
        score += p.color === 'w' ? total : -total;
      }
    }

    // Endgame detection
    const isEndgame = nonPawnMaterial <= 2600;
    const kTable = isEndgame ? PST.kEnd : PST.kMid;
    if (wKing) score += kTable[wKing.r][wKing.c];
    if (bKing) score -= kTable[7 - bKing.r][bKing.c];

    // Bishop pair bonus
    if (wBishops >= 2) score += 30;
    if (bBishops >= 2) score -= 30;

    return engine.turn === 'w' ? score : -score;
  }

  function scoreMoveForOrdering(move) {
    let s = 0;
    if (move.captured) {
      s += 10 * PIECE_WEIGHT[move.captured.type] - PIECE_WEIGHT[move.piece.type];
    }
    if (move.promotion) {
      s += PIECE_WEIGHT[move.promotion] * 8;
    }
    if (move.castle) {
      s += 60;
    }
    // Slight preference for center squares
    if (move.to.r >= 2 && move.to.r <= 5 && move.to.c >= 2 && move.to.c <= 5) {
      s += 8;
    }
    return s;
  }

  function orderMoves(moves, pvMove) {
    moves.sort((a, b) => {
      if (pvMove) {
        const aIsPV = a.from.r === pvMove.from.r && a.from.c === pvMove.from.c && a.to.r === pvMove.to.r && a.to.c === pvMove.to.c;
        const bIsPV = b.from.r === pvMove.from.r && b.from.c === pvMove.from.c && b.to.r === pvMove.to.r && b.to.c === pvMove.to.c;
        if (aIsPV) return -1;
        if (bIsPV) return 1;
      }
      return scoreMoveForOrdering(b) - scoreMoveForOrdering(a);
    });
    return moves;
  }

  function getBestMove(sourceEngine, difficulty = 'medium') {
    const cfg = DIFFICULTY_CONFIG[difficulty] || DIFFICULTY_CONFIG.medium;
    const engine = sourceEngine.clone();
    const legalMoves = engine.getLegalMoves(engine.turn);
    if (legalMoves.length === 0) return null;
    if (legalMoves.length === 1) return legalMoves[0];

    const startTime = Date.now();
    const deadline = startTime + cfg.timeBudgetMs;
    let timedOut = false;
    let nodes = 0;

    function checkTime() {
      if ((nodes & 2047) === 0 && Date.now() >= deadline) {
        timedOut = true;
      }
      return timedOut;
    }

    function quiescence(alpha, beta, qDepth) {
      nodes++;
      if (checkTime()) return 0;

      const standPat = evaluateBoard(engine);
      if (qDepth <= 0) return standPat;
      if (standPat >= beta) return beta;
      if (alpha < standPat) alpha = standPat;

      const moves = engine.getLegalMoves(engine.turn).filter(m => m.captured || m.promotion);
      if (moves.length === 0) return standPat;
      orderMoves(moves, null);

      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const saved = engine.makeMoveFast(m);
        const score = -quiescence(-beta, -alpha, qDepth - 1);
        engine.undoFast(m, saved);
        if (timedOut) return 0;
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
      }
      return alpha;
    }

    function negamax(depth, alpha, beta, ply) {
      nodes++;
      if (checkTime()) return 0;

      const moves = engine.getLegalMoves(engine.turn);
      if (moves.length === 0) {
        if (engine.isInCheck(engine.turn)) {
          return -100000 + ply; // Prefer faster checkmate
        }
        return 0; // Stalemate
      }
      if (engine.halfMoveClock >= 100 || engine.isInsufficientMaterial()) {
        return 0;
      }

      if (depth <= 0) {
        return cfg.quiesce ? quiescence(alpha, beta, 3) : evaluateBoard(engine);
      }

      orderMoves(moves, null);
      let best = -Infinity;
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const saved = engine.makeMoveFast(m);
        const score = -negamax(depth - 1, -beta, -alpha, ply + 1);
        engine.undoFast(m, saved);
        if (timedOut) return 0;

        if (score > best) best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) break;
      }
      return best;
    }

    let bestMove = legalMoves[0];
    let bestScoredMoves = [];

    // Iterative deepening from depth 1 to cfg.maxDepth
    for (let depth = 1; depth <= cfg.maxDepth; depth++) {
      const ordered = orderMoves([...legalMoves], bestMove);
      let currentBestMove = ordered[0];
      let currentBestScore = -Infinity;
      let alpha = -Infinity;
      const beta = Infinity;
      const scored = [];

      for (let i = 0; i < ordered.length; i++) {
        const m = ordered[i];
        const saved = engine.makeMoveFast(m);

        // Avoid threefold repetition if we're ahead
        let score;
        const key = engine._positionKey();
        if ((sourceEngine.positionCounts.get(key) || 0) >= 2) {
          score = -15; // Mildly discourage repetition unless losing
        } else {
          score = -negamax(depth - 1, -beta, -alpha, 1);
        }

        engine.undoFast(m, saved);

        if (timedOut && depth > 1) {
          break;
        }

        scored.push({ move: m, score });
        if (score > currentBestScore) {
          currentBestScore = score;
          currentBestMove = m;
        }
        if (score > alpha) alpha = score;
      }

      if (!timedOut || depth === 1) {
        bestMove = currentBestMove;
        bestScoredMoves = scored;
      }
      if (timedOut) break;
      // If forced checkmate found, no need to search deeper
      if (currentBestScore > 90000) break;
    }

    // Apply controlled randomness for easier levels so play feels natural
    if (cfg.randomness > 0 && bestScoredMoves.length > 1) {
      bestScoredMoves.sort((a, b) => b.score - a.score);
      const topScore = bestScoredMoves[0].score;
      // Never throw away a forced mate in 1
      if (topScore < 90000) {
        const candidates = bestScoredMoves.filter(item => topScore - item.score <= cfg.randomness);
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        return pick.move;
      }
    }

    return bestMove;
  }

  return {
    getBestMove,
    evaluateBoard,
    DIFFICULTY_CONFIG
  };
});
