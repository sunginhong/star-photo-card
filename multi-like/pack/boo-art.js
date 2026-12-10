import * as THREE from 'three';

// 맛집 투어 마스코트 "부"의 임시 그림과, 부가 주인공인 카드 앞면.
// 부는 하나이고 가게 종류마다 옷이 다르다: 중식 · 한식(한복) · 일식(기모노).
// 전부 캔버스에 직접 그린 임시 그림이다. 원본 그림이 생기면 drawBoo 를 이미지로 바꿔 끼우면 된다.

const W = 660, H = 1020;            // 카드 앞면 (55:85)
const CUT = { w: 600, h: 660, ox: 300, oy: 350 }; // 부만 따로 그린 그림(배경 없음)의 크기와 원점
const ON_CARD = { x: 330, y: 600 }; // 카드에서 부의 원점이 놓이는 자리
const INK = '#1c0f52', BODY = '#6a3df5', MOUTH = '#3516a8';
const LW = 11;                      // 외곽선 굵기
const FONT = '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", -apple-system, sans-serif';

// label 가게 종류 · bg 카드 배경 · main 옷감 · dark 깃 · trim 장식
export const OUTFITS = {
  chinese: { label: '중식', bg: ['#4fdcaa', '#0f8f6d'], main: '#e5322d', dark: '#a81d24', trim: '#ffd24a' },
  korean: { label: '한식', bg: ['#ffe58f', '#ff9f5a'], main: '#d6f5ea', dark: '#1f8a86', trim: '#ef4458' },
  japanese: { label: '일식', bg: ['#ffc9dd', '#ff7fa9'], main: '#2c479c', dark: '#1a2b6b', trim: '#f15a3c' },
};
const GOLD = { main: '#f7c843', dark: '#b97a0c', trim: '#fff6cf' }; // 스페셜: 같은 옷의 금빛 한정판

// ───────── 그리기 도구 ─────────
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** 2차 곡선 [시작, 조절점, 끝] 위의 점 */
const at = ([a, c, b], t) => lerp(lerp(a, c, t), lerp(c, b, t), t);
/** 곡선의 앞부분(0~t)만 잘라낸 곡선 */
const head = ([a, c, b], t) => [a, lerp(a, c, t), at([a, c, b], t)];

/** 외곽선이 있는 굵은 선 */
function stroke(ctx, path, w, color, { cap = 'round', ink = LW } = {}) {
  ctx.lineCap = cap;
  if (ink) { ctx.strokeStyle = INK; ctx.lineWidth = w + ink * 2; path(); ctx.stroke(); }
  ctx.strokeStyle = color; ctx.lineWidth = w; path(); ctx.stroke();
}
const curve = (ctx, [a, c, b]) => () => { ctx.beginPath(); ctx.moveTo(...a); ctx.quadraticCurveTo(...c, ...b); };
const line = (ctx, a, b) => () => { ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); };
function fillInk(ctx, color, w = LW * 0.7) {
  ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = w; ctx.stroke();
}

function bodyPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(-150, 235);
  ctx.lineTo(-150, -120);
  ctx.bezierCurveTo(-150, -320, 150, -320, 150, -120);
  ctx.lineTo(150, 235);
  ctx.quadraticCurveTo(150, 265, 120, 265);
  ctx.lineTo(-120, 265);
  ctx.quadraticCurveTo(-150, 265, -150, 235);
  ctx.closePath();
}

// ───────── 옷 ─────────
/** 여밈 깃: 보는 쪽에서 y 자 모양 (오른쪽 위에서 내려온 깃이 위에 온다) */
function wrapCollar(ctx, p, over, under) {
  ctx.fillStyle = BODY; // 깃 사이로 보이는 몸
  ctx.beginPath(); ctx.moveTo(-92, 28); ctx.lineTo(92, 28); ctx.lineTo(0, 104); ctx.closePath(); ctx.fill();
  for (const sx of [-1, 1]) stroke(ctx, line(ctx, [sx * 170, 30], [sx * 90, 30]), 5, INK, { cap: 'butt', ink: 0 }); // 어깨선
  for (const [a, b, n] of [[...under, [0.63, -0.78]], [...over, [-0.66, -0.75]]]) {
    stroke(ctx, line(ctx, a, b), 22, p.dark, { cap: 'butt', ink: 5 });
    // 깃 안쪽의 흰 동정
    stroke(ctx, line(ctx, [a[0] + n[0] * 8, a[1] + n[1] * 8], [b[0] + n[0] * 8, b[1] + n[1] * 8]), 8, '#fff', { cap: 'butt', ink: 0 });
  }
}

const GARMENT = {
  chinese(ctx, p) { // 붉은 탕좡: 세운 깃 + 매듭단추
    ctx.fillStyle = p.main; ctx.fillRect(-170, 36, 340, 250);
    ctx.fillStyle = p.trim; ctx.fillRect(-170, 36, 340, 24); ctx.fillRect(-170, 240, 340, 40);
    ctx.fillStyle = BODY; ctx.beginPath(); ctx.moveTo(-12, 34); ctx.lineTo(12, 34); ctx.lineTo(0, 60); ctx.closePath(); ctx.fill();
    for (const y of [36, 60, 240]) stroke(ctx, line(ctx, [-170, y], [170, y]), 5, INK, { cap: 'butt', ink: 0 });
    stroke(ctx, line(ctx, [0, 60], [0, 240]), 5, INK, { cap: 'butt', ink: 0 });
    for (const y of [98, 150, 202]) {
      stroke(ctx, line(ctx, [-34, y], [34, y]), 10, p.trim, { ink: 4 });
      ctx.beginPath(); ctx.arc(0, y, 8, 0, Math.PI * 2); fillInk(ctx, p.dark, 4);
    }
  },
  korean(ctx, p) { // 옥색 한복: 여밈 깃 + 긴 고름
    ctx.fillStyle = p.main; ctx.fillRect(-170, 30, 340, 260);
    wrapCollar(ctx, p, [[90, 28], [-30, 134]], [[-90, 28], [6, 106]]);
    stroke(ctx, curve(ctx, [[-30, 138], [-78, 170], [-66, 244]]), 18, p.trim, { ink: 4 });
    stroke(ctx, curve(ctx, [[-30, 138], [4, 168], [-8, 220]]), 18, p.trim, { ink: 4 });
    ctx.beginPath(); ctx.roundRect(-47, 122, 34, 30, 8); fillInk(ctx, p.trim, 4);
  },
  japanese(ctx, p) { // 남색 기모노: 여밈 깃 + 넓은 띠(오비)
    ctx.fillStyle = p.main; ctx.fillRect(-170, 30, 340, 260);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; // 잔무늬
    for (let y = 60, r = 0; y < 270; y += 34, r++) for (let x = -150 + (r % 2) * 20; x < 160; x += 40) { ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); }
    wrapCollar(ctx, p, [[90, 28], [-44, 150]], [[-90, 28], [6, 106]]);
    ctx.fillStyle = p.trim; ctx.fillRect(-170, 150, 340, 58);
    for (const y of [150, 208]) stroke(ctx, line(ctx, [-170, y], [170, y]), 5, INK, { cap: 'butt', ink: 0 });
    stroke(ctx, line(ctx, [-170, 179], [170, 179]), 7, '#fff3d6', { cap: 'butt', ink: 0 });
    ctx.beginPath(); ctx.roundRect(-13, 169, 26, 20, 6); fillInk(ctx, '#fff3d6', 4);
    stroke(ctx, line(ctx, [-44, 208], [-52, 270]), 4, INK, { cap: 'butt', ink: 0 });
  },
};

const HAT = {
  chinese(ctx, p) { // 둥근 모자
    const cap = () => { ctx.beginPath(); ctx.moveTo(-122, -218); ctx.bezierCurveTo(-122, -338, 122, -338, 122, -218); ctx.closePath(); };
    cap(); ctx.fillStyle = '#26203a'; ctx.fill();
    ctx.save(); cap(); ctx.clip();
    ctx.fillStyle = p.main; ctx.fillRect(-130, -246, 260, 30);
    stroke(ctx, line(ctx, [-130, -246], [130, -246]), 4, INK, { cap: 'butt', ink: 0 });
    ctx.restore();
    cap(); ctx.strokeStyle = INK; ctx.lineWidth = LW * 0.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -312, 14, 0, Math.PI * 2); fillInk(ctx, p.trim, 5);
  },
  korean(ctx, p) { // 갓
    ctx.beginPath(); ctx.ellipse(0, -228, 218, 30, 0, 0, Math.PI * 2); fillInk(ctx, 'rgba(34,27,58,0.9)');
    ctx.beginPath(); ctx.moveTo(-80, -230); ctx.lineTo(-66, -318);
    ctx.quadraticCurveTo(0, -338, 66, -318); ctx.lineTo(80, -230);
    ctx.quadraticCurveTo(0, -212, -80, -230); ctx.closePath(); fillInk(ctx, '#2a2145');
    ctx.save(); ctx.beginPath(); ctx.rect(-82, -252, 164, 34); ctx.clip();
    stroke(ctx, curve(ctx, [[-78, -240], [0, -224], [78, -240]]), 9, p.trim, { cap: 'butt', ink: 3 });
    ctx.restore();
  },
  japanese(ctx, p) { // 머리띠
    stroke(ctx, line(ctx, [128, -226], [176, -256]), 14, '#fff', { ink: 5 });
    stroke(ctx, line(ctx, [128, -222], [182, -204]), 14, '#fff', { ink: 5 });
    ctx.save(); bodyPath(ctx); ctx.clip();
    ctx.fillStyle = '#fff'; ctx.fillRect(-170, -240, 340, 28);
    ctx.fillStyle = p.main;
    for (let x = -120; x <= 120; x += 30) { ctx.beginPath(); ctx.arc(x, -226, 5, 0, Math.PI * 2); ctx.fill(); }
    for (const y of [-240, -212]) stroke(ctx, line(ctx, [-170, y], [170, y]), 5, INK, { cap: 'butt', ink: 0 });
    ctx.restore();
  },
};

const PROP = { // 손에 든 음식. 원점 = 손
  chinese(ctx) { // 만두
    ctx.beginPath(); ctx.moveTo(-44, 14); ctx.bezierCurveTo(-48, -46, 48, -46, 44, 14);
    ctx.quadraticCurveTo(0, 32, -44, 14); ctx.closePath(); fillInk(ctx, '#fff3dc');
    ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 4;
    for (const dx of [-20, -7, 7, 20]) { ctx.beginPath(); ctx.moveTo(dx * 0.3, -30); ctx.quadraticCurveTo(dx * 0.9, -22, dx, -8); ctx.stroke(); }
  },
  korean(ctx) { // 비빔밥 그릇
    ctx.beginPath(); ctx.moveTo(-48, -4); ctx.bezierCurveTo(-44, 50, 44, 50, 48, -4); ctx.closePath(); fillInk(ctx, '#3b2b2a');
    ctx.beginPath(); ctx.ellipse(0, -6, 48, 18, 0, 0, Math.PI * 2); fillInk(ctx, '#fff7e6');
    for (const [x, c] of [[-24, '#3bb273'], [24, '#ff8a3d']]) { ctx.beginPath(); ctx.ellipse(x, -7, 13, 7, 0, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill(); }
    ctx.beginPath(); ctx.arc(0, -9, 9, 0, Math.PI * 2); fillInk(ctx, '#ffd24a', 3);
  },
  japanese(ctx) { // 연어 초밥
    ctx.beginPath(); ctx.roundRect(-42, -6, 84, 32, 14); fillInk(ctx, '#fff');
    ctx.beginPath(); ctx.roundRect(-50, -28, 100, 32, 15); fillInk(ctx, '#ff8552');
    ctx.save(); ctx.beginPath(); ctx.roundRect(-50, -28, 100, 32, 15); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 5;
    for (const x of [-30, -4, 22]) { ctx.beginPath(); ctx.moveTo(x, -32); ctx.lineTo(x + 16, 8); ctx.stroke(); }
    ctx.restore();
  },
};

const SLEEVE_STRIPES = ['#ef4458', '#ffd24a', '#3bb273', '#3b7ddd']; // 색동

/**
 * 부를 그린다. 원점은 몸 가운데, 대략 가로 ±270 · 세로 -330~+270 범위를 쓴다.
 * @param outfit  'chinese' | 'korean' | 'japanese' | null(옷 없이)
 * @param special 옷을 금빛 한정판으로
 */
export function drawBoo(ctx, outfit = null, special = false) {
  const o = OUTFITS[outfit], p = o && (special ? { ...o, ...GOLD } : o);
  const arms = [[[-128, 64], [-236, -12], [-224, -150]], [[128, 74], [206, 84], [224, 150]]]; // 든 팔 · 내린 팔
  ctx.save();
  ctx.lineJoin = 'round';

  for (const arm of arms) {
    stroke(ctx, curve(ctx, arm), 58, BODY);
    if (!p) continue;
    const wide = outfit === 'japanese' ? 92 : 70, cut = 0.56;
    stroke(ctx, curve(ctx, head(arm, cut + 0.02)), wide + LW * 2, INK, { cap: 'butt', ink: 0 });
    stroke(ctx, curve(ctx, head(arm, cut)), wide, p.main, { cap: 'butt', ink: 0 });
    const band = (t0, t1, color) => stroke(ctx, line(ctx, at(arm, t0), at(arm, t1)), wide, color, { cap: 'butt', ink: 0 });
    if (outfit === 'korean') SLEEVE_STRIPES.forEach((c, i) => band(cut - 0.07 * (i + 1), cut - 0.07 * i, special ? (i % 2 ? p.dark : p.trim) : c));
    else band(cut - 0.09, cut, outfit === 'japanese' ? p.dark : p.trim);
  }

  bodyPath(ctx); ctx.fillStyle = BODY; ctx.fill();
  if (p) { ctx.save(); bodyPath(ctx); ctx.clip(); GARMENT[outfit](ctx, p); ctx.restore(); }
  bodyPath(ctx); ctx.strokeStyle = INK; ctx.lineWidth = LW; ctx.stroke();
  stroke(ctx, line(ctx, [0, 214], [0, 262]), 6, INK, { ink: 0 }); // 두 다리 사이

  // 얼굴: 붙어 있는 두 눈, 크게 벌린 입, 아랫니 하나
  for (const sx of [-1, 1]) {
    ctx.beginPath(); ctx.arc(sx * 45, -150, 40, 0, Math.PI * 2); fillInk(ctx, '#fff', LW * 0.8);
    ctx.beginPath(); ctx.arc(sx * 45 - 6, -146, 18, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill();
    ctx.beginPath(); ctx.arc(sx * 45 - 12, -153, 5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  }
  const mouth = () => { ctx.beginPath(); ctx.moveTo(-104, -88); ctx.quadraticCurveTo(0, -78, 104, -88); ctx.bezierCurveTo(100, 40, -100, 40, -104, -88); ctx.closePath(); };
  mouth(); ctx.fillStyle = MOUTH; ctx.fill();
  ctx.save(); mouth(); ctx.clip();
  ctx.beginPath(); ctx.roundRect(30, -30, 34, 70, 9); fillInk(ctx, '#fff', 6);
  ctx.restore();
  mouth(); ctx.strokeStyle = INK; ctx.lineWidth = LW * 0.8; ctx.stroke();

  if (p) {
    HAT[outfit](ctx, p);
    ctx.save(); ctx.translate(232, 152); PROP[outfit](ctx); ctx.restore();
  }
  ctx.restore();
}

// ───────── 카드 ─────────
function star4(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) { const a = (Math.PI / 4) * i, rr = i % 2 ? r * 0.3 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill();
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

/** 방문 인증 도장 */
function stamp(ctx, x, y, color) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(-0.22);
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(0, 0, 54, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 40px ${FONT}`; ctx.fillText('인증', 0, 2);
  ctx.restore();
}

function paintFront(ctx, cutout, outfit, special, serial) {
  const o = OUTFITS[outfit];
  const gold = '#f7c843';
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  const [c0, c1] = special ? ['#3b2b63', '#120c26'] : o.bg;
  bg.addColorStop(0, c0); bg.addColorStop(1, c1);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  ctx.save(); ctx.translate(ON_CARD.x, ON_CARD.y - 40); // 부 뒤에서 퍼지는 빛줄기
  for (let i = 0; i < 20; i++) {
    ctx.rotate((Math.PI * 2) / 20);
    ctx.fillStyle = special ? (i % 2 ? 'rgba(255,205,80,0.30)' : 'rgba(255,205,80,0.08)') : (i % 2 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.04)');
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-90, -1000); ctx.lineTo(90, -1000); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  const glow = ctx.createRadialGradient(ON_CARD.x, ON_CARD.y - 40, 40, ON_CARD.x, ON_CARD.y - 40, 400);
  glow.addColorStop(0, special ? 'rgba(255,224,130,0.95)' : 'rgba(255,255,255,0.45)');
  glow.addColorStop(1, special ? 'rgba(255,190,60,0)' : 'rgba(255,255,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = special ? '#ffe9a6' : 'rgba(255,255,255,0.85)';
  [[80, 330, 18], [590, 300, 26], [66, 700, 22], [600, 640, 14], [520, 230, 12]].forEach(([x, y, r]) => star4(ctx, x, y, r));

  // 위: 투어 이름과 가게 종류
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = `700 24px ${FONT}`;
  const tour = '맛집 투어 시즌 1', tw = ctx.measureText(tour).width + 40;
  ctx.beginPath(); ctx.roundRect(40, 40, tw, 46, 23); ctx.fillStyle = special ? gold : INK; ctx.fill();
  ctx.fillStyle = special ? INK : '#fff'; ctx.fillText(tour, 60, 72);
  if (special) {
    ctx.font = `900 24px ${FONT}`;
    const sw = ctx.measureText('SPECIAL').width + 40;
    ctx.beginPath(); ctx.roundRect(W - 40 - sw, 40, sw, 46, 23); ctx.fillStyle = '#fff6cf'; ctx.fill();
    ctx.fillStyle = INK; ctx.fillText('SPECIAL', W - 20 - sw, 72);
  }
  ctx.font = `900 108px ${FONT}`; ctx.lineJoin = 'round';
  ctx.lineWidth = 18; ctx.strokeStyle = INK; ctx.strokeText(o.label, 40, 200);
  ctx.fillStyle = special ? gold : '#fff'; ctx.fillText(o.label, 40, 200);

  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(ON_CARD.x, 874, 176, 16, 0, 0, Math.PI * 2); ctx.fill();
  ctx.drawImage(cutout, ON_CARD.x - CUT.ox, ON_CARD.y - CUT.oy);

  // 아래: 영수증처럼 생긴 방문 인증 칸
  ctx.fillStyle = special ? '#150f2b' : '#fffdf6'; ctx.fillRect(0, 884, W, H - 884);
  ctx.save(); ctx.setLineDash([14, 10]); ctx.lineWidth = 3;
  ctx.strokeStyle = special ? 'rgba(247,200,67,0.6)' : 'rgba(28,15,82,0.35)';
  ctx.beginPath(); ctx.moveTo(0, 884); ctx.lineTo(W, 884); ctx.stroke(); ctx.restore();
  ctx.textAlign = 'left';
  if (special) {
    ctx.fillStyle = 'rgba(255,246,207,0.75)'; ctx.font = `700 22px ${FONT}`;
    ctx.fillText(`방문 인증 · ${today()}`, 40, 928);
    ctx.fillStyle = gold; ctx.font = `900 50px ${FONT}`;
    ctx.fillText(`No. ${String(serial).padStart(3, '0')} / 100`, 40, 986);
  } else {
    ctx.fillStyle = INK; ctx.font = `800 36px ${FONT}`; ctx.fillText('방문 인증', 40, 946);
    ctx.fillStyle = 'rgba(28,15,82,0.6)'; ctx.font = `600 24px ${FONT}`; ctx.fillText(today(), 40, 986);
  }
  stamp(ctx, 566, 950, special ? gold : '#e5322d');
}

/** 그림의 모양만 남기고 한 가지 색으로 채운다 */
function silhouette(src, color) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  return c;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

/**
 * 가게 종류별 부 카드. 팩을 새로 열 때마다 paint 로 다시 그린다(스페셜 여부와 일련번호가 그때 정해진다).
 * 돌려주는 값의 map · holoMask · depthMap 은 사진 카드(card-art.js)와 같은 쓰임이다.
 */
export function createBooCards() {
  return Object.keys(OUTFITS).map((outfit) => {
    const [front, fctx] = canvas(W, H);
    const [mask, mctx] = canvas(W, H);
    const [depth, dctx] = canvas(W / 2, H / 2);
    const [cutout, cctx] = canvas(CUT.w, CUT.h);
    const map = new THREE.CanvasTexture(front);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const holoMask = new THREE.CanvasTexture(mask);
    holoMask.anisotropy = 8;
    const depthMap = new THREE.CanvasTexture(depth); // 색이 아니라 값이므로 색 공간 변환 없이 쓴다
    const info = { name: `boo-${outfit}`, outfit, special: false, serial: 0, get cutout() { return cutout.toDataURL('image/png'); } };

    function paint({ special = false, serial = 0 } = {}) {
      Object.assign(info, { special, serial });
      cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.clearRect(0, 0, CUT.w, CUT.h);
      cctx.translate(CUT.ox, CUT.oy); drawBoo(cctx, outfit, special);
      fctx.save(); paintFront(fctx, cutout, outfit, special, serial); fctx.restore();

      const x = ON_CARD.x - CUT.ox, y = ON_CARD.y - CUT.oy;
      // 프리즘 마스크(밝을수록 강함): 배경은 강하게, 부는 약하게. 스페셜은 금빛 옷에도 프리즘이 돈다
      mctx.filter = 'none'; mctx.fillStyle = '#fff'; mctx.fillRect(0, 0, W, H);
      mctx.fillStyle = special ? '#ddd' : '#777'; mctx.fillRect(0, 884, W, H - 884);
      mctx.filter = 'blur(5px)'; mctx.drawImage(silhouette(cutout, special ? '#6c6c6c' : '#2e2e2e'), x, y);
      // 깊이(흰색 = 앞): 부가 배경 앞에 살짝 떠 있다. 그림은 사진과 달리 경계가 또렷해서,
      // 배경을 깊게 두면 기울였을 때 부의 옆면이 길게 늘어져 보인다. 그래서 얕게(약 1mm) 두고 경계를 부드럽게 한다
      dctx.filter = 'none'; dctx.fillStyle = '#c4c4c4'; dctx.fillRect(0, 0, W / 2, H / 2);
      dctx.fillStyle = '#d6d6d6'; dctx.fillRect(0, 442, W / 2, H / 2 - 442);
      dctx.filter = 'blur(4px)'; dctx.drawImage(silhouette(cutout, '#fff'), x / 2, y / 2, CUT.w / 2, CUT.h / 2);
      for (const t of [map, holoMask, depthMap]) t.needsUpdate = true;
    }
    paint();
    return { map, holoMask, depthMap, info, paint };
  });
}
