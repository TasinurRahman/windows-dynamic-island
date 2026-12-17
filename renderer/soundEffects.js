/**
 * Subtle WebAudio chimes inspired by minimal hardware feedback.
 * Never plays if soundEffects is disabled in settings.
 */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  setEnabled(val) {
    this.enabled = !!val;
  }

  _ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone(freq, duration, gainVal = 0.045, type = "sine", delay = 0) {
    if (!this.enabled) return;
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playExpand() {
    this._tone(520, 0.09, 0.03, "sine", 0);
    this._tone(740, 0.11, 0.025, "sine", 0.04);
  }

  playNotification() {
    this._tone(660, 0.12, 0.04, "sine", 0);
    this._tone(880, 0.16, 0.035, "sine", 0.07);
  }

  playCharging() {
    this._tone(587.33, 0.11, 0.04, "triangle", 0);
    this._tone(880, 0.18, 0.04, "triangle", 0.08);
  }

  playComplete() {
    this._tone(523.25, 0.1, 0.04, "sine", 0);
    this._tone(659.25, 0.1, 0.04, "sine", 0.08);
    this._tone(1046.5, 0.22, 0.045, "sine", 0.16);
  }
}

window.soundFX = new SoundEngine();
