// 찢는 경로. 팩 평면(cm) 위에서 손가락을 따라가는 꺾은선을 관리한다.
// 화면·셰이더와 무관한 순수 계산만 둔다.

const SPACING = 0.25;         // 경로 점 간격
const STEP = 0.12;            // 한 번에 나아가는 거리
const MAX_TURN_PER_CM = 1.8;  // 방향을 꺾을 수 있는 한계(rad/cm). 은박이 버티는 느낌을 준다
const PIVOT_PULL = 0.9;       // 찢던 반대쪽으로 이만큼 당기면, 끝에서 방향을 확 꺾어 새로 찢어 나간다
const PIVOT_MAX = 2.45;       // 한 번에 확 꺾을 수 있는 최대 각(rad, 약 140°). 완전히 되짚어 가지는 못한다
const MIN_LEN_TO_EXIT = 1.0;  // 이만큼은 찢어야 반대편 가장자리로 빠져나갈 수 있다
const SNAP_TO_EDGE = 0.3;     // 가장자리에 이만큼 다가가면 마지막은 저절로 터진다

export class TearPath {
  constructor(halfW, halfH, maxPoints) {
    this.hw = halfW; this.hh = halfH; this.max = maxPoints;
    this.flat = new Float32Array(maxPoints * 3); // 셰이더로 보내는 (x, y, 길이)
    this.reset();
  }

  reset() {
    this.pts = [];      // 확정된 점 {x, y, s}
    this.tip = null;    // 지금 찢김 끝
    this.len = 0;
    this.dir = null;    // 마지막으로 나아간 방향
    this.done = false;  // 반대편 가장자리까지 다 찢김
    this.count = 0;
  }

  get active() { return this.pts.length > 0; }
  inside(p) { return Math.abs(p.x) <= this.hw && Math.abs(p.y) <= this.hh; }

  /** a(안쪽)에서 b 쪽으로 가다가 팩 가장자리를 만나는 점 */
  exitPoint(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    let t = 1;
    if (dx > 0) t = Math.min(t, (this.hw - a.x) / dx); else if (dx < 0) t = Math.min(t, (-this.hw - a.x) / dx);
    if (dy > 0) t = Math.min(t, (this.hh - a.y) / dy); else if (dy < 0) t = Math.min(t, (-this.hh - a.y) / dy);
    t = Math.max(0, t);
    return { x: a.x + dx * t, y: a.y + dy * t };
  }

  /** 가장 가까운 가장자리 위의 점 */
  nearestEdgePoint(p) {
    const x = Math.min(this.hw, Math.max(-this.hw, p.x));
    const y = Math.min(this.hh, Math.max(-this.hh, p.y));
    if (!this.inside(p)) return { x, y };
    const dx = this.hw - Math.abs(x), dy = this.hh - Math.abs(y);
    return dx < dy ? { x: Math.sign(x || 1) * this.hw, y } : { x, y: Math.sign(y || 1) * this.hh };
  }

  /** 잡은 점과 끄는 방향으로 찢김이 시작될 가장자리 점을 정한다 (끄는 반대 방향의 가장자리) */
  startPointFor(grab, vx, vy) {
    if (this.inside(grab)) {
      const k = Math.hypot(vx, vy) || 1;
      const hit = this.exitPoint(grab, { x: grab.x - (vx / k) * 100, y: grab.y - (vy / k) * 100 });
      if (Math.hypot(hit.x - grab.x, hit.y - grab.y) <= 3.5) return hit;
    }
    return this.nearestEdgePoint(grab);
  }

  start(edgePoint) {
    this.reset();
    this.pts.push({ x: edgePoint.x, y: edgePoint.y, s: 0 });
    this.tip = { x: edgePoint.x, y: edgePoint.y };
    this.sync();
  }

  /** 찢김 끝을 target 쪽으로 끌고 간다. slack 은 손가락과 끝 사이에 남기는 여유 */
  advance(target, slack = 0) {
    if (!this.active || this.done) return;
    for (let i = 0; i < 90 && !this.done; i++) {
      const vx = target.x - this.tip.x, vy = target.y - this.tip.y;
      const dist = Math.hypot(vx, vy);
      if (dist <= slack + 1e-4) break;
      const step = Math.min(dist - slack, STEP);
      let dx = vx / dist, dy = vy / dist;
      let sharp = null; // 손가락 쪽으로 확 꺾은 방향 (평소 방향이 막혔을 때 쓴다)
      let pivoting = false;
      if (this.dir) {
        const d0 = this.dir, dot = dx * d0.x + dy * d0.y;
        const want = Math.atan2(d0.x * dy - d0.y * dx, dot); // 지금 방향에서 손가락 쪽까지의 각
        const turned = (ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [d0.x * c - d0.y * s, d0.x * s + d0.y * c]; };
        sharp = turned(Math.min(PIVOT_MAX, Math.max(-PIVOT_MAX, want)));
        if (dot < -0.15) {
          // 찢던 반대쪽으로 당기는 중: 살짝 당긴 정도로는 버티고, 충분히 당기면 끝에서 확 꺾여 그쪽으로 찢어진다
          if (dist - slack < PIVOT_PULL) break;
          [dx, dy] = sharp; pivoting = true;
        } else {
          const lim = MAX_TURN_PER_CM * step;
          [dx, dy] = turned(Math.min(lim, Math.max(-lim, want)));
        }
      }
      let cand = { x: this.tip.x + dx * step, y: this.tip.y + dy * step };
      if (sharp && !pivoting && this.inside(cand) && this.crossesOldPath(cand)) {
        // 천천히 휘어서는 제 경로에 막히는 자리: 손가락 쪽으로 바로 꺾어 빠져나간다
        const c2 = { x: this.tip.x + sharp[0] * step, y: this.tip.y + sharp[1] * step };
        if (this.inside(c2) && !this.crossesOldPath(c2)) { cand = c2; [dx, dy] = sharp; pivoting = true; }
      }
      if (pivoting) { // 꺾이는 자리를 경로에 점으로 남겨야 모서리가 뭉개지지 않는다
        const last = this.pts[this.pts.length - 1];
        if (this.len - last.s > 0.02) this.commit();
      }
      if (!this.inside(cand)) {
        if (this.len < MIN_LEN_TO_EXIT) break;
        this.finishAt(this.exitPoint(this.tip, cand));
        break;
      }
      if (this.crossesOldPath(cand)) break;
      this.dir = { x: dx, y: dy };
      this.moveTip(cand);
    }
    // 가장자리 코앞이면 마지막은 저절로 터진다
    if (!this.done && this.dir && this.len >= MIN_LEN_TO_EXIT) {
      const edge = this.exitPoint(this.tip, { x: this.tip.x + this.dir.x * 100, y: this.tip.y + this.dir.y * 100 });
      if (Math.hypot(edge.x - this.tip.x, edge.y - this.tip.y) < SNAP_TO_EDGE) this.finishAt(edge);
    }
    this.sync();
  }

  moveTip(p) {
    const last = this.pts[this.pts.length - 1];
    this.tip = p;
    this.len = last.s + Math.hypot(p.x - last.x, p.y - last.y);
    if (this.len - last.s >= SPACING) this.commit();
  }

  commit() {
    this.pts.push({ x: this.tip.x, y: this.tip.y, s: this.len });
    if (this.pts.length > this.max - 2) { // 점이 가득 차면 오래된 쪽을 성기게 솎는다
      const keepFrom = Math.floor(this.pts.length * 0.66);
      this.pts = this.pts.filter((_, i) => i === 0 || i >= keepFrom || i % 2 === 0);
    }
  }

  finishAt(p) {
    this.moveTip(p);
    const last = this.pts[this.pts.length - 1];
    if (last.s < this.len - 1e-4) this.commit();
    this.done = true;
  }

  crossesOldPath(p) {
    for (let i = 0; i < this.pts.length - 8; i++) {
      if (Math.hypot(p.x - this.pts[i].x, p.y - this.pts[i].y) < 0.5) return true;
    }
    return false;
  }

  /** 셰이더용 배열 갱신 */
  sync() {
    const f = this.flat;
    let n = 0;
    for (const p of this.pts) { f[n * 3] = p.x; f[n * 3 + 1] = p.y; f[n * 3 + 2] = p.s; n++; }
    const last = this.pts[this.pts.length - 1];
    if (last && this.len - last.s > 0.02) { f[n * 3] = this.tip.x; f[n * 3 + 1] = this.tip.y; f[n * 3 + 2] = this.len; n++; }
    this.count = n;
  }

  /** 점이 찢는 선의 어느 쪽인지 (+1 왼쪽 / -1 오른쪽). 셰이더의 tearQuery 와 같은 규칙 */
  sideOf(px, py) {
    const f = this.flat, n = this.count;
    if (n < 2) return 1;
    let best = Infinity, sgn = 1, prevH = 0, prevSg = 1, pbx = 0, pby = 0;
    for (let i = 0; i < n - 1; i++) {
      const ax = f[i * 3], ay = f[i * 3 + 1];
      const abx = f[i * 3 + 3] - ax, aby = f[i * 3 + 4] - ay, apx = px - ax, apy = py - ay;
      const h0 = (apx * abx + apy * aby) / Math.max(abx * abx + aby * aby, 1e-8);
      const h = Math.min(Math.max(h0, i === 0 ? -1000 : 0), i === n - 2 ? 1000 : 1);
      const ex = apx - abx * h, ey = apy - aby * h, dd = ex * ex + ey * ey;
      let sg = abx * apy - aby * apx >= 0 ? 1 : -1;
      // 꺾인 모서리의 바깥쪽: 두 구간의 판정이 엇갈리면 꺾인 방향으로 정한다 (왼쪽으로 꺾였으면 둘 다 왼쪽일 때만 왼쪽)
      const corner = i > 0 && h0 <= 0 && prevH >= 1;
      if (corner) sg = pbx * aby - pby * abx > 0 ? Math.min(prevSg, sg) : Math.max(prevSg, sg);
      if (dd < best || (corner && dd <= best * 1.0005 + 1e-7)) { best = dd; sgn = sg; }
      prevH = h0; prevSg = abx * apy - aby * apx >= 0 ? 1 : -1; pbx = abx; pby = aby;
    }
    return sgn;
  }

  /** 양쪽 조각의 넓이 비율과 무게중심 */
  measure() {
    const out = { plus: { area: 0, cx: 0, cy: 0 }, minus: { area: 0, cx: 0, cy: 0 } };
    const NX = 20, NY = 34;
    for (let j = 0; j < NY; j++) {
      const y = -this.hh + (this.hh * 2 * (j + 0.5)) / NY;
      for (let i = 0; i < NX; i++) {
        const x = -this.hw + (this.hw * 2 * (i + 0.5)) / NX;
        const o = this.sideOf(x, y) > 0 ? out.plus : out.minus;
        o.area++; o.cx += x; o.cy += y;
      }
    }
    for (const o of [out.plus, out.minus]) {
      if (o.area) { o.cx /= o.area; o.cy /= o.area; }
      o.area /= NX * NY;
    }
    return out;
  }
}
