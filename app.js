/**
 * Mobile Chess App Controller
 * - Tap-to-move + smooth touch drag-and-drop
 * - AI Opponent (4 levels), Local 2-Player, & Online 2-Device P2P (WebRTC)
 * - Competition Chess Clock (Bullet, Blitz, Rapid + Fischer increment)
 * - Hints, Undo, Promotion dialog, Draw/Resign/Rematch, Persistence & Sound FX
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'mobile_chess_state_v2';

  const DIFFICULTY_LABELS = {
    easy: 'Dễ',
    medium: 'Trung bình',
    hard: 'Khó',
    expert: 'Cao thủ'
  };

  // DOM References
  const $ = id => document.getElementById(id);
  const boardEl = $('chessboard');
  const modeSubtitleEl = $('modeSubtitle');
  const moveHistoryEl = $('moveHistory');
  const statusBannerEl = $('statusBanner');

  const topPlayerBar = $('topPlayerBar');
  const bottomPlayerBar = $('bottomPlayerBar');
  const topAvatar = $('topAvatar');
  const bottomAvatar = $('bottomAvatar');
  const topPlayerName = $('topPlayerName');
  const bottomPlayerName = $('bottomPlayerName');
  const topCaptured = $('topCaptured');
  const bottomCaptured = $('bottomCaptured');
  const topClockEl = $('topClock');
  const bottomClockEl = $('bottomClock');
  const topTurnDot = $('topTurnDot');
  const bottomTurnDot = $('bottomTurnDot');
  const topThinking = $('topThinking');
  const bottomThinking = $('bottomThinking');

  const btnOnline = $('btnOnline');
  const onlineBtnLabel = $('onlineBtnLabel');
  const btnSound = $('btnSound');
  const btnSettings = $('btnSettings');

  const btnNewGame = $('btnNewGame');
  const icoNewGame = $('icoNewGame');
  const lblNewGame = $('lblNewGame');
  const btnUndo = $('btnUndo');
  const icoUndo = $('icoUndo');
  const lblUndo = $('lblUndo');
  const btnHint = $('btnHint');
  const icoHint = $('icoHint');
  const lblHint = $('lblHint');
  const btnFlip = $('btnFlip');

  // Offer / Confirm inline bar
  const offerBar = $('offerBar');
  const offerText = $('offerText');
  const btnOfferAccept = $('btnOfferAccept');
  const btnOfferDecline = $('btnOfferDecline');

  // Modals
  const promoModal = $('promoModal');
  const promoChoicesEl = $('promoChoices');

  const settingsModal = $('settingsModal');
  const btnCloseSettings = $('btnCloseSettings');
  const btnStartConfiguredGame = $('btnStartConfiguredGame');
  const aiSettingsSection = $('aiSettingsSection');
  const pvpSettingsSection = $('pvpSettingsSection');
  const onlineModeHintSection = $('onlineModeHintSection');
  const btnOpenOnlineFromSettings = $('btnOpenOnlineFromSettings');
  const chkAutoFlip = $('chkAutoFlip');
  const chkCoords = $('chkCoords');

  // Online modal elements
  const onlineModal = $('onlineModal');
  const btnCloseOnline = $('btnCloseOnline');
  const onlineSetupView = $('onlineSetupView');
  const onlineRoomView = $('onlineRoomView');
  const inputPlayerName = $('inputPlayerName');
  const tabCreateRoom = $('tabCreateRoom');
  const tabJoinRoom = $('tabJoinRoom');
  const panelCreateRoom = $('panelCreateRoom');
  const panelJoinRoom = $('panelJoinRoom');
  const btnCreateRoom = $('btnCreateRoom');
  const inputRoomCode = $('inputRoomCode');
  const btnJoinRoom = $('btnJoinRoom');
  const displayRoomCode = $('displayRoomCode');
  const onlineStatusText = $('onlineStatusText');
  const btnCopyCode = $('btnCopyCode');
  const btnShareLink = $('btnShareLink');
  const btnReturnToBoard = $('btnReturnToBoard');
  const btnLeaveRoom = $('btnLeaveRoom');
  const onlineErrorBox = $('onlineErrorBox');

  // Game Over modal
  const gameOverModal = $('gameOverModal');
  const gameOverIcon = $('gameOverIcon');
  const gameOverTitle = $('gameOverTitle');
  const gameOverReason = $('gameOverReason');
  const btnRematch = $('btnRematch');
  const btnReviewBoard = $('btnReviewBoard');

  // Core Engines
  const engine = new window.ChessEngine();

  let settings = {
    mode: 'ai',            // 'ai' | 'pvp' | 'online'
    difficulty: 'medium',  // 'easy' | 'medium' | 'hard' | 'expert'
    playerColor: 'w',      // 'w' | 'b' | 'random'
    timeControl: '10+0',   // 'none' | '1+0' | '3+2' | '5+0' | '10+0' | '15+10'
    theme: 'green',        // 'green' | 'wood' | 'slate'
    sound: true,
    showCoords: true,
    autoFlip: false
  };

  let onlineConfig = {
    hostColor: 'w',        // 'w' | 'b' | 'random'
    timeControl: '5+0',
    playerName: ''
  };

  let opponentName = 'Đối thủ';
  let onlineMatchStarted = false;

  let humanColor = 'w';    // Player's assigned color in 'ai' or 'online' mode
  let flipped = false;     // false = White at bottom, true = Black at bottom
  let selectedSq = null;   // { r, c }
  let legalTargets = [];
  let hintMove = null;
  let pendingPromo = null;
  let aiThinking = false;
  let aiTimerId = null;
  let gameEpoch = 0;
  let bannerTimerId = null;
  let gameEndedOverride = null; // { over: true, winner, reason } for timeout / resign / draw agreement
  let pendingOffer = null;      // { type: 'draw_in' | 'rematch_in' | 'resign_confirm' }
  let drawOfferSent = false;
  let rematchSent = false;

  // Pointer drag state
  let dragState = null;

  // --- Chess Clock ---
  const clock = new window.ChessClock({
    onTick: snap => renderClocks(snap),
    onLowTime: color => {
      if (settings.mode === 'pvp' || color === humanColor) {
        window.ChessSound.playLowTime();
      }
    },
    onTimeout: loserColor => handleTimeout(loserColor, true)
  });

  // --- Online Manager ---
  const online = new window.ChessOnline({
    onStatus: info => handleOnlineStatus(info),
    onMessage: msg => handleOnlineMessage(msg),
    onError: errMsg => showOnlineError(errMsg)
  });

  // --- Persistence (Offline games & preferences only) ---
  function saveState() {
    try {
      const saveSettings = {
        ...settings,
        mode: settings.mode === 'online' ? 'ai' : settings.mode
      };
      const payload = {
        settings: saveSettings,
        onlineConfig,
        humanColor: settings.mode === 'online' ? 'w' : humanColor,
        flipped: settings.mode === 'online' ? false : flipped,
        moves: settings.mode === 'online' ? [] : engine.exportMoves(),
        clocks: settings.mode === 'online' ? null : {
          w: clock.remaining.w,
          b: clock.remaining.b
        }
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {}
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (data.settings) {
        settings = { ...settings, ...data.settings };
        if (settings.mode === 'online') settings.mode = 'ai';
      }
      if (data.onlineConfig) {
        onlineConfig = { ...onlineConfig, ...data.onlineConfig };
      }
      if (data.humanColor === 'w' || data.humanColor === 'b') {
        humanColor = data.humanColor;
      }
      if (typeof data.flipped === 'boolean') {
        flipped = data.flipped;
      }
      if (Array.isArray(data.moves) && data.moves.length > 0) {
        engine.importMoves(data.moves);
      }
      clock.configure(settings.timeControl, data.clocks || null);
      return true;
    } catch (_) {
      return false;
    }
  }

  // --- Helpers ---
  function getEffectiveStatus() {
    if (gameEndedOverride) return gameEndedOverride;
    return engine.getGameStatus();
  }

  function isHumanTurn() {
    if (getEffectiveStatus().over) return false;
    if (settings.mode === 'pvp') return true;
    if (settings.mode === 'online') {
      return online.isConnected() && engine.turn === humanColor;
    }
    return engine.turn === humanColor;
  }

  function hasSufficientMatingMaterial(color) {
    let pieces = 0;
    let minors = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = engine.board[r][c];
        if (!p || p.color !== color || p.type === 'k') continue;
        if (p.type === 'p' || p.type === 'r' || p.type === 'q') return true;
        pieces++;
        if (p.type === 'b' || p.type === 'n') minors++;
      }
    }
    return pieces >= 2 && minors >= 2;
  }

  function showBanner(text, isCheck = false, durationMs = 2200) {
    if (bannerTimerId) clearTimeout(bannerTimerId);
    statusBannerEl.textContent = text;
    statusBannerEl.classList.remove('hidden', 'check-alert');
    if (isCheck) statusBannerEl.classList.add('check-alert');
    bannerTimerId = setTimeout(() => {
      statusBannerEl.classList.add('hidden');
    }, durationMs);
  }

  function showOfferBar(type, text, acceptLabel = 'Đồng ý', declineLabel = 'Từ chối') {
    pendingOffer = { type };
    offerText.textContent = text;
    btnOfferAccept.textContent = acceptLabel;
    btnOfferDecline.textContent = declineLabel;
    offerBar.classList.remove('hidden');
  }

  function hideOfferBar() {
    pendingOffer = null;
    offerBar.classList.add('hidden');
  }

  function applyThemeAndPrefs() {
    document.body.classList.remove('theme-green', 'theme-wood', 'theme-slate');
    document.body.classList.add('theme-' + settings.theme);
    document.body.classList.toggle('hide-coords', !settings.showCoords);
    window.ChessSound.enabled = settings.sound;
    btnSound.textContent = settings.sound ? '🔊' : '🔇';
    updateSubtitle();
    updateActionBarMode();
  }

  function updateSubtitle() {
    const tc = window.ChessClock.TIME_CONTROLS[clock.controlId] || window.ChessClock.TIME_CONTROLS.none;
    const tcPart = tc.id === 'none' ? '' : ` · ${tc.short}`;
    if (settings.mode === 'online') {
      const code = online.roomCode ? `Phòng ${online.roomCode}` : 'Online';
      modeSubtitleEl.textContent = `${code}${tcPart}`;
    } else if (settings.mode === 'ai') {
      modeSubtitleEl.textContent = `Đấu Máy · ${DIFFICULTY_LABELS[settings.difficulty] || 'Trung bình'}${tcPart}`;
    } else {
      modeSubtitleEl.textContent = `2 Người (1 máy)${tcPart}`;
    }
  }

  function updateActionBarMode() {
    if (settings.mode === 'online') {
      icoNewGame.textContent = '🌐';
      lblNewGame.textContent = 'Phòng';
      icoUndo.textContent = '🤝';
      lblUndo.textContent = 'Xin hòa';
      icoHint.textContent = '🏳️';
      lblHint.textContent = 'Đầu hàng';
    } else {
      icoNewGame.textContent = '＋';
      lblNewGame.textContent = 'Ván mới';
      icoUndo.textContent = '↩';
      lblUndo.textContent = 'Đi lại';
      icoHint.textContent = '💡';
      lblHint.textContent = 'Gợi ý';
    }
  }

  // --- Rendering ---
  function renderAll() {
    renderBoard();
    renderPlayerBars();
    renderClocks(clock.getSnapshot());
    renderMoveHistory();
    updateActionButtons();
  }

  function renderBoard() {
    boardEl.innerHTML = '';
    const lastRecord = engine.history.length > 0 ? engine.history[engine.history.length - 1] : null;
    const inCheck = engine.isInCheck(engine.turn);
    const checkedKing = inCheck ? engine.findKing(engine.turn) : null;

    const targetMap = new Map();
    for (const m of legalTargets) {
      targetMap.set(`${m.to.r},${m.to.c}`, m);
    }

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flipped ? 7 - vr : vr;
        const c = flipped ? 7 - vc : vc;

        const sq = document.createElement('div');
        const isLight = (r + c) % 2 === 0;
        sq.className = 'square ' + (isLight ? 'light' : 'dark');
        sq.dataset.r = r;
        sq.dataset.c = c;

        if (
          lastRecord &&
          ((lastRecord.move.from.r === r && lastRecord.move.from.c === c) ||
            (lastRecord.move.to.r === r && lastRecord.move.to.c === c))
        ) {
          sq.classList.add('last-move');
        }

        if (selectedSq && selectedSq.r === r && selectedSq.c === c) {
          sq.classList.add('selected');
        }

        if (
          hintMove &&
          ((hintMove.from.r === r && hintMove.from.c === c) ||
            (hintMove.to.r === r && hintMove.to.c === c))
        ) {
          sq.classList.add('hint-square');
        }

        if (checkedKing && checkedKing.r === r && checkedKing.c === c) {
          sq.classList.add('in-check');
        }

        if (vc === 0) {
          const rankLbl = document.createElement('span');
          rankLbl.className = 'coord coord-rank';
          rankLbl.textContent = window.ChessEngine.RANKS[r];
          sq.appendChild(rankLbl);
        }
        if (vr === 7) {
          const fileLbl = document.createElement('span');
          fileLbl.className = 'coord coord-file';
          fileLbl.textContent = window.ChessEngine.FILES[c];
          sq.appendChild(fileLbl);
        }

        const piece = engine.board[r][c];
        if (piece) {
          const pieceEl = document.createElement('div');
          pieceEl.className = 'piece';
          pieceEl.innerHTML = window.ChessPieces.getPieceSVG(piece);
          sq.appendChild(pieceEl);
        }

        const targetMove = targetMap.get(`${r},${c}`);
        if (targetMove) {
          const ind = document.createElement('div');
          ind.className = piece || targetMove.isEnPassant ? 'move-ring' : 'move-dot';
          sq.appendChild(ind);
        }

        boardEl.appendChild(sq);
      }
    }
  }

  function renderCaptured(container, pieceTypes, capturedColor, advantage) {
    container.innerHTML = '';
    for (const type of pieceTypes) {
      const span = document.createElement('span');
      span.className = 'cap-piece';
      span.innerHTML = window.ChessPieces.getPieceSVG({ type, color: capturedColor });
      container.appendChild(span);
    }
    if (advantage > 0) {
      const adv = document.createElement('span');
      adv.className = 'mat-adv';
      adv.textContent = '+' + advantage;
      container.appendChild(adv);
    }
  }

  function renderClocks(snap) {
    const enabled = snap && snap.enabled;
    topClockEl.classList.toggle('hidden', !enabled);
    bottomClockEl.classList.toggle('hidden', !enabled);

    const status = getEffectiveStatus();
    const bottomColor = flipped ? 'b' : 'w';
    const topColor = flipped ? 'w' : 'b';

    // Show turn pill only when clocks are disabled
    topTurnDot.classList.toggle('hidden', enabled || status.over || engine.turn !== topColor);
    bottomTurnDot.classList.toggle('hidden', enabled || status.over || engine.turn !== bottomColor);

    if (!enabled) return;

    const topMs = topColor === 'w' ? snap.w : snap.b;
    const bottomMs = bottomColor === 'w' ? snap.w : snap.b;

    topClockEl.textContent = window.ChessClock.formatTime(topMs);
    bottomClockEl.textContent = window.ChessClock.formatTime(bottomMs);

    const topActive = !status.over && (snap.activeColor === topColor || (!snap.running && engine.turn === topColor));
    const bottomActive = !status.over && (snap.activeColor === bottomColor || (!snap.running && engine.turn === bottomColor));

    topClockEl.classList.toggle('clock-active', topActive);
    bottomClockEl.classList.toggle('clock-active', bottomActive);
    topClockEl.classList.toggle('clock-low', topMs <= 20000);
    bottomClockEl.classList.toggle('clock-low', bottomMs <= 20000);
  }

  function renderPlayerBars() {
    const bottomColor = flipped ? 'b' : 'w';
    const topColor = flipped ? 'w' : 'b';
    const status = getEffectiveStatus();
    const cap = engine.getCapturedPieces();

    const getName = color => {
      if (settings.mode === 'online') {
        const me = (onlineConfig.playerName || '').trim() || 'Bạn';
        if (color === humanColor) return `${me} (${color === 'w' ? 'Trắng' : 'Đen'})`;
        return online.isConnected()
          ? `${opponentName} (${color === 'w' ? 'Trắng' : 'Đen'})`
          : 'Đang chờ đối thủ...';
      }
      if (settings.mode === 'ai') {
        return color === humanColor
          ? `Bạn (${color === 'w' ? 'Trắng' : 'Đen'})`
          : `Máy AI (${DIFFICULTY_LABELS[settings.difficulty]})`;
      }
      return color === 'w' ? 'Người chơi Trắng' : 'Người chơi Đen';
    };

    topPlayerName.textContent = getName(topColor);
    bottomPlayerName.textContent = getName(bottomColor);

    topAvatar.className = 'avatar ' + (topColor === 'w' ? 'avatar-white' : 'avatar-black');
    topAvatar.textContent = topColor === 'w' ? '♔' : '♚';
    bottomAvatar.className = 'avatar ' + (bottomColor === 'w' ? 'avatar-white' : 'avatar-black');
    bottomAvatar.textContent = bottomColor === 'w' ? '♔' : '♚';

    const topIsTurn = !status.over && engine.turn === topColor;
    const bottomIsTurn = !status.over && engine.turn === bottomColor;

    topPlayerBar.classList.toggle('active-turn', topIsTurn);
    bottomPlayerBar.classList.toggle('active-turn', bottomIsTurn);

    const aiColor = settings.mode === 'ai' ? (humanColor === 'w' ? 'b' : 'w') : null;
    topThinking.classList.toggle('hidden', !(aiThinking && topColor === aiColor));
    bottomThinking.classList.toggle('hidden', !(aiThinking && bottomColor === aiColor));

    const topCapturedList = topColor === 'w' ? cap.capturedByWhite : cap.capturedByBlack;
    const bottomCapturedList = bottomColor === 'w' ? cap.capturedByWhite : cap.capturedByBlack;
    const topAdv = topColor === 'w' ? cap.advantageWhite : -cap.advantageWhite;
    const bottomAdv = bottomColor === 'w' ? cap.advantageWhite : -cap.advantageWhite;

    renderCaptured(topCaptured, topCapturedList, topColor === 'w' ? 'b' : 'w', topAdv);
    renderCaptured(bottomCaptured, bottomCapturedList, bottomColor === 'w' ? 'b' : 'w', bottomAdv);
  }

  function renderMoveHistory() {
    if (engine.history.length === 0) {
      moveHistoryEl.innerHTML = '<span class="history-empty">Chạm hoặc kéo quân cờ để đi...</span>';
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < engine.history.length; i += 2) {
      const moveNum = Math.floor(i / 2) + 1;
      const pair = document.createElement('span');
      pair.className = 'move-pair';

      const numEl = document.createElement('span');
      numEl.className = 'move-num';
      numEl.textContent = moveNum + '.';
      pair.appendChild(numEl);

      const wSan = document.createElement('span');
      wSan.className = 'move-san' + (i === engine.history.length - 1 ? ' latest' : '');
      wSan.textContent = engine.history[i].san;
      pair.appendChild(wSan);

      if (engine.history[i + 1]) {
        const bSan = document.createElement('span');
        bSan.className = 'move-san' + (i + 1 === engine.history.length - 1 ? ' latest' : '');
        bSan.textContent = engine.history[i + 1].san;
        pair.appendChild(bSan);
      }

      frag.appendChild(pair);
    }

    moveHistoryEl.innerHTML = '';
    moveHistoryEl.appendChild(frag);
    moveHistoryEl.scrollLeft = moveHistoryEl.scrollWidth;
  }

  function updateActionButtons() {
    const status = getEffectiveStatus();
    if (settings.mode === 'online') {
      const canAct = online.isConnected() && !status.over;
      btnUndo.disabled = !canAct || drawOfferSent; // Xin hòa
      btnHint.disabled = !canAct;                  // Đầu hàng
    } else {
      const canUndo =
        !aiThinking &&
        engine.history.length > 0 &&
        (settings.mode === 'pvp' || engine.history.length >= 2 || (engine.history.length === 1 && engine.turn !== humanColor));
      btnUndo.disabled = !canUndo;
      btnHint.disabled = aiThinking || status.over || !isHumanTurn();
    }
  }

  // --- Move Execution & Clock Integration ---
  function commitMove(moveInput, opts = {}) {
    const { fromRemote = false, remoteClocks = null } = opts;
    if (gameEndedOverride) return false;

    const movingColor = engine.turn;
    const record = engine.makeMove(moveInput);
    if (!record) return false;

    selectedSq = null;
    legalTargets = [];
    hintMove = null;
    drawOfferSent = false;
    if (pendingOffer && pendingOffer.type === 'draw_in') {
      hideOfferBar();
    }

    const status = engine.getGameStatus();

    // Update competition clock
    if (clock.isEnabled()) {
      if (fromRemote && remoteClocks) {
        clock.sync(remoteClocks, engine.turn, !status.over);
      } else {
        clock.onMoveCompleted(movingColor, !status.over);
      }
    }

    // Play sound FX
    if (status.over) {
      const isWin =
        settings.mode === 'ai' || settings.mode === 'online'
          ? status.winner === humanColor
          : status.winner !== null;
      window.ChessSound.playGameOver(isWin);
    } else if (record.inCheck) {
      window.ChessSound.playCheck();
      showBanner('Chiếu tướng!', true, 1600);
    } else if (record.move.promotion) {
      window.ChessSound.playPromote();
    } else if (record.move.castle) {
      window.ChessSound.playCastle();
    } else if (record.move.captured) {
      window.ChessSound.playCapture();
    } else {
      window.ChessSound.playMove();
    }

    // Send move over WebRTC if this is our move in Online mode
    if (settings.mode === 'online' && !fromRemote && online.isConnected()) {
      const snap = clock.getSnapshot();
      online.send({
        type: 'move',
        from: record.move.from,
        to: record.move.to,
        promotion: record.move.promotion || undefined,
        clocks: { w: snap.w, b: snap.b }
      });
    }

    if (settings.mode === 'pvp' && settings.autoFlip && !status.over) {
      flipped = engine.turn === 'b';
    }

    saveState();
    renderAll();

    if (status.over) {
      clock.stop();
      showGameOver(status);
    } else if (settings.mode === 'ai' && engine.turn !== humanColor) {
      scheduleAIMove();
    }

    return true;
  }

  function handleTimeout(loserColor, notifyPeer) {
    if (getEffectiveStatus().over) return;
    cancelAI();
    clock.stop();

    const winnerColor = loserColor === 'w' ? 'b' : 'w';
    const sufficient = hasSufficientMatingMaterial(winnerColor);

    gameEndedOverride = sufficient
      ? { over: true, result: winnerColor === 'w' ? '1-0' : '0-1', winner: winnerColor, reason: 'timeout' }
      : { over: true, result: '1/2-1/2', winner: null, reason: 'timeout-insufficient' };

    if (settings.mode === 'online' && notifyPeer && online.isConnected()) {
      online.send({ type: 'timeout', loser: loserColor });
    }

    const isWin =
      settings.mode === 'ai' || settings.mode === 'online'
        ? gameEndedOverride.winner === humanColor
        : gameEndedOverride.winner !== null;
    window.ChessSound.playGameOver(isWin);

    renderAll();
    showGameOver(gameEndedOverride);
  }

  function tryAttemptMove(from, to) {
    const matching = legalTargets.filter(m => m.to.r === to.r && m.to.c === to.c);
    if (matching.length === 0) return false;

    if (matching.some(m => m.promotion)) {
      openPromotionModal(from, to, engine.turn);
      return true;
    }

    return commitMove(matching[0]);
  }

  function openPromotionModal(from, to, color) {
    pendingPromo = { from, to, color };
    promoChoicesEl.innerHTML = '';
    for (const type of ['q', 'r', 'b', 'n']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.innerHTML = window.ChessPieces.getPieceSVG({ type, color });
      btn.addEventListener('click', () => {
        const move = { from: pendingPromo.from, to: pendingPromo.to, promotion: type };
        pendingPromo = null;
        promoModal.classList.add('hidden');
        commitMove(move);
      });
      promoChoicesEl.appendChild(btn);
    }
    promoModal.classList.remove('hidden');
  }

  // --- AI Turn ---
  function cancelAI() {
    if (aiTimerId) {
      clearTimeout(aiTimerId);
      aiTimerId = null;
    }
    aiThinking = false;
  }

  function scheduleAIMove() {
    cancelAI();
    const myEpoch = gameEpoch;
    aiThinking = true;
    renderPlayerBars();
    updateActionButtons();

    aiTimerId = setTimeout(() => {
      if (myEpoch !== gameEpoch || getEffectiveStatus().over) return;
      const best = window.ChessAI.getBestMove(engine, settings.difficulty);
      if (myEpoch !== gameEpoch || getEffectiveStatus().over) return;
      aiThinking = false;
      aiTimerId = null;
      if (best) {
        commitMove(best);
      } else {
        renderAll();
      }
    }, 260);
  }

  // --- Game Over Dialog ---
  function showGameOver(status) {
    let icon = '🤝';
    let title = 'Hòa cờ!';
    let desc = '';

    const winnerName = status.winner === 'w' ? 'Quân Trắng' : 'Quân Đen';

    if (status.reason === 'checkmate') {
      if (settings.mode === 'ai' || settings.mode === 'online') {
        if (status.winner === humanColor) {
          icon = '🏆';
          title = 'Bạn đã chiến thắng!';
          desc = `Chiếu hết! ${winnerName} thắng cuộc.`;
        } else {
          icon = settings.mode === 'ai' ? '🤖' : '😔';
          title = settings.mode === 'ai' ? 'Máy AI thắng!' : 'Đối thủ thắng!';
          desc = `Chiếu hết! ${winnerName} thắng cuộc.`;
        }
      } else {
        icon = '🏆';
        title = `${winnerName} thắng!`;
        desc = 'Chiếu hết tuyệt đẹp!';
      }
    } else if (status.reason === 'timeout') {
      icon = '⏰';
      if (settings.mode === 'ai' || settings.mode === 'online') {
        title = status.winner === humanColor ? 'Bạn thắng (Đối thủ hết giờ)!' : 'Bạn đã hết giờ!';
      } else {
        title = `${winnerName} thắng do hết giờ!`;
      }
      desc = `Đồng hồ của bên ${status.winner === 'w' ? 'Đen' : 'Trắng'} đã về 00:00.`;
    } else if (status.reason === 'timeout-insufficient') {
      icon = '🤝';
      title = 'Hòa cờ!';
      desc = 'Hết giờ nhưng đối thủ không đủ lực lượng chiếu hết.';
    } else if (status.reason === 'resign') {
      icon = '🏳️';
      if (settings.mode === 'online') {
        title = status.winner === humanColor ? 'Đối thủ đã đầu hàng!' : 'Bạn đã đầu hàng';
      } else {
        title = `${winnerName} thắng!`;
      }
      desc = `${winnerName} giành chiến thắng.`;
    } else if (status.reason === 'draw-agreed') {
      desc = 'Hai bên đã đồng ý hòa ván cờ.';
    } else if (status.reason === 'stalemate') {
      desc = 'Hòa do hết nước đi hợp lệ (Stalemate).';
    } else if (status.reason === 'threefold') {
      desc = 'Hòa do lặp lại thế cờ 3 lần.';
    } else if (status.reason === 'fifty-move') {
      desc = 'Hòa theo luật 50 nước không ăn quân hoặc đi tốt.';
    } else if (status.reason === 'insufficient') {
      desc = 'Hòa do không đủ lực lượng chiếu hết.';
    }

    gameOverIcon.textContent = icon;
    gameOverTitle.textContent = title;
    gameOverReason.textContent = desc;
    btnRematch.textContent = settings.mode === 'online' ? 'Mời đấu ván mới' : 'Chơi ván mới';
    btnRematch.disabled = false;

    setTimeout(() => {
      gameOverModal.classList.remove('hidden');
    }, 300);
  }

  // --- New Offline Game ---
  function startNewGame() {
    cancelAI();
    hideOfferBar();
    gameEpoch++;
    gameEndedOverride = null;
    drawOfferSent = false;
    rematchSent = false;
    engine.reset();
    selectedSq = null;
    legalTargets = [];
    hintMove = null;
    pendingPromo = null;
    promoModal.classList.add('hidden');
    gameOverModal.classList.add('hidden');

    if (settings.mode === 'ai') {
      if (settings.playerColor === 'random') {
        humanColor = Math.random() < 0.5 ? 'w' : 'b';
      } else {
        humanColor = settings.playerColor;
      }
      flipped = humanColor === 'b';
    } else {
      humanColor = 'w';
      flipped = false;
    }

    clock.configure(settings.timeControl);
    applyThemeAndPrefs();
    saveState();
    renderAll();

    if (settings.mode === 'ai' && engine.turn !== humanColor) {
      scheduleAIMove();
    }
  }

  // --- Online 2-Device Flow ---
  function showOnlineError(msg) {
    if (!msg) {
      onlineErrorBox.classList.add('hidden');
      onlineErrorBox.textContent = '';
      return;
    }
    onlineErrorBox.textContent = msg;
    onlineErrorBox.classList.remove('hidden');
  }

  function updateOnlineHeaderPill(status) {
    btnOnline.classList.remove('is-connected', 'is-waiting');
    if (status === 'connected') {
      btnOnline.classList.add('is-connected');
      onlineBtnLabel.textContent = online.roomCode || '2 Máy';
    } else if (status === 'waiting' || status === 'creating' || status === 'connecting') {
      btnOnline.classList.add('is-waiting');
      onlineBtnLabel.textContent = 'Đang chờ';
    } else {
      onlineBtnLabel.textContent = '2 Máy';
    }
  }

  function handleOnlineStatus(info) {
    updateOnlineHeaderPill(info.status);

    if (info.status === 'idle') {
      onlineMatchStarted = false;
      onlineSetupView.classList.remove('hidden');
      onlineRoomView.classList.add('hidden');
      btnReturnToBoard.classList.add('hidden');
      showOnlineError('');
      return;
    }

    onlineSetupView.classList.add('hidden');
    onlineRoomView.classList.remove('hidden');
    displayRoomCode.textContent = info.roomCode || '------';
    onlineStatusText.textContent = info.detail || '';

    if (info.status === 'connected') {
      showOnlineError('');
      btnReturnToBoard.classList.remove('hidden');
      window.ChessSound.playConnect();
    } else if (info.status === 'disconnected') {
      btnReturnToBoard.classList.add('hidden');
      clock.pause();
      if (settings.mode === 'online') {
        showBanner('Đối thủ tạm mất kết nối', true, 3500);
        renderAll();
      } else {
        // Failed before entering match -> return to setup form so user can retry right away
        onlineSetupView.classList.remove('hidden');
        onlineRoomView.classList.add('hidden');
      }
    }
  }

  function sendHostGameStartPacket() {
    if (!online.isConnected()) return;
    const snap = clock.getSnapshot();
    online.send({
      type: 'game_start',
      hostColor: humanColor,
      hostName: (onlineConfig.playerName || '').trim() || 'Chủ phòng',
      timeControl: clock.controlId,
      clocks: { w: snap.w, b: snap.b },
      moves: engine.exportMoves()
    });
  }

  function startOnlineMatch(myColor, timeControlId, sendInitPacket, restoreOpts = null) {
    cancelAI();
    hideOfferBar();
    gameEpoch++;
    settings.mode = 'online';
    onlineMatchStarted = true;
    humanColor = myColor;
    flipped = myColor === 'b';
    gameEndedOverride = null;
    drawOfferSent = false;
    rematchSent = false;
    selectedSq = null;
    legalTargets = [];
    hintMove = null;
    pendingPromo = null;

    if (restoreOpts && restoreOpts.opponentName) {
      opponentName = restoreOpts.opponentName;
    }

    engine.reset();
    if (restoreOpts && Array.isArray(restoreOpts.moves) && restoreOpts.moves.length > 0) {
      engine.importMoves(restoreOpts.moves);
    }

    clock.configure(timeControlId, restoreOpts && restoreOpts.clocks ? restoreOpts.clocks : null);
    if (restoreOpts && Array.isArray(restoreOpts.moves) && restoreOpts.moves.length > 0 && clock.isEnabled() && !engine.getGameStatus().over) {
      clock.start(engine.turn);
    }

    promoModal.classList.add('hidden');
    gameOverModal.classList.add('hidden');
    onlineModal.classList.add('hidden');

    if (sendInitPacket) {
      sendHostGameStartPacket();
    }

    applyThemeAndPrefs();
    renderAll();
    showBanner(`Đã vào trận! Bạn cầm quân ${myColor === 'w' ? 'Trắng ♔' : 'Đen ♚'}`, false, 2800);
  }

  function handleOnlineMessage(msg) {
    switch (msg.type) {
      case 'peer_joined': {
        if (online.role !== 'host') return;
        opponentName = (msg.name || '').trim() || 'Đối thủ';
        if (settings.mode === 'online' && onlineMatchStarted && !getEffectiveStatus().over) {
          // Guest reconnected mid-game -> sync current board & clocks
          sendHostGameStartPacket();
          renderPlayerBars();
          showBanner(`${opponentName} đã kết nối lại!`, false, 2200);
        } else {
          const hostColor =
            onlineConfig.hostColor === 'random'
              ? (Math.random() < 0.5 ? 'w' : 'b')
              : onlineConfig.hostColor;
          startOnlineMatch(hostColor, onlineConfig.timeControl, true);
        }
        break;
      }
      case 'peer_rejoin': {
        if (online.role !== 'host') return;
        if (msg.name) opponentName = msg.name.trim() || opponentName;
        sendHostGameStartPacket();
        break;
      }
      case 'game_start': {
        const guestColor = msg.hostColor === 'w' ? 'b' : 'w';
        startOnlineMatch(guestColor, msg.timeControl || '5+0', false, {
          moves: Array.isArray(msg.moves) ? msg.moves : [],
          clocks: msg.clocks || null,
          opponentName: msg.hostName || 'Chủ phòng'
        });
        break;
      }
      case 'move': {
        commitMove(
          { from: msg.from, to: msg.to, promotion: msg.promotion },
          { fromRemote: true, remoteClocks: msg.clocks || null }
        );
        break;
      }
      case 'timeout': {
        if (msg.loser === 'w' || msg.loser === 'b') {
          handleTimeout(msg.loser, false);
        }
        break;
      }
      case 'resign': {
        if (getEffectiveStatus().over) return;
        clock.stop();
        const winner = msg.color === 'w' ? 'b' : 'w';
        gameEndedOverride = { over: true, result: winner === 'w' ? '1-0' : '0-1', winner, reason: 'resign' };
        window.ChessSound.playGameOver(winner === humanColor);
        renderAll();
        showGameOver(gameEndedOverride);
        break;
      }
      case 'draw_offer': {
        if (getEffectiveStatus().over) return;
        showOfferBar('draw_in', 'Đối thủ đề nghị hòa ván cờ', 'Đồng ý hòa', 'Từ chối');
        break;
      }
      case 'draw_accept': {
        if (getEffectiveStatus().over) return;
        clock.stop();
        hideOfferBar();
        gameEndedOverride = { over: true, result: '1/2-1/2', winner: null, reason: 'draw-agreed' };
        window.ChessSound.playGameOver(false);
        renderAll();
        showGameOver(gameEndedOverride);
        break;
      }
      case 'draw_decline': {
        drawOfferSent = false;
        updateActionButtons();
        showBanner('Đối thủ từ chối xin hòa', false, 2000);
        break;
      }
      case 'rematch_request': {
        gameOverModal.classList.add('hidden');
        showOfferBar('rematch_in', 'Đối thủ mời đấu ván mới (đổi màu)', 'Chơi ngay', 'Từ chối');
        break;
      }
      case 'rematch_accept': {
        const swappedColor = humanColor === 'w' ? 'b' : 'w';
        startOnlineMatch(swappedColor, clock.controlId, false);
        break;
      }
      case 'rematch_decline': {
        rematchSent = false;
        btnRematch.disabled = false;
        btnRematch.textContent = 'Mời đấu ván mới';
        showBanner('Đối thủ chưa muốn đấu tiếp', false, 2200);
        break;
      }
    }
  }

  function leaveOnlineRoom() {
    online.disconnect();
    hideOfferBar();
    onlineModal.classList.add('hidden');
    if (settings.mode === 'online') {
      settings.mode = 'ai';
      startNewGame();
    }
  }

  // --- Pointer Events (Hybrid Tap-to-Move + Smooth Touch Drag) ---
  function getSquareFromPoint(clientX, clientY) {
    const rect = boardEl.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const vc = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const vr = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (vc < 0 || vc > 7 || vr < 0 || vr > 7) return null;
    return {
      r: flipped ? 7 - vr : vr,
      c: flipped ? 7 - vc : vc
    };
  }

  function findSquareElement(r, c) {
    return boardEl.querySelector(`.square[data-r="${r}"][data-c="${c}"]`);
  }

  function cleanupDrag() {
    if (!dragState) return;
    if (dragState.ghostEl) dragState.ghostEl.remove();
    if (dragState.originPieceEl) dragState.originPieceEl.classList.remove('dragging-origin');
    if (dragState.lastHoverEl) dragState.lastHoverEl.classList.remove('drag-over');
    dragState = null;
  }

  boardEl.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (aiThinking || !isHumanTurn() || pendingPromo) return;

    const sq = getSquareFromPoint(e.clientX, e.clientY);
    if (!sq) return;

    const clickedPiece = engine.board[sq.r][sq.c];
    const isAlreadySelected = selectedSq && selectedSq.r === sq.r && selectedSq.c === sq.c;

    if (selectedSq && legalTargets.some(m => m.to.r === sq.r && m.to.c === sq.c)) {
      tryAttemptMove(selectedSq, sq);
      return;
    }

    if (clickedPiece && clickedPiece.color === engine.turn) {
      const wasSelected = isAlreadySelected;
      selectedSq = sq;
      legalTargets = engine.getLegalMovesFrom(sq.r, sq.c);
      renderBoard();

      const sqEl = findSquareElement(sq.r, sq.c);
      const originPieceEl = sqEl ? sqEl.querySelector('.piece') : null;
      const sqRect = sqEl ? sqEl.getBoundingClientRect() : { width: 52 };

      dragState = {
        pointerId: e.pointerId,
        from: sq,
        piece: clickedPiece,
        startX: e.clientX,
        startY: e.clientY,
        isDragging: false,
        wasSelected,
        size: sqRect.width,
        ghostEl: null,
        originPieceEl,
        lastHoverEl: null
      };

      try {
        boardEl.setPointerCapture(e.pointerId);
      } catch (_) {}
      return;
    }

    if (selectedSq) {
      selectedSq = null;
      legalTargets = [];
      renderBoard();
    }
  });

  boardEl.addEventListener('pointermove', e => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;

    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.isDragging && Math.hypot(dx, dy) > 8) {
      dragState.isDragging = true;
      if (dragState.originPieceEl) {
        dragState.originPieceEl.classList.add('dragging-origin');
      }
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.style.width = dragState.size + 'px';
      ghost.style.height = dragState.size + 'px';
      ghost.innerHTML = window.ChessPieces.getPieceSVG(dragState.piece);
      document.body.appendChild(ghost);
      dragState.ghostEl = ghost;
    }

    if (dragState.isDragging && dragState.ghostEl) {
      dragState.ghostEl.style.left = e.clientX + 'px';
      dragState.ghostEl.style.top = e.clientY + 'px';

      const hoverSq = getSquareFromPoint(e.clientX, e.clientY);
      if (dragState.lastHoverEl) {
        dragState.lastHoverEl.classList.remove('drag-over');
        dragState.lastHoverEl = null;
      }
      if (hoverSq && legalTargets.some(m => m.to.r === hoverSq.r && m.to.c === hoverSq.c)) {
        const hoverEl = findSquareElement(hoverSq.r, hoverSq.c);
        if (hoverEl) {
          hoverEl.classList.add('drag-over');
          dragState.lastHoverEl = hoverEl;
        }
      }
    }
  });

  function finishPointerDrag(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const state = dragState;
    cleanupDrag();

    if (state.isDragging) {
      const dropSq = getSquareFromPoint(e.clientX, e.clientY);
      if (dropSq && (dropSq.r !== state.from.r || dropSq.c !== state.from.c)) {
        if (tryAttemptMove(state.from, dropSq)) {
          return;
        }
      }
      renderBoard();
    } else if (state.wasSelected) {
      selectedSq = null;
      legalTargets = [];
      renderBoard();
    }
  }

  boardEl.addEventListener('pointerup', finishPointerDrag);
  boardEl.addEventListener('pointercancel', () => {
    cleanupDrag();
    renderBoard();
  });

  // --- Action Buttons ---
  btnSound.addEventListener('click', () => {
    settings.sound = !settings.sound;
    applyThemeAndPrefs();
    saveState();
  });

  btnFlip.addEventListener('click', () => {
    flipped = !flipped;
    saveState();
    renderAll();
  });

  btnNewGame.addEventListener('click', () => {
    if (settings.mode === 'online') {
      openOnlineModal();
    } else {
      openSettingsModal();
    }
  });

  btnSettings.addEventListener('click', () => {
    openSettingsModal();
  });

  btnOnline.addEventListener('click', () => {
    openOnlineModal();
  });

  btnUndo.addEventListener('click', () => {
    // In online mode, this button is "Xin hòa"
    if (settings.mode === 'online') {
      if (!online.isConnected() || getEffectiveStatus().over || drawOfferSent) return;
      drawOfferSent = true;
      online.send({ type: 'draw_offer' });
      updateActionButtons();
      showBanner('Đã gửi lời đề nghị hòa...', false, 2200);
      return;
    }

    if (aiThinking || engine.history.length === 0) return;
    selectedSq = null;
    legalTargets = [];
    hintMove = null;
    gameEndedOverride = null;
    gameOverModal.classList.add('hidden');

    if (settings.mode === 'ai') {
      engine.undo();
      if (engine.turn !== humanColor && engine.history.length > 0) {
        engine.undo();
      }
      if (clock.isEnabled()) {
        if (engine.history.length > 0) clock.start(engine.turn);
        else clock.stop();
      }
      if (engine.turn !== humanColor) {
        scheduleAIMove();
      }
    } else {
      engine.undo();
      if (settings.autoFlip) {
        flipped = engine.turn === 'b';
      }
      if (clock.isEnabled()) {
        if (engine.history.length > 0) clock.start(engine.turn);
        else clock.stop();
      }
    }

    saveState();
    renderAll();
  });

  btnHint.addEventListener('click', () => {
    // In online mode, this button is "Đầu hàng"
    if (settings.mode === 'online') {
      if (!online.isConnected() || getEffectiveStatus().over) return;
      showOfferBar('resign_confirm', 'Bạn chắc chắn muốn đầu hàng?', 'Đầu hàng', 'Hủy');
      return;
    }

    if (aiThinking || !isHumanTurn()) return;
    const best = window.ChessAI.getBestMove(engine, 'hard');
    if (!best) return;
    hintMove = { from: best.from, to: best.to };
    selectedSq = best.from;
    legalTargets = engine.getLegalMovesFrom(best.from.r, best.from.c);
    renderBoard();
    const fromAlg = window.ChessEngine.sqToAlgebraic(best.from.r, best.from.c);
    const toAlg = window.ChessEngine.sqToAlgebraic(best.to.r, best.to.c);
    showBanner(`Gợi ý: ${fromAlg} → ${toAlg}`, false, 2400);
  });

  // --- Offer / Confirm Inline Bar Handlers ---
  btnOfferAccept.addEventListener('click', () => {
    if (!pendingOffer) return;
    const type = pendingOffer.type;
    hideOfferBar();

    if (type === 'draw_in') {
      clock.stop();
      online.send({ type: 'draw_accept' });
      gameEndedOverride = { over: true, result: '1/2-1/2', winner: null, reason: 'draw-agreed' };
      window.ChessSound.playGameOver(false);
      renderAll();
      showGameOver(gameEndedOverride);
    } else if (type === 'rematch_in') {
      const swappedColor = humanColor === 'w' ? 'b' : 'w';
      online.send({ type: 'rematch_accept' });
      startOnlineMatch(swappedColor, clock.controlId, false);
    } else if (type === 'resign_confirm') {
      if (getEffectiveStatus().over) return;
      clock.stop();
      online.send({ type: 'resign', color: humanColor });
      const winner = humanColor === 'w' ? 'b' : 'w';
      gameEndedOverride = { over: true, result: winner === 'w' ? '1-0' : '0-1', winner, reason: 'resign' };
      window.ChessSound.playGameOver(false);
      renderAll();
      showGameOver(gameEndedOverride);
    }
  });

  btnOfferDecline.addEventListener('click', () => {
    if (!pendingOffer) return;
    const type = pendingOffer.type;
    hideOfferBar();
    if (type === 'draw_in') {
      online.send({ type: 'draw_decline' });
    } else if (type === 'rematch_in') {
      online.send({ type: 'rematch_decline' });
    }
  });

  // --- Settings Modal Logic ---
  let draftSettings = null;

  function syncSettingsModalUI() {
    document.querySelectorAll('#settingsModal .segmented').forEach(group => {
      const key = group.dataset.setting;
      group.querySelectorAll('.seg-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === draftSettings[key]);
      });
    });

    document.querySelectorAll('.theme-chip').forEach(chip => {
      chip.classList.toggle('active', chip.dataset.theme === draftSettings.theme);
    });

    aiSettingsSection.classList.toggle('hidden', draftSettings.mode !== 'ai');
    pvpSettingsSection.classList.toggle('hidden', draftSettings.mode !== 'pvp');
    onlineModeHintSection.classList.toggle('hidden', draftSettings.mode !== 'online');
    btnStartConfiguredGame.classList.toggle('hidden', draftSettings.mode === 'online');
    chkAutoFlip.checked = !!draftSettings.autoFlip;
    chkCoords.checked = !!draftSettings.showCoords;
  }

  function openSettingsModal() {
    draftSettings = { ...settings };
    syncSettingsModalUI();
    settingsModal.classList.remove('hidden');
  }

  function closeSettingsModal() {
    settingsModal.classList.add('hidden');
    if (draftSettings) {
      settings.theme = draftSettings.theme;
      settings.showCoords = draftSettings.showCoords;
      settings.autoFlip = draftSettings.autoFlip;
      applyThemeAndPrefs();
      saveState();
    }
  }

  document.querySelectorAll('#settingsModal .segmented .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.parentElement.dataset.setting;
      draftSettings[key] = btn.dataset.value;
      syncSettingsModalUI();
    });
  });

  document.querySelectorAll('.theme-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      draftSettings.theme = chip.dataset.theme;
      settings.theme = draftSettings.theme;
      applyThemeAndPrefs();
      syncSettingsModalUI();
    });
  });

  chkAutoFlip.addEventListener('change', () => {
    draftSettings.autoFlip = chkAutoFlip.checked;
  });

  chkCoords.addEventListener('change', () => {
    draftSettings.showCoords = chkCoords.checked;
    settings.showCoords = draftSettings.showCoords;
    applyThemeAndPrefs();
  });

  btnCloseSettings.addEventListener('click', closeSettingsModal);
  settingsModal.addEventListener('click', e => {
    if (e.target === settingsModal) closeSettingsModal();
  });

  btnOpenOnlineFromSettings.addEventListener('click', () => {
    settingsModal.classList.add('hidden');
    openOnlineModal('create');
  });

  btnStartConfiguredGame.addEventListener('click', () => {
    if (online.status !== 'idle') {
      online.disconnect();
    }
    settings = { ...settings, ...draftSettings };
    settingsModal.classList.add('hidden');
    startNewGame();
  });

  // --- Online Modal Logic ---
  function syncOnlineOptionsUI() {
    document.querySelectorAll('#onlineModal .segmented').forEach(group => {
      const key = group.dataset.onlineOpt;
      group.querySelectorAll('.seg-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === onlineConfig[key]);
      });
    });
    if (inputPlayerName && document.activeElement !== inputPlayerName) {
      inputPlayerName.value = onlineConfig.playerName || '';
    }
  }

  function selectOnlineTab(tab) {
    const isCreate = tab === 'create';
    tabCreateRoom.classList.toggle('active', isCreate);
    tabJoinRoom.classList.toggle('active', !isCreate);
    panelCreateRoom.classList.toggle('hidden', !isCreate);
    panelJoinRoom.classList.toggle('hidden', isCreate);
    showOnlineError('');
  }

  function openOnlineModal(defaultTab = 'create') {
    syncOnlineOptionsUI();
    if (online.status === 'idle') {
      onlineSetupView.classList.remove('hidden');
      onlineRoomView.classList.add('hidden');
      selectOnlineTab(defaultTab);
    } else {
      onlineSetupView.classList.add('hidden');
      onlineRoomView.classList.remove('hidden');
    }
    onlineModal.classList.remove('hidden');
  }

  document.querySelectorAll('#onlineModal .segmented .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.parentElement.dataset.onlineOpt;
      onlineConfig[key] = btn.dataset.value;
      syncOnlineOptionsUI();
      saveState();
    });
  });

  tabCreateRoom.addEventListener('click', () => selectOnlineTab('create'));
  tabJoinRoom.addEventListener('click', () => {
    selectOnlineTab('join');
    setTimeout(() => inputRoomCode.focus(), 60);
  });

  inputPlayerName.addEventListener('input', () => {
    onlineConfig.playerName = inputPlayerName.value.slice(0, 20);
    saveState();
  });

  inputRoomCode.addEventListener('input', () => {
    inputRoomCode.value = window.ChessOnline.normalizeRoomCode(inputRoomCode.value);
  });

  btnCreateRoom.addEventListener('click', () => {
    showOnlineError('');
    onlineConfig.playerName = inputPlayerName.value.trim().slice(0, 20);
    saveState();
    online.createRoom(onlineConfig.playerName || 'Chủ phòng');
  });

  btnJoinRoom.addEventListener('click', () => {
    showOnlineError('');
    onlineConfig.playerName = inputPlayerName.value.trim().slice(0, 20);
    saveState();
    online.joinRoom(inputRoomCode.value, onlineConfig.playerName || 'Khách');
  });

  inputRoomCode.addEventListener('keydown', e => {
    if (e.key === 'Enter') btnJoinRoom.click();
  });

  async function copyText(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showBanner(successMsg, false, 2000);
        return true;
      }
    } catch (_) {}
    // Fallback textarea copy for non-HTTPS LAN mobile browsers
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand('copy');
      showBanner(successMsg, false, 2000);
      return true;
    } catch (_) {
      return false;
    } finally {
      ta.remove();
    }
  }

  btnCopyCode.addEventListener('click', () => {
    if (!online.roomCode) return;
    copyText(online.roomCode, `Đã sao chép mã: ${online.roomCode}`);
  });

  btnShareLink.addEventListener('click', async () => {
    const url = online.getInviteUrl();
    if (!url) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Chơi Cờ Vua cùng mình!',
          text: `Vào phòng cờ vua mã ${online.roomCode}:`,
          url
        });
        return;
      } catch (_) {}
    }
    copyText(url, 'Đã sao chép link mời phòng!');
  });

  btnReturnToBoard.addEventListener('click', () => {
    onlineModal.classList.add('hidden');
  });

  btnLeaveRoom.addEventListener('click', () => {
    leaveOnlineRoom();
  });

  btnCloseOnline.addEventListener('click', () => {
    onlineModal.classList.add('hidden');
  });

  onlineModal.addEventListener('click', e => {
    if (e.target === onlineModal) onlineModal.classList.add('hidden');
  });

  // --- Game Over Modal Actions ---
  btnRematch.addEventListener('click', () => {
    if (settings.mode === 'online') {
      if (!online.isConnected()) {
        gameOverModal.classList.add('hidden');
        openOnlineModal();
        return;
      }
      if (rematchSent) return;
      rematchSent = true;
      btnRematch.disabled = true;
      btnRematch.textContent = 'Đang chờ đối thủ đồng ý...';
      online.send({ type: 'rematch_request' });
      return;
    }
    startNewGame();
  });

  btnReviewBoard.addEventListener('click', () => {
    gameOverModal.classList.add('hidden');
  });

  // --- Auto-join from ?room=XXXXXX invite link ---
  function checkInviteLink() {
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = window.ChessOnline.normalizeRoomCode(params.get('room'));
      if (roomParam.length >= 4) {
        inputRoomCode.value = roomParam;
        openOnlineModal('join');
        // Wait briefly for deferred PeerJS script if needed
        setTimeout(() => {
          online.joinRoom(roomParam, onlineConfig.playerName || 'Khách');
        }, 120);
      }
    } catch (_) {}
  }

  // --- Bootstrap ---
  const restored = loadState();
  if (!restored) {
    clock.configure(settings.timeControl);
  }
  applyThemeAndPrefs();
  renderAll();

  if (restored && settings.mode === 'ai' && !engine.getGameStatus().over && engine.turn !== humanColor) {
    scheduleAIMove();
  }

  checkInviteLink();
})();
