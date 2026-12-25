/**
 * Online 2-Device Multiplayer Engine
 * Primary transport: MQTT over Secure WebSocket (WSS) — works across 4G/5G CGNAT & Wi-Fi,
 * connects in <500ms, and auto-reconnects when mobile browsers sleep.
 * Automatic fallback: PeerJS WebRTC (port 443) if WSS broker port is blocked.
 * Room code prefix guarantees Host & Guest always match transport:
 *   - 'M' + 5 chars => MQTT WSS
 *   - 'P' + 5 chars => PeerJS WebRTC
 */
(function (root) {
  'use strict';

  const ROOM_TOPIC_PREFIX = 'covuacunggao/v2/room/';
  const PEER_PREFIX = 'covuacunggao-v2-';
  const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  const MQTT_CDNS = [
    'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js',
    'https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js'
  ];
  const PEERJS_CDNS = [
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'
  ];

  const MQTT_BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
  const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  };

  const scriptPromises = {};

  function loadScript(src, globalCheck, timeoutMs = 8000) {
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
        if (globalCheck()) resolve();
        else reject(new Error('global missing'));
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

  function ensureLib(key, urls, globalCheck) {
    if (globalCheck()) return Promise.resolve();
    if (scriptPromises[key]) return scriptPromises[key];

    scriptPromises[key] = (async () => {
      for (const url of urls) {
        try {
          await loadScript(url, globalCheck);
          return;
        } catch (_) {}
      }
      scriptPromises[key] = null;
      throw new Error('offline');
    })();

    return scriptPromises[key];
  }

  function randomChars(len) {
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

      this.clientId = 'u_' + randomChars(8);
      this.transport = null; // 'mqtt' | 'peer' | null
      this.mqttClient = null;
      this.peer = null;
      this.conn = null;
      this.role = null;      // 'host' | 'guest' | null
      this.roomCode = null;
      this.peerClientId = null;
      this.status = 'idle';  // 'idle' | 'creating' | 'waiting' | 'connecting' | 'connected' | 'disconnected'
      this.heartbeatTimer = null;
      this.connectTimeout = null;
      this.joinRetryTimer = null;
      this.lastPeerSeen = 0;
      this.localName = 'Người chơi';
    }

    isConnected() {
      if (this.status !== 'connected') return false;
      if (this.transport === 'mqtt') {
        return !!(this.mqttClient && this.mqttClient.connected);
      }
      if (this.transport === 'peer') {
        return !!(this.conn && this.conn.open);
      }
      return false;
    }

    _setStatus(status, detail = '') {
      this.status = status;
      this.onStatus({
        status,
        role: this.role,
        roomCode: this.roomCode,
        transport: this.transport,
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
      if (this.joinRetryTimer) {
        clearInterval(this.joinRetryTimer);
        this.joinRetryTimer = null;
      }
    }

    disconnect(silent = false) {
      if (this.isConnected()) {
        this._rawSend({ type: 'leave' });
      }
      this._clearTimers();

      if (this.mqttClient) {
        try { this.mqttClient.end(true); } catch (_) {}
        this.mqttClient = null;
      }
      if (this.conn) {
        try { this.conn.close(); } catch (_) {}
        this.conn = null;
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
        this.peer = null;
      }

      this.transport = null;
      this.role = null;
      this.roomCode = null;
      this.peerClientId = null;
      this.lastPeerSeen = 0;

      if (!silent) {
        this._setStatus('idle', '');
      } else {
        this.status = 'idle';
      }
    }

    async createRoom(playerName) {
      if (playerName) this.localName = playerName;
      this.disconnect(true);
      this.role = 'host';
      this.roomCode = 'M' + randomChars(5);
      this._setStatus('creating', 'Đang mở phòng online...');

      // Try fast WSS MQTT first (best for mobile 4G/5G)
      const mqttOk = await this._startMqttHost();
      if (mqttOk || this.role !== 'host') return;

      // Automatic fallback to PeerJS (port 443)
      this.roomCode = 'P' + randomChars(5);
      this._setStatus('creating', 'Đang chuyển sang máy chủ dự phòng...');
      await this._startPeerHost(0);
    }

    async joinRoom(rawCode, playerName) {
      if (playerName) this.localName = playerName;
      const code = normalizeRoomCode(rawCode);
      if (code.length < 4) {
        this.onError('Mã phòng không hợp lệ. Vui lòng nhập đúng mã 6 ký tự.');
        return;
      }

      this.disconnect(true);
      this.role = 'guest';
      this.roomCode = code;
      this._setStatus('connecting', `Đang kết nối vào phòng ${code}...`);

      if (code.startsWith('P')) {
        await this._startPeerGuest(code);
      } else {
        await this._startMqttGuest(code);
      }
    }

    // ========================
    // MQTT over WSS Transport
    // ========================
    _connectMqttBroker() {
      return new Promise(async (resolve, reject) => {
        try {
          await ensureLib('mqtt', MQTT_CDNS, () => typeof root.mqtt !== 'undefined' && typeof root.mqtt.connect === 'function');
        } catch (err) {
          reject(err);
          return;
        }

        let settled = false;
        const client = root.mqtt.connect(MQTT_BROKER_URL, {
          clientId: 'covua_' + this.clientId + '_' + Math.floor(Math.random() * 9999),
          clean: true,
          connectTimeout: 7000,
          reconnectPeriod: 2500,
          keepalive: 25
        });

        const failTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { client.end(true); } catch (_) {}
          reject(new Error('mqtt timeout'));
        }, 8000);

        client.on('connect', () => {
          if (!settled) {
            settled = true;
            clearTimeout(failTimer);
            resolve(client);
          } else if (this.mqttClient === client && this.roomCode) {
            // Re-subscribe after brief mobile sleep/reconnect
            client.subscribe(ROOM_TOPIC_PREFIX + this.roomCode, { qos: 1 });
            if (this.role === 'guest' && this.status === 'connected') {
              this._rawSend({ type: 'rejoin_sync', name: this.localName });
            }
          }
        });

        client.on('error', () => {
          if (!settled) {
            settled = true;
            clearTimeout(failTimer);
            try { client.end(true); } catch (_) {}
            reject(new Error('mqtt error'));
          }
        });
      });
    }

    async _startMqttHost() {
      let client;
      try {
        client = await this._connectMqttBroker();
      } catch (_) {
        return false;
      }

      if (this.role !== 'host') {
        try { client.end(true); } catch (_) {}
        return true;
      }

      this.transport = 'mqtt';
      this.mqttClient = client;
      const topic = ROOM_TOPIC_PREFIX + this.roomCode;

      client.subscribe(topic, { qos: 1 }, err => {
        if (this.mqttClient !== client) return;
        if (err) {
          this.disconnect(true);
          this._setStatus('disconnected', 'Không thể mở kênh phòng.');
          this.onError('Không thể tạo phòng lúc này. Vui lòng thử lại.');
          return;
        }
        this._setStatus('waiting', 'Phòng đã sẵn sàng! Gửi mã hoặc link cho người chơi thứ 2.');
      });

      this._bindMqttEvents(client);
      return true;
    }

    async _startMqttGuest(code) {
      let client;
      try {
        client = await this._connectMqttBroker();
      } catch (_) {
        this.disconnect(true);
        this._setStatus('disconnected', 'Không thể kết nối máy chủ online.');
        this.onError('Không thể kết nối máy chủ online. Hãy kiểm tra Wi-Fi / 4G rồi thử lại.');
        return;
      }

      if (this.role !== 'guest') {
        try { client.end(true); } catch (_) {}
        return;
      }

      this.transport = 'mqtt';
      this.mqttClient = client;
      const topic = ROOM_TOPIC_PREFIX + code;

      this._bindMqttEvents(client);

      client.subscribe(topic, { qos: 1 }, err => {
        if (this.mqttClient !== client) return;
        if (err) {
          this.disconnect(true);
          this._setStatus('disconnected', 'Lỗi đăng ký phòng.');
          this.onError('Không thể vào phòng này. Vui lòng thử lại.');
          return;
        }

        // Send join request immediately and retry every 2s until Host answers
        const sendJoin = () => {
          if (this.mqttClient === client && this.status === 'connecting') {
            this._rawSend({ type: 'join_req', name: this.localName });
          }
        };
        sendJoin();
        this.joinRetryTimer = setInterval(sendJoin, 2000);

        this.connectTimeout = setTimeout(() => {
          if (this.status === 'connecting') {
            this.disconnect(true);
            this._setStatus('disconnected', 'Không thấy phản hồi từ chủ phòng.');
            this.onError(`Không tìm thấy phòng "${code}" hoặc chủ phòng đã thoát. Hãy kiểm tra lại mã phòng.`);
          }
        }, 12000);
      });
    }

    _bindMqttEvents(client) {
      client.on('message', (_topic, payload) => {
        if (this.mqttClient !== client) return;
        let msg;
        try {
          msg = JSON.parse(payload.toString());
        } catch (_) {
          return;
        }
        if (!msg || typeof msg !== 'object' || msg.sender === this.clientId) return;

        // Host receives guest join request
        if (this.role === 'host' && msg.type === 'join_req') {
          if (this.peerClientId && this.peerClientId !== msg.sender && Date.now() - this.lastPeerSeen < 20000) {
            this._rawSend({ type: 'room_full', target: msg.sender });
            return;
          }
          this.peerClientId = msg.sender;
          this.lastPeerSeen = Date.now();
          this._startHeartbeat();
          if (this.status !== 'connected') {
            this._setStatus('connected', 'Đã kết nối với đối thủ!');
          }
          this.onMessage({ type: 'peer_joined', name: msg.name || 'Đối thủ' });
          return;
        }

        // Host receives rejoin sync request from existing guest
        if (this.role === 'host' && msg.type === 'rejoin_sync' && msg.sender === this.peerClientId) {
          this.lastPeerSeen = Date.now();
          this.onMessage({ type: 'peer_rejoin', name: msg.name || 'Đối thủ' });
          return;
        }

        // Guest checks if room is full
        if (msg.type === 'room_full' && (!msg.target || msg.target === this.clientId)) {
          this.disconnect(true);
          this._setStatus('idle', '');
          this.onError('Phòng này đã đủ 2 người chơi.');
          return;
        }

        // Guest receives game_start from host -> connection established!
        if (this.role === 'guest' && msg.type === 'game_start') {
          this._clearTimers();
          this.peerClientId = msg.sender;
          this.lastPeerSeen = Date.now();
          this._startHeartbeat();
          if (this.status !== 'connected') {
            this._setStatus('connected', 'Đã kết nối với chủ phòng!');
          }
          this.onMessage(msg);
          return;
        }

        // Ignore messages from third parties once paired
        if (this.peerClientId && msg.sender !== this.peerClientId) return;

        this.lastPeerSeen = Date.now();
        if (msg.type === 'ping') {
          this._rawSend({ type: 'pong', t: msg.t });
          return;
        }
        if (msg.type === 'pong') return;
        if (msg.type === 'leave') {
          this._clearTimers();
          this.peerClientId = null;
          this._setStatus('disconnected', 'Đối thủ đã rời phòng.');
          return;
        }

        this.onMessage(msg);
      });
    }

    _startHeartbeat() {
      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = setInterval(() => {
        if (this.isConnected()) {
          this._rawSend({ type: 'ping', t: Date.now() });
        }
      }, 6000);
    }

    // ========================
    // PeerJS Fallback Transport
    // ========================
    async _startPeerHost(retryCount = 0) {
      try {
        await ensureLib('peer', PEERJS_CDNS, () => typeof root.Peer === 'function');
      } catch (_) {
        this.disconnect(true);
        this._setStatus('idle', '');
        this.onError('Cần kết nối Internet để chơi Online 2 máy.');
        return;
      }

      if (this.role !== 'host') return;
      this.transport = 'peer';
      const peer = new root.Peer(PEER_PREFIX + this.roomCode, {
        debug: 0,
        config: ICE_CONFIG
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.peer !== peer) return;
        this._setStatus('waiting', 'Phòng đã sẵn sàng! Gửi mã hoặc link cho người chơi thứ 2.');
      });

      peer.on('connection', conn => {
        if (this.peer !== peer) return;
        if (this.conn && this.conn.open) {
          conn.on('open', () => {
            conn.send({ type: 'room_full' });
            setTimeout(() => conn.close(), 150);
          });
          return;
        }
        this._bindPeerConn(conn);
      });

      peer.on('error', err => {
        if (this.peer !== peer) return;
        if (err && err.type === 'unavailable-id' && retryCount < 3) {
          this.roomCode = 'P' + randomChars(5);
          this._startPeerHost(retryCount + 1);
          return;
        }
        this._handlePeerError(err);
      });
    }

    async _startPeerGuest(code) {
      try {
        await ensureLib('peer', PEERJS_CDNS, () => typeof root.Peer === 'function');
      } catch (_) {
        this.disconnect(true);
        this._setStatus('idle', '');
        this.onError('Cần kết nối Internet để chơi Online 2 máy.');
        return;
      }

      if (this.role !== 'guest') return;
      this.transport = 'peer';
      const peer = new root.Peer({ debug: 0, config: ICE_CONFIG });
      this.peer = peer;

      this.connectTimeout = setTimeout(() => {
        if (this.status === 'connecting') {
          this.disconnect(true);
          this._setStatus('disconnected', 'Kết nối quá thời gian.');
          this.onError(`Không tìm thấy phòng "${code}" hoặc kết nối quá thời gian.`);
        }
      }, 15000);

      peer.on('open', () => {
        if (this.peer !== peer) return;
        const conn = peer.connect(PEER_PREFIX + code, {
          reliable: true,
          serialization: 'json'
        });
        this._bindPeerConn(conn);
      });

      peer.on('error', err => {
        if (this.peer !== peer) return;
        this._handlePeerError(err);
      });
    }

    _bindPeerConn(conn) {
      this.conn = conn;
      conn.on('open', () => {
        if (this.conn !== conn) return;
        this._clearTimers();
        this._setStatus('connected', 'Đã kết nối với đối thủ!');
        this._startHeartbeat();
        if (this.role === 'guest') {
          this._rawSend({ type: 'peer_joined', name: this.localName });
        }
      });

      conn.on('data', data => {
        if (this.conn !== conn || !data || typeof data !== 'object') return;
        if (data.type === 'ping') {
          this._rawSend({ type: 'pong', t: data.t });
          return;
        }
        if (data.type === 'pong') return;
        if (data.type === 'room_full') {
          this.disconnect(true);
          this._setStatus('idle', '');
          this.onError('Phòng này đã đủ 2 người chơi.');
          return;
        }
        if (data.type === 'leave') {
          this._clearTimers();
          this.conn = null;
          this._setStatus('disconnected', 'Đối thủ đã rời phòng.');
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
      }
      this._setStatus('disconnected', msg);
      this.onError(msg);
    }

    _rawSend(payload) {
      const packet = { ...payload, sender: this.clientId };
      if (this.transport === 'mqtt') {
        if (!this.mqttClient || !this.mqttClient.connected || !this.roomCode) return false;
        try {
          this.mqttClient.publish(ROOM_TOPIC_PREFIX + this.roomCode, JSON.stringify(packet), { qos: 1 });
          return true;
        } catch (_) {
          return false;
        }
      }
      if (this.transport === 'peer') {
        if (!this.conn || !this.conn.open) return false;
        try {
          this.conn.send(packet);
          return true;
        } catch (_) {
          return false;
        }
      }
      return false;
    }

    send(payload) {
      if (!this.isConnected()) return false;
      return this._rawSend(payload);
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
