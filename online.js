/**
 * Online 2-Device Multiplayer over WebRTC (PeerJS)
 * Serverless P2P rooms using short 6-char room codes + invite links.
 * Works on static hosting (GitHub Pages, Netlify, Cloudflare Pages) and LAN/4G/5G.
 */
(function (root) {
  'use strict';

  const PEER_PREFIX = 'covua-mobile-v1-';
  const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const PEERJS_CDNS = [
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'
  ];
  const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  };

  let peerLoadPromise = null;

  function loadScript(src, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        s.remove();
        reject(new Error('timeout'));
      }, timeoutMs);

      s.src = src;
      s.async = true;
      s.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (typeof root.Peer === 'function') resolve();
        else reject(new Error('Peer missing'));
      };
      s.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        s.remove();
        reject(new Error('load error'));
      };
      document.head.appendChild(s);
    });
  }

  function ensurePeerJS() {
    if (typeof root.Peer === 'function') return Promise.resolve();
    if (peerLoadPromise) return peerLoadPromise;

    peerLoadPromise = (async () => {
      for (const url of PEERJS_CDNS) {
        try {
          await loadScript(url);
          return;
        } catch (_) {}
      }
      peerLoadPromise = null;
      throw new Error('offline');
    })();

    return peerLoadPromise;
  }

  function generateRoomCode(len = 6) {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    return out;
  }

  function normalizeRoomCode(raw) {
    return String(raw || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
  }

  class OnlineManager {
    constructor(handlers = {}) {
      this.onStatus = handlers.onStatus || (() => {});
      this.onMessage = handlers.onMessage || (() => {});
      this.onError = handlers.onError || (() => {});

      this.peer = null;
      this.conn = null;
      this.role = null;      // 'host' | 'guest' | null
      this.roomCode = null;
      this.status = 'idle';  // 'idle' | 'creating' | 'waiting' | 'connecting' | 'connected' | 'disconnected'
      this.heartbeatTimer = null;
      this.connectTimeout = null;
    }

    isSupported() {
      return typeof root.Peer === 'function';
    }

    isConnected() {
      return this.status === 'connected' && this.conn && this.conn.open;
    }

    _setStatus(status, detail = '') {
      this.status = status;
      this.onStatus({
        status,
        role: this.role,
        roomCode: this.roomCode,
        detail
      });
    }

    _clearTimers() {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (this.connectTimeout) {
        clearTimeout(this.connectTimeout);
        this.connectTimeout = null;
      }
    }

    disconnect(silent = false) {
      this._clearTimers();
      if (this.conn) {
        try { this.conn.close(); } catch (_) {}
        this.conn = null;
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }
      this.role = null;
      this.roomCode = null;
      if (!silent) {
        this._setStatus('idle', '');
      } else {
        this.status = 'idle';
      }
    }

    async createRoom(retryCount = 0) {
      this.disconnect(true);
      this.role = 'host';
      this.roomCode = generateRoomCode(6);
      this._setStatus('creating', 'Đang khởi tạo phòng online...');

      try {
        await ensurePeerJS();
      } catch (_) {
        this.disconnect(true);
        this._setStatus('idle', '');
        this.onError('Cần kết nối Internet để tạo phòng chơi Online 2 máy.');
        return;
      }

      if (this.role !== 'host') return;
      const peerId = PEER_PREFIX + this.roomCode;
      const peer = new root.Peer(peerId, {
        debug: 0,
        config: ICE_CONFIG
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.peer !== peer) return;
        this._setStatus('waiting', 'Đang chờ đối thủ vào phòng...');
      });

      peer.on('connection', conn => {
        if (this.peer !== peer) return;
        // Reject extra connections if already connected
        if (this.conn && this.conn.open) {
          conn.on('open', () => {
            conn.send({ type: 'room_full' });
            setTimeout(() => conn.close(), 150);
          });
          return;
        }
        this._bindConnection(conn);
      });

      peer.on('error', err => {
        if (this.peer !== peer) return;
        if (err && err.type === 'unavailable-id' && retryCount < 3) {
          this.createRoom(retryCount + 1);
          return;
        }
        this._handlePeerError(err);
      });

      peer.on('disconnected', () => {
        if (this.peer !== peer) return;
        if (!this.isConnected()) {
          this._setStatus('disconnected', 'Mất kết nối tới máy chủ tạo phòng.');
        }
      });
    }

    async joinRoom(rawCode) {
      const code = normalizeRoomCode(rawCode);
      if (code.length < 4) {
        this.onError('Mã phòng không hợp lệ. Vui lòng nhập đúng mã 6 ký tự.');
        return;
      }

      this.disconnect(true);
      this.role = 'guest';
      this.roomCode = code;
      this._setStatus('connecting', `Đang kết nối tới phòng ${code}...`);

      try {
        await ensurePeerJS();
      } catch (_) {
        this.disconnect(true);
        this._setStatus('idle', '');
        this.onError('Cần kết nối Internet để vào phòng chơi Online 2 máy.');
        return;
      }

      if (this.role !== 'guest') return;
      const peer = new root.Peer({
        debug: 0,
        config: ICE_CONFIG
      });
      this.peer = peer;

      this.connectTimeout = setTimeout(() => {
        if (this.status === 'connecting') {
          this.disconnect(true);
          this._setStatus('disconnected', 'Kết nối quá thời gian. Kiểm tra lại mã phòng hoặc mạng.');
          this.onError('Không tìm thấy phòng hoặc kết nối quá thời gian (15 giây).');
        }
      }, 15000);

      peer.on('open', () => {
        if (this.peer !== peer) return;
        const conn = peer.connect(PEER_PREFIX + code, {
          reliable: true,
          serialization: 'json'
        });
        this._bindConnection(conn);
      });

      peer.on('error', err => {
        if (this.peer !== peer) return;
        this._handlePeerError(err);
      });
    }

    _bindConnection(conn) {
      this.conn = conn;

      conn.on('open', () => {
        if (this.conn !== conn) return;
        this._clearTimers();
        this._setStatus('connected', 'Đã kết nối với đối thủ!');
        this.heartbeatTimer = setInterval(() => {
          if (this.isConnected()) {
            this.send({ type: 'ping', t: Date.now() });
          }
        }, 6000);
      });

      conn.on('data', data => {
        if (this.conn !== conn || !data || typeof data !== 'object') return;
        if (data.type === 'ping') {
          this.send({ type: 'pong', t: data.t });
          return;
        }
        if (data.type === 'pong') return;
        if (data.type === 'room_full') {
          this.disconnect(true);
          this._setStatus('idle', '');
          this.onError('Phòng này đã đủ 2 người chơi.');
          return;
        }
        this.onMessage(data);
      });

      conn.on('close', () => {
        if (this.conn !== conn) return;
        this._clearTimers();
        this.conn = null;
        this._setStatus('disconnected', 'Đối thủ đã rời phòng hoặc mất kết nối.');
      });

      conn.on('error', () => {
        if (this.conn !== conn) return;
        this._clearTimers();
        this._setStatus('disconnected', 'Lỗi kết nối với đối thủ.');
      });
    }

    _handlePeerError(err) {
      this._clearTimers();
      let msg = 'Không thể kết nối máy chủ online. Vui lòng thử lại.';
      if (err && err.type === 'peer-unavailable') {
        msg = `Không tìm thấy phòng "${this.roomCode}". Hãy kiểm tra lại mã phòng.`;
      } else if (err && err.type === 'network') {
        msg = 'Mất kết nối mạng. Vui lòng kiểm tra Wi-Fi / 4G.';
      } else if (err && err.type === 'server-error') {
        msg = 'Máy chủ ghép phòng tạm thời bận. Vui lòng thử lại sau vài giây.';
      }
      this._setStatus('disconnected', msg);
      this.onError(msg);
    }

    send(payload) {
      if (!this.isConnected()) return false;
      try {
        this.conn.send(payload);
        return true;
      } catch (_) {
        return false;
      }
    }

    getInviteUrl() {
      if (!this.roomCode) return '';
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('room', this.roomCode);
        return url.toString();
      } catch (_) {
        return `?room=${this.roomCode}`;
      }
    }
  }

  OnlineManager.normalizeRoomCode = normalizeRoomCode;
  root.ChessOnline = OnlineManager;
})(typeof self !== 'undefined' ? self : this);
