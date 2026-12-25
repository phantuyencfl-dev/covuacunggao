/**
 * Competition Chess Clock
 * Supports standard presets (Bullet, Blitz, Rapid, Unlimited),
 * Fischer increment, sub-second display under 20s, low-time warning,
 * and accurate elapsed-time tracking resilient to mobile tab throttling.
 */
(function (root) {
  'use strict';

  const TIME_CONTROLS = {
    none:    { id: 'none',    label: 'Không giới hạn', short: '∞',     baseMs: 0,           incMs: 0     },
    '1+0':   { id: '1+0',     label: 'Siêu chớp 1+0',  short: '1+0',   baseMs: 60 * 1000,   incMs: 0     },
    '3+2':   { id: '3+2',     label: 'Cờ chớp 3+2',    short: '3+2',   baseMs: 180 * 1000,  incMs: 2000  },
    '5+0':   { id: '5+0',     label: 'Cờ chớp 5+0',    short: '5+0',   baseMs: 300 * 1000,  incMs: 0     },
    '10+0':  { id: '10+0',    label: 'Cờ nhanh 10+0',  short: '10+0',  baseMs: 600 * 1000,  incMs: 0     },
    '15+10': { id: '15+10',   label: 'Tiêu chuẩn 15+10', short: '15+10', baseMs: 900 * 1000, incMs: 10000 }
  };

  function formatTime(ms) {
    const clamped = Math.max(0, Math.ceil(ms));
    if (clamped < 20000) {
      const totalTenths = Math.floor(Math.max(0, ms) / 100);
      const secs = Math.floor(totalTenths / 10);
      const tenths = totalTenths % 10;
      const mins = Math.floor(secs / 60);
      const remSecs = secs % 60;
      return `${mins}:${String(remSecs).padStart(2, '0')}.${tenths}`;
    }
    const totalSecs = Math.ceil(clamped / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  class ChessClock {
    constructor(callbacks = {}) {
      this.onTick = callbacks.onTick || (() => {});
      this.onTimeout = callbacks.onTimeout || (() => {});
      this.onLowTime = callbacks.onLowTime || (() => {});

      this.controlId = '10+0';
      this.baseMs = TIME_CONTROLS['10+0'].baseMs;
      this.incMs = TIME_CONTROLS['10+0'].incMs;
      this.remaining = { w: this.baseMs, b: this.baseMs };
      this.activeColor = null; // 'w' | 'b' | null
      this.running = false;
      this.lastStamp = 0;
      this.timerId = null;
      this.lowTimeAlerted = { w: false, b: false };
    }

    isEnabled() {
      return this.controlId !== 'none' && this.baseMs > 0;
    }

    configure(controlId, customRemaining = null) {
      this.stop();
      const preset = TIME_CONTROLS[controlId] || TIME_CONTROLS.none;
      this.controlId = preset.id;
      this.baseMs = preset.baseMs;
      this.incMs = preset.incMs;
      if (customRemaining && typeof customRemaining.w === 'number' && typeof customRemaining.b === 'number') {
        this.remaining = { w: Math.max(0, customRemaining.w), b: Math.max(0, customRemaining.b) };
      } else {
        this.remaining = { w: this.baseMs, b: this.baseMs };
      }
      this.lowTimeAlerted = {
        w: this.remaining.w <= 10000,
        b: this.remaining.b <= 10000
      };
      this.onTick(this.getSnapshot());
    }

    start(color) {
      if (!this.isEnabled()) return;
      this.activeColor = color;
      this.running = true;
      this.lastStamp = Date.now();
      if (!this.timerId) {
        this.timerId = setInterval(() => this._tick(), 100);
      }
      this.onTick(this.getSnapshot());
    }

    stop() {
      this._flushElapsed();
      this.running = false;
      this.activeColor = null;
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      this.onTick(this.getSnapshot());
    }

    pause() {
      if (!this.running) return;
      this._flushElapsed();
      this.running = false;
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      this.onTick(this.getSnapshot());
    }

    /**
     * Call immediately after `movedColor` completes a move.
     * Deducts elapsed time, applies increment if clock was running, and starts opponent's clock.
     */
    onMoveCompleted(movedColor, shouldStartNext = true) {
      if (!this.isEnabled()) return;
      const wasRunning = this.running && this.activeColor === movedColor;
      this._flushElapsed();

      if (wasRunning && this.incMs > 0 && this.remaining[movedColor] > 0) {
        this.remaining[movedColor] += this.incMs;
        if (this.remaining[movedColor] > 10000) {
          this.lowTimeAlerted[movedColor] = false;
        }
      }

      if (shouldStartNext) {
        const nextColor = movedColor === 'w' ? 'b' : 'w';
        this.start(nextColor);
      } else {
        this.stop();
      }
    }

    sync(clocks, activeColor, shouldRun) {
      if (!this.isEnabled()) return;
      if (clocks && typeof clocks.w === 'number' && typeof clocks.b === 'number') {
        this.remaining.w = Math.max(0, clocks.w);
        this.remaining.b = Math.max(0, clocks.b);
      }
      this.lastStamp = Date.now();
      if (shouldRun && activeColor) {
        this.start(activeColor);
      } else {
        this.stop();
      }
    }

    _flushElapsed() {
      if (!this.running || !this.activeColor) return;
      const now = Date.now();
      const delta = Math.max(0, now - this.lastStamp);
      this.lastStamp = now;
      this.remaining[this.activeColor] = Math.max(0, this.remaining[this.activeColor] - delta);
    }

    _tick() {
      if (!this.running || !this.activeColor) return;
      this._flushElapsed();
      const c = this.activeColor;
      const rem = this.remaining[c];

      if (rem > 0 && rem <= 10000 && !this.lowTimeAlerted[c]) {
        this.lowTimeAlerted[c] = true;
        this.onLowTime(c);
      }

      this.onTick(this.getSnapshot());

      if (rem <= 0) {
        const flagged = c;
        this.stop();
        this.onTimeout(flagged);
      }
    }

    getSnapshot() {
      const w = this.running && this.activeColor === 'w'
        ? Math.max(0, this.remaining.w - Math.max(0, Date.now() - this.lastStamp))
        : this.remaining.w;
      const b = this.running && this.activeColor === 'b'
        ? Math.max(0, this.remaining.b - Math.max(0, Date.now() - this.lastStamp))
        : this.remaining.b;

      return {
        enabled: this.isEnabled(),
        controlId: this.controlId,
        w,
        b,
        activeColor: this.running ? this.activeColor : null,
        running: this.running
      };
    }
  }

  ChessClock.TIME_CONTROLS = TIME_CONTROLS;
  ChessClock.formatTime = formatTime;

  root.ChessClock = ChessClock;
})(typeof self !== 'undefined' ? self : this);
