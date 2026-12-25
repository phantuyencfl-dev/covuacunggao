/**
 * Synthesized Web Audio API Chess Sound Effects
 * Zero external files needed; automatically unlocks on mobile touch.
 */
(function (root) {
  'use strict';

  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    _ensureCtx() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _tone(freq, duration, type = 'sine', volume = 0.12, delay = 0, freqEnd = null) {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playMove() {
      // Soft wooden tap
      this._tone(190, 0.075, 'triangle', 0.16, 0, 110);
    }

    playCapture() {
      // Crisp double impact
      this._tone(240, 0.06, 'sawtooth', 0.11, 0, 95);
      this._tone(145, 0.09, 'triangle', 0.18, 0.02, 75);
    }

    playCastle() {
      this._tone(190, 0.07, 'triangle', 0.14, 0, 115);
      this._tone(220, 0.075, 'triangle', 0.15, 0.09, 130);
    }

    playCheck() {
      this._tone(520, 0.11, 'sine', 0.14, 0, 440);
      this._tone(660, 0.14, 'sine', 0.12, 0.08, 580);
    }

    playPromote() {
      this._tone(440, 0.1, 'triangle', 0.13, 0);
      this._tone(554, 0.1, 'triangle', 0.13, 0.07);
      this._tone(659, 0.16, 'triangle', 0.14, 0.14);
    }

    playGameOver(isWin) {
      if (isWin) {
        this._tone(523.25, 0.14, 'triangle', 0.14, 0);
        this._tone(659.25, 0.14, 'triangle', 0.14, 0.11);
        this._tone(783.99, 0.25, 'triangle', 0.16, 0.22);
      } else {
        this._tone(392, 0.16, 'triangle', 0.13, 0);
        this._tone(349.23, 0.16, 'triangle', 0.13, 0.14);
        this._tone(293.66, 0.28, 'triangle', 0.14, 0.28);
      }
    }

    playLowTime() {
      this._tone(880, 0.08, 'sine', 0.11, 0, 740);
      this._tone(880, 0.08, 'sine', 0.11, 0.11, 740);
    }

    playConnect() {
      this._tone(523.25, 0.09, 'sine', 0.11, 0);
      this._tone(698.46, 0.13, 'sine', 0.12, 0.08);
    }
  }

  root.ChessSound = new SoundFX();
})(typeof self !== 'undefined' ? self : this);
