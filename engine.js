/**
 * Full FIDE Chess Engine
 * Supports all legal moves, castling, en passant, promotion,
 * check/checkmate/stalemate, threefold repetition, 50-move rule,
 * insufficient material, SAN notation, undo, and fast AI search moves.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChessEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

  const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  const KNIGHT_OFFSETS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1]
  ];
  const KING_OFFSETS = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1],           [0, 1],
    [1, -1],  [1, 0],  [1, 1]
  ];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

  function inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  function opp(color) {
    return color === 'w' ? 'b' : 'w';
  }

  function sqToAlgebraic(r, c) {
    return FILES[c] + RANKS[r];
  }

  function algebraicToSq(sq) {
    if (!sq || sq.length !== 2) return null;
    const c = FILES.indexOf(sq[0]);
    const r = RANKS.indexOf(sq[1]);
    if (c === -1 || r === -1) return null;
    return { r, c };
  }

  class ChessEngine {
    constructor() {
      this.reset();
    }

    reset() {
      this.board = Array.from({ length: 8 }, () => Array(8).fill(null));
      const backRank = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
      for (let c = 0; c < 8; c++) {
        this.board[0][c] = { type: backRank[c], color: 'b' };
        this.board[1][c] = { type: 'p', color: 'b' };
        this.board[6][c] = { type: 'p', color: 'w' };
        this.board[7][c] = { type: backRank[c], color: 'w' };
      }
      this.turn = 'w';
      this.castling = { wK: true, wQ: true, bK: true, bQ: true };
      this.enPassant = null; // { r, c } or null
      this.halfMoveClock = 0;
      this.fullMoveNumber = 1;
      this.history = [];
      this.positionCounts = new Map();
      this._recordPosition();
    }

    clone() {
      const copy = new ChessEngine();
      copy.board = this.board.map(row => row.map(p => (p ? { type: p.type, color: p.color } : null)));
      copy.turn = this.turn;
      copy.castling = { ...this.castling };
      copy.enPassant = this.enPassant ? { ...this.enPassant } : null;
      copy.halfMoveClock = this.halfMoveClock;
      copy.fullMoveNumber = this.fullMoveNumber;
      copy.history = [];
      copy.positionCounts = new Map(this.positionCounts);
      return copy;
    }

    loadFEN(fen) {
      const parts = fen.trim().split(/\s+/);
      if (parts.length < 4) throw new Error('Invalid FEN');
      const [placement, activeColor, castlingStr, epStr, halfStr, fullStr] = parts;
      const rows = placement.split('/');
      if (rows.length !== 8) throw new Error('Invalid FEN placement');

      this.board = Array.from({ length: 8 }, () => Array(8).fill(null));
      for (let r = 0; r < 8; r++) {
        let c = 0;
        for (const ch of rows[r]) {
          if (ch >= '1' && ch <= '8') {
            c += parseInt(ch, 10);
          } else {
            const color = ch === ch.toUpperCase() ? 'w' : 'b';
            const type = ch.toLowerCase();
            this.board[r][c] = { type, color };
            c++;
          }
        }
      }
      this.turn = activeColor === 'b' ? 'b' : 'w';
      this.castling = {
        wK: castlingStr.includes('K'),
        wQ: castlingStr.includes('Q'),
        bK: castlingStr.includes('k'),
        bQ: castlingStr.includes('q')
      };
      this.enPassant = epStr && epStr !== '-' ? algebraicToSq(epStr) : null;
      this.halfMoveClock = halfStr ? parseInt(halfStr, 10) || 0 : 0;
      this.fullMoveNumber = fullStr ? parseInt(fullStr, 10) || 1 : 1;
      this.history = [];
      this.positionCounts = new Map();
      this._recordPosition();
    }

    toFEN() {
      let rows = [];
      for (let r = 0; r < 8; r++) {
        let empty = 0;
        let rowStr = '';
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (!p) {
            empty++;
          } else {
            if (empty > 0) {
              rowStr += empty;
              empty = 0;
            }
            rowStr += p.color === 'w' ? p.type.toUpperCase() : p.type;
          }
        }
        if (empty > 0) rowStr += empty;
        rows.push(rowStr);
      }
      let castle = '';
      if (this.castling.wK) castle += 'K';
      if (this.castling.wQ) castle += 'Q';
      if (this.castling.bK) castle += 'k';
      if (this.castling.bQ) castle += 'q';
      if (!castle) castle = '-';
      const ep = this.enPassant ? sqToAlgebraic(this.enPassant.r, this.enPassant.c) : '-';
      return `${rows.join('/')} ${this.turn} ${castle} ${ep} ${this.halfMoveClock} ${this.fullMoveNumber}`;
    }

    _positionKey() {
      let str = '';
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          str += p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '.';
        }
      }
      const c = `${this.castling.wK ? 'K' : ''}${this.castling.wQ ? 'Q' : ''}${this.castling.bK ? 'k' : ''}${this.castling.bQ ? 'q' : ''}`;
      const ep = this.enPassant ? `${this.enPassant.r},${this.enPassant.c}` : '-';
      return `${str}|${this.turn}|${c}|${ep}`;
    }

    _recordPosition() {
      const key = this._positionKey();
      this.positionCounts.set(key, (this.positionCounts.get(key) || 0) + 1);
      return key;
    }

    findKing(color) {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (p && p.color === color && p.type === 'k') {
            return { r, c };
          }
        }
      }
      return null;
    }

    /**
     * Checks if square (r, c) is attacked by any piece of `byColor`.
     */
    isSquareAttacked(r, c, byColor) {
      // Pawn attacks
      const pawnRow = byColor === 'w' ? r + 1 : r - 1;
      if (pawnRow >= 0 && pawnRow < 8) {
        if (c > 0) {
          const p = this.board[pawnRow][c - 1];
          if (p && p.color === byColor && p.type === 'p') return true;
        }
        if (c < 7) {
          const p = this.board[pawnRow][c + 1];
          if (p && p.color === byColor && p.type === 'p') return true;
        }
      }

      // Knight attacks
      for (let i = 0; i < 8; i++) {
        const nr = r + KNIGHT_OFFSETS[i][0];
        const nc = c + KNIGHT_OFFSETS[i][1];
        if (inBounds(nr, nc)) {
          const p = this.board[nr][nc];
          if (p && p.color === byColor && p.type === 'n') return true;
        }
      }

      // King attacks
      for (let i = 0; i < 8; i++) {
        const kr = r + KING_OFFSETS[i][0];
        const kc = c + KING_OFFSETS[i][1];
        if (inBounds(kr, kc)) {
          const p = this.board[kr][kc];
          if (p && p.color === byColor && p.type === 'k') return true;
        }
      }

      // Bishop / Queen diagonal attacks
      for (let i = 0; i < 4; i++) {
        const dr = BISHOP_DIRS[i][0];
        const dc = BISHOP_DIRS[i][1];
        let nr = r + dr;
        let nc = c + dc;
        while (inBounds(nr, nc)) {
          const p = this.board[nr][nc];
          if (p) {
            if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
            break;
          }
          nr += dr;
          nc += dc;
        }
      }

      // Rook / Queen straight attacks
      for (let i = 0; i < 4; i++) {
        const dr = ROOK_DIRS[i][0];
        const dc = ROOK_DIRS[i][1];
        let nr = r + dr;
        let nc = c + dc;
        while (inBounds(nr, nc)) {
          const p = this.board[nr][nc];
          if (p) {
            if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
            break;
          }
          nr += dr;
          nc += dc;
        }
      }

      return false;
    }

    isInCheck(color = this.turn) {
      const king = this.findKing(color);
      if (!king) return false;
      return this.isSquareAttacked(king.r, king.c, opp(color));
    }

    /**
     * Generates all pseudo-legal moves for the piece at (r, c).
     */
    _generatePseudoMovesForSquare(r, c) {
      const piece = this.board[r][c];
      if (!piece) return [];
      const moves = [];
      const color = piece.color;
      const enemy = opp(color);

      if (piece.type === 'p') {
        const dir = color === 'w' ? -1 : 1;
        const startRow = color === 'w' ? 6 : 1;
        const promoRow = color === 'w' ? 0 : 7;

        const addPawnMove = (toR, toC, opts = {}) => {
          if (toR === promoRow) {
            for (const promo of ['q', 'r', 'b', 'n']) {
              moves.push({
                from: { r, c },
                to: { r: toR, c: toC },
                piece,
                promotion: promo,
                captured: opts.captured || null,
                isEnPassant: false
              });
            }
          } else {
            moves.push({
              from: { r, c },
              to: { r: toR, c: toC },
              piece,
              captured: opts.captured || null,
              isDoublePawn: !!opts.isDoublePawn,
              isEnPassant: !!opts.isEnPassant
            });
          }
        };

        // Forward 1
        const f1 = r + dir;
        if (inBounds(f1, c) && !this.board[f1][c]) {
          addPawnMove(f1, c);
          // Forward 2 from starting rank
          const f2 = r + dir * 2;
          if (r === startRow && !this.board[f2][c]) {
            addPawnMove(f2, c, { isDoublePawn: true });
          }
        }

        // Captures & En Passant
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (!inBounds(f1, nc)) continue;
          const target = this.board[f1][nc];
          if (target && target.color === enemy) {
            addPawnMove(f1, nc, { captured: target });
          } else if (this.enPassant && this.enPassant.r === f1 && this.enPassant.c === nc) {
            const epCaptured = this.board[r][nc];
            if (epCaptured && epCaptured.color === enemy && epCaptured.type === 'p') {
              addPawnMove(f1, nc, { captured: epCaptured, isEnPassant: true });
            }
          }
        }
      } else if (piece.type === 'n') {
        for (const [dr, dc] of KNIGHT_OFFSETS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const target = this.board[nr][nc];
          if (!target || target.color === enemy) {
            moves.push({ from: { r, c }, to: { r: nr, c: nc }, piece, captured: target || null });
          }
        }
      } else if (piece.type === 'b' || piece.type === 'r' || piece.type === 'q') {
        const dirs = piece.type === 'b' ? BISHOP_DIRS : piece.type === 'r' ? ROOK_DIRS : QUEEN_DIRS;
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            const target = this.board[nr][nc];
            if (!target) {
              moves.push({ from: { r, c }, to: { r: nr, c: nc }, piece, captured: null });
            } else {
              if (target.color === enemy) {
                moves.push({ from: { r, c }, to: { r: nr, c: nc }, piece, captured: target });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (piece.type === 'k') {
        for (const [dr, dc] of KING_OFFSETS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const target = this.board[nr][nc];
          if (!target || target.color === enemy) {
            moves.push({ from: { r, c }, to: { r: nr, c: nc }, piece, captured: target || null });
          }
        }

        // Castling
        const homeRow = color === 'w' ? 7 : 0;
        if (r === homeRow && c === 4 && !this.isSquareAttacked(homeRow, 4, enemy)) {
          // Kingside
          const canK = color === 'w' ? this.castling.wK : this.castling.bK;
          const rookK = this.board[homeRow][7];
          if (
            canK &&
            rookK && rookK.color === color && rookK.type === 'r' &&
            !this.board[homeRow][5] && !this.board[homeRow][6] &&
            !this.isSquareAttacked(homeRow, 5, enemy) &&
            !this.isSquareAttacked(homeRow, 6, enemy)
          ) {
            moves.push({
              from: { r: homeRow, c: 4 },
              to: { r: homeRow, c: 6 },
              piece,
              captured: null,
              castle: 'K'
            });
          }

          // Queenside
          const canQ = color === 'w' ? this.castling.wQ : this.castling.bQ;
          const rookQ = this.board[homeRow][0];
          if (
            canQ &&
            rookQ && rookQ.color === color && rookQ.type === 'r' &&
            !this.board[homeRow][1] && !this.board[homeRow][2] && !this.board[homeRow][3] &&
            !this.isSquareAttacked(homeRow, 3, enemy) &&
            !this.isSquareAttacked(homeRow, 2, enemy)
          ) {
            moves.push({
              from: { r: homeRow, c: 4 },
              to: { r: homeRow, c: 2 },
              piece,
              captured: null,
              castle: 'Q'
            });
          }
        }
      }

      return moves;
    }

    /**
     * Fast move application & revert for legality checking and AI search.
     * Does not update history, SAN, or positionCounts.
     */
    makeMoveFast(move) {
      const saved = {
        turn: this.turn,
        castling: { ...this.castling },
        enPassant: this.enPassant,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
        movedPiece: this.board[move.from.r][move.from.c],
        capturedPiece: move.isEnPassant
          ? this.board[move.from.r][move.to.c]
          : this.board[move.to.r][move.to.c]
      };

      const piece = saved.movedPiece;
      this.board[move.from.r][move.from.c] = null;

      if (move.isEnPassant) {
        this.board[move.from.r][move.to.c] = null;
      }

      if (move.promotion) {
        this.board[move.to.r][move.to.c] = { type: move.promotion, color: piece.color };
      } else {
        this.board[move.to.r][move.to.c] = piece;
      }

      if (move.castle === 'K') {
        const r = move.from.r;
        this.board[r][5] = this.board[r][7];
        this.board[r][7] = null;
      } else if (move.castle === 'Q') {
        const r = move.from.r;
        this.board[r][3] = this.board[r][0];
        this.board[r][0] = null;
      }

      // Update castling rights
      if (piece.type === 'k') {
        if (piece.color === 'w') {
          this.castling.wK = false;
          this.castling.wQ = false;
        } else {
          this.castling.bK = false;
          this.castling.bQ = false;
        }
      }
      if (move.from.r === 7 && move.from.c === 0) this.castling.wQ = false;
      if (move.from.r === 7 && move.from.c === 7) this.castling.wK = false;
      if (move.from.r === 0 && move.from.c === 0) this.castling.bQ = false;
      if (move.from.r === 0 && move.from.c === 7) this.castling.bK = false;
      // Captured rook on home square also voids castling right
      if (move.to.r === 7 && move.to.c === 0) this.castling.wQ = false;
      if (move.to.r === 7 && move.to.c === 7) this.castling.wK = false;
      if (move.to.r === 0 && move.to.c === 0) this.castling.bQ = false;
      if (move.to.r === 0 && move.to.c === 7) this.castling.bK = false;

      // En passant target
      if (move.isDoublePawn) {
        this.enPassant = { r: (move.from.r + move.to.r) / 2, c: move.from.c };
      } else {
        this.enPassant = null;
      }

      // Clocks
      if (piece.type === 'p' || saved.capturedPiece) {
        this.halfMoveClock = 0;
      } else {
        this.halfMoveClock++;
      }
      if (this.turn === 'b') {
        this.fullMoveNumber++;
      }
      this.turn = opp(this.turn);

      return saved;
    }

    undoFast(move, saved) {
      this.turn = saved.turn;
      this.castling = saved.castling;
      this.enPassant = saved.enPassant;
      this.halfMoveClock = saved.halfMoveClock;
      this.fullMoveNumber = saved.fullMoveNumber;

      this.board[move.from.r][move.from.c] = saved.movedPiece;

      if (move.isEnPassant) {
        this.board[move.to.r][move.to.c] = null;
        this.board[move.from.r][move.to.c] = saved.capturedPiece;
      } else {
        this.board[move.to.r][move.to.c] = saved.capturedPiece;
      }

      if (move.castle === 'K') {
        const r = move.from.r;
        this.board[r][7] = this.board[r][5];
        this.board[r][5] = null;
      } else if (move.castle === 'Q') {
        const r = move.from.r;
        this.board[r][0] = this.board[r][3];
        this.board[r][3] = null;
      }
    }

    getLegalMoves(color = this.turn) {
      const legal = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (p && p.color === color) {
            const pseudo = this._generatePseudoMovesForSquare(r, c);
            for (const m of pseudo) {
              const saved = this.makeMoveFast(m);
              if (!this.isInCheck(color)) {
                legal.push(m);
              }
              this.undoFast(m, saved);
            }
          }
        }
      }
      return legal;
    }

    getLegalMovesFrom(r, c) {
      const p = this.board[r][c];
      if (!p || p.color !== this.turn) return [];
      const pseudo = this._generatePseudoMovesForSquare(r, c);
      const legal = [];
      for (const m of pseudo) {
        const saved = this.makeMoveFast(m);
        if (!this.isInCheck(p.color)) {
          legal.push(m);
        }
        this.undoFast(m, saved);
      }
      return legal;
    }

    _formatSAN(move, allLegalMovesBefore) {
      if (move.castle === 'K') return 'O-O';
      if (move.castle === 'Q') return 'O-O-O';

      const piece = move.piece;
      let san = '';

      if (piece.type !== 'p') {
        san += piece.type.toUpperCase();
        // Disambiguation
        const ambiguous = allLegalMovesBefore.filter(
          m =>
            m.piece.type === piece.type &&
            m.to.r === move.to.r &&
            m.to.c === move.to.c &&
            (m.from.r !== move.from.r || m.from.c !== move.from.c)
        );
        if (ambiguous.length > 0) {
          const sameFile = ambiguous.some(m => m.from.c === move.from.c);
          const sameRank = ambiguous.some(m => m.from.r === move.from.r);
          if (!sameFile) {
            san += FILES[move.from.c];
          } else if (!sameRank) {
            san += RANKS[move.from.r];
          } else {
            san += FILES[move.from.c] + RANKS[move.from.r];
          }
        }
      } else if (move.captured) {
        san += FILES[move.from.c];
      }

      if (move.captured) san += 'x';
      san += sqToAlgebraic(move.to.r, move.to.c);
      if (move.promotion) san += '=' + move.promotion.toUpperCase();

      return san;
    }

    /**
     * Executes a legal move, records history & SAN, and updates game state.
     * Accepts either a move object or { from: {r,c}, to: {r,c}, promotion? }.
     */
    makeMove(moveInput) {
      const legalMoves = this.getLegalMoves(this.turn);
      const matched = legalMoves.find(
        m =>
          m.from.r === moveInput.from.r &&
          m.from.c === moveInput.from.c &&
          m.to.r === moveInput.to.r &&
          m.to.c === moveInput.to.c &&
          (!m.promotion || m.promotion === (moveInput.promotion || 'q'))
      );
      if (!matched) return null;

      let san = this._formatSAN(matched, legalMoves);
      const saved = this.makeMoveFast(matched);
      const posKey = this._recordPosition();

      // Check / Checkmate suffix
      const inCheck = this.isInCheck(this.turn);
      const nextMoves = this.getLegalMoves(this.turn);
      if (inCheck) {
        san += nextMoves.length === 0 ? '#' : '+';
      }

      const record = {
        move: matched,
        saved,
        san,
        posKey,
        inCheck,
        isCheckmate: inCheck && nextMoves.length === 0
      };
      this.history.push(record);
      return record;
    }

    undo() {
      if (this.history.length === 0) return null;
      const record = this.history.pop();
      const count = this.positionCounts.get(record.posKey) || 0;
      if (count <= 1) {
        this.positionCounts.delete(record.posKey);
      } else {
        this.positionCounts.set(record.posKey, count - 1);
      }
      this.undoFast(record.move, record.saved);
      return record;
    }

    isInsufficientMaterial() {
      const pieces = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (p && p.type !== 'k') {
            pieces.push({ ...p, r, c });
          }
        }
      }
      if (pieces.length === 0) return true;
      if (pieces.length === 1) {
        return pieces[0].type === 'b' || pieces[0].type === 'n';
      }
      if (pieces.length === 2) {
        const [a, b] = pieces;
        if (a.type === 'b' && b.type === 'b' && a.color !== b.color) {
          return ((a.r + a.c) % 2) === ((b.r + b.c) % 2);
        }
      }
      return false;
    }

    isThreefoldRepetition() {
      const key = this._positionKey();
      return (this.positionCounts.get(key) || 0) >= 3;
    }

    getGameStatus() {
      const legalMoves = this.getLegalMoves(this.turn);
      const inCheck = this.isInCheck(this.turn);

      if (legalMoves.length === 0) {
        if (inCheck) {
          return {
            over: true,
            result: this.turn === 'w' ? '0-1' : '1-0',
            winner: opp(this.turn),
            reason: 'checkmate'
          };
        }
        return { over: true, result: '1/2-1/2', winner: null, reason: 'stalemate' };
      }

      if (this.halfMoveClock >= 100) {
        return { over: true, result: '1/2-1/2', winner: null, reason: 'fifty-move' };
      }
      if (this.isThreefoldRepetition()) {
        return { over: true, result: '1/2-1/2', winner: null, reason: 'threefold' };
      }
      if (this.isInsufficientMaterial()) {
        return { over: true, result: '1/2-1/2', winner: null, reason: 'insufficient' };
      }

      return { over: false, result: null, winner: null, reason: null, inCheck };
    }

    getCapturedPieces() {
      const start = {
        w: { p: 8, n: 2, b: 2, r: 2, q: 1 },
        b: { p: 8, n: 2, b: 2, r: 2, q: 1 }
      };
      const current = {
        w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
        b: { p: 0, n: 0, b: 0, r: 0, q: 0 }
      };

      let whiteMat = 0;
      let blackMat = 0;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (p && p.type !== 'k') {
            current[p.color][p.type]++;
            if (p.color === 'w') whiteMat += PIECE_VALUES[p.type];
            else blackMat += PIECE_VALUES[p.type];
          }
        }
      }

      // Pieces captured BY white are missing black pieces (and vice versa)
      const order = ['q', 'r', 'b', 'n', 'p'];
      const capturedByWhite = [];
      const capturedByBlack = [];
      for (const t of order) {
        const missingBlack = Math.max(0, start.b[t] - current.b[t]);
        for (let i = 0; i < missingBlack; i++) capturedByWhite.push(t);
        const missingWhite = Math.max(0, start.w[t] - current.w[t]);
        for (let i = 0; i < missingWhite; i++) capturedByBlack.push(t);
      }

      return {
        capturedByWhite,
        capturedByBlack,
        advantageWhite: whiteMat - blackMat
      };
    }

    exportMoves() {
      return this.history.map(h => ({
        from: h.move.from,
        to: h.move.to,
        promotion: h.move.promotion || undefined
      }));
    }

    importMoves(moveList) {
      this.reset();
      for (const m of moveList) {
        if (!this.makeMove(m)) return false;
      }
      return true;
    }
  }

  ChessEngine.FILES = FILES;
  ChessEngine.RANKS = RANKS;
  ChessEngine.sqToAlgebraic = sqToAlgebraic;
  ChessEngine.algebraicToSq = algebraicToSq;

  return ChessEngine;
});
