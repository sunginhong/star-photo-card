// 효과음. 음원 파일 없이 Web Audio 로 합성한다.
// 브라우저 정책상 사용자의 첫 입력(누르기) 이후에만 소리가 난다.

export class Sfx {
  constructor() { this.ctx = null; this.muted = false; }

  ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = (this.ctx = new Ctx());

      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(ctx.destination);

      // 찢는 소리: 계속 도는 잡음을 찢는 속도로 열고 닫는다
      const src = ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1600;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 4200; bp.Q.value = 0.6;
      this.tearGain = ctx.createGain(); this.tearGain.gain.value = 0;
      src.connect(hp).connect(bp).connect(this.tearGain).connect(this.master);
      src.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** level 0..1 (찢는 속도). 매 프레임 호출 */
  setTear(level) {
    if (!this.ctx) return;
    const crackle = 0.35 + 0.65 * Math.random(); // 비닐 특유의 바스락거림
    const v = this.muted ? 0 : Math.min(1, level) * crackle * 0.55;
    this.tearGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.012);
  }

  burst({ dur = 0.25, from = 6000, to = 900, gain = 0.5 } = {}) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  /** 뿅! 팩이 튀어 오르는 소리: 짧게 치솟는 음 + 옅은 바람 소리 */
  pop() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(1250, t + 0.13);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.26);
    this.burst({ dur: 0.22, from: 900, to: 3600, gain: 0.1 });
  }

  /** 찢는 틈의 빛이 금빛으로 물드는 순간: 높은 음 두 개가 짧게 반짝인다 */
  shimmer() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [1568, 2349.3].forEach((freq, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
      const g = ctx.createGain(); const st = t + i * 0.07;
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.12, st + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.7);
      o.connect(g).connect(this.master);
      o.start(st); o.stop(st + 0.75);
    });
  }

  /** 마지막에 조각이 떨어져 나가는 소리 */
  rip() { this.burst({ dur: 0.18, from: 7000, to: 1500, gain: 0.6 }); }

  /** 짠! 솟아오르는 소리 + 반짝이는 화음 */
  reveal() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.burst({ dur: 0.45, from: 500, to: 7000, gain: 0.25 });
    [659.25, 830.61, 987.77, 1318.5, 1661.2].forEach((freq, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
      const g = ctx.createGain(); const st = t + 0.02 + i * 0.055;
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.16, st + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, st + 1.3);
      o.connect(g).connect(this.master);
      o.start(st); o.stop(st + 1.4);
    });
  }
}
