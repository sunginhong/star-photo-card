import * as THREE from 'three';
import { drawBoo } from './boo-art.js?v=2';

// 팩에 입히는 임시 그래픽. 실제 디자인이 생기면 이미지 파일로 바꿔 끼우면 된다.
// 캔버스 비율은 팩(6.6 x 11.6cm)과 같고, 위아래 90px 이 압착부다.

const W = 660, H = 1160, CRIMP = 90;

function canvas(w = W, h = H) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, color = true) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function crimpBands(ctx) {
  for (const y0 of [0, H - CRIMP]) {
    const g = ctx.createLinearGradient(0, y0, 0, y0 + CRIMP);
    g.addColorStop(0, '#f1f2f5'); g.addColorStop(0.5, '#b9bdc7'); g.addColorStop(1, '#e6e8ec');
    ctx.fillStyle = g; ctx.fillRect(0, y0, W, CRIMP);
    ctx.fillStyle = 'rgba(90,95,110,0.28)';
    for (let y = y0 + 8; y < y0 + CRIMP - 4; y += 9) ctx.fillRect(0, y, W, 2);
  }
}

function star(ctx, x, y, r, points = 5, inner = 0.45) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (Math.PI / points) * i, rr = i % 2 ? r * inner : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function pill(ctx, cx, cy, w, h) {
  ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
}

const KO = '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", -apple-system, sans-serif';

/** 맛집 투어 팩: 부가 동그란 창으로 내다본다. 안에 든 카드가 스페셜인지는 겉에서 알 수 없다 */
function makeTourFront() {
  const [c, ctx] = canvas();
  const ink = '#1c0f52';
  const g = ctx.createLinearGradient(0, CRIMP, W, H - CRIMP);
  g.addColorStop(0, '#3fe0a0'); g.addColorStop(0.55, '#2fc9c0'); g.addColorStop(1, '#3aa0ff');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  ctx.save(); ctx.translate(W / 2, 660);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-70, -900); ctx.lineTo(70, -900); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // 동그란 창 속의 부
  ctx.save();
  ctx.beginPath(); ctx.arc(W / 2, 670, 200, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe14a'; ctx.fill();
  ctx.clip();
  ctx.translate(W / 2, 800); ctx.scale(0.82, 0.82); drawBoo(ctx);
  ctx.restore();
  ctx.beginPath(); ctx.arc(W / 2, 670, 200, 0, Math.PI * 2);
  ctx.lineWidth = 14; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  [[96, 500, 22], [570, 470, 28], [84, 860, 26], [580, 880, 18]].forEach(([x, y, r]) => { star(ctx, x, y, r, 4, 0.3); ctx.fill(); });

  ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  ctx.font = `900 124px ${KO}`;
  ctx.lineWidth = 26; ctx.strokeStyle = ink; ctx.strokeText('맛집 투어', W / 2, 310);
  ctx.fillStyle = '#fff'; ctx.fillText('맛집 투어', W / 2, 310);
  pill(ctx, W / 2, 380, 300, 56); ctx.fillStyle = ink; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `800 30px ${KO}`;
  ctx.fillText('방문 인증 카드 팩', W / 2, 391);

  pill(ctx, W / 2, 965, 440, 68); ctx.fillStyle = '#ffe14a'; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = ink; ctx.stroke();
  ctx.fillStyle = ink; ctx.font = `800 32px ${KO}`;
  ctx.fillText('스페셜 카드 선착순 100장', W / 2, 977);
  ctx.fillStyle = '#fff'; ctx.font = `700 24px ${KO}`;
  ctx.fillText('카드 1장이 들어 있어요', W / 2, 1040);

  crimpBands(ctx);
  return toTexture(c);
}

/** @param theme 'tour' 면 맛집 투어 팩, 아니면 프리즘 포토카드 팩 */
export function makePackFront(theme) {
  if (theme === 'tour') return makeTourFront();
  const [c, ctx] = canvas();
  const g = ctx.createLinearGradient(0, CRIMP, W, H - CRIMP);
  g.addColorStop(0, '#ff4f9a'); g.addColorStop(0.5, '#8b4dff'); g.addColorStop(1, '#22b8ff');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // 가운데에서 퍼지는 빛줄기
  ctx.save(); ctx.translate(W / 2, 640);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.03)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-70, -900); ctx.lineTo(70, -900); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // 큰 별 엠블럼
  ctx.lineJoin = 'round';
  star(ctx, W / 2, 650, 190);
  ctx.fillStyle = '#ffd93b'; ctx.fill();
  ctx.lineWidth = 14; ctx.strokeStyle = '#fff'; ctx.stroke();
  star(ctx, W / 2, 650, 95);
  ctx.fillStyle = '#fff3a8'; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  [[120, 470, 22], [545, 520, 30], [110, 820, 28], [560, 850, 18], [330, 930, 14]]
    .forEach(([x, y, r]) => { star(ctx, x, y, r, 4, 0.3); ctx.fill(); });

  // 제목
  ctx.textAlign = 'center';
  ctx.font = 'italic 900 150px "Arial Black", Impact, sans-serif';
  ctx.lineWidth = 26; ctx.strokeStyle = '#2a1a6e'; ctx.strokeText('PRISM', W / 2, 300);
  ctx.lineWidth = 10; ctx.strokeStyle = '#fff'; ctx.strokeText('PRISM', W / 2, 300);
  ctx.fillStyle = '#ffe14a'; ctx.fillText('PRISM', W / 2, 300);

  pill(ctx, W / 2, 365, 330, 52); ctx.fillStyle = '#e8244f'; ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = '800 28px -apple-system, Arial, sans-serif';
  ctx.fillText('PHOTO CARD PACK', W / 2, 375);

  pill(ctx, W / 2, 985, 400, 66); ctx.fillStyle = '#ffe14a'; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = '#2a1a6e'; ctx.stroke();
  ctx.fillStyle = '#2a1a6e'; ctx.font = 'italic 800 32px -apple-system, Arial, sans-serif';
  ctx.fillText('Collector Booster', W / 2, 996);
  ctx.fillStyle = '#fff'; ctx.font = '800 24px -apple-system, Arial, sans-serif';
  ctx.fillText('1 PRISM CARD INSIDE', W / 2, 1048);

  crimpBands(ctx);
  return toTexture(c);
}

export function makePackBack() {
  const [c, ctx] = canvas();
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#6b4be0'); g.addColorStop(1, '#2a8fe6');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // 가운데 세로 접합선
  const fin = ctx.createLinearGradient(W / 2 - 26, 0, W / 2 + 26, 0);
  fin.addColorStop(0, 'rgba(255,255,255,0)'); fin.addColorStop(0.5, 'rgba(255,255,255,0.35)'); fin.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = fin; ctx.fillRect(W / 2 - 26, CRIMP, 52, H - CRIMP * 2);

  ctx.fillStyle = '#ffe14a'; ctx.fillRect(60, 170, W - 120, 360);
  ctx.fillStyle = '#2a1a6e';
  ctx.font = '800 26px -apple-system, Arial, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('PRISM PHOTO CARD PACK', 84, 220);
  for (let i = 0; i < 9; i++) ctx.fillRect(84, 250 + i * 28, (W - 168) * (0.6 + 0.4 * ((i * 37) % 10) / 10), 8);

  ctx.fillStyle = '#fff'; ctx.fillRect(60, 580, 300, 150);
  ctx.fillStyle = '#111';
  let x = 78;
  for (let i = 0; x < 340; i++) { const bw = 2 + ((i * 7) % 5); ctx.fillRect(x, 596, bw, 104); x += bw + 2 + ((i * 3) % 4); }
  ctx.font = '18px Menlo, monospace'; ctx.fillText('0 12345 67890 1', 92, 722);

  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 7; i++) ctx.fillRect(60, 790 + i * 26, (W - 120) * (0.5 + 0.5 * ((i * 53) % 10) / 10), 7);

  crimpBands(ctx);
  return toTexture(c);
}

// 은박의 구김과 압착 줄무늬 (밝을수록 튀어나옴)
export function makePackBump() {
  const [c, ctx] = canvas(512, 900);
  const w = c.width, h = c.height, crimp = Math.round((CRIMP / H) * h);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, w, h);

  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  ctx.filter = 'blur(3px)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 90; i++) { // 잔구김
    const x = rnd() * w, y = crimp + rnd() * (h - crimp * 2);
    const a = rnd() * Math.PI, len = 30 + rnd() * 140;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 2 + rnd() * 6;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a + 0.6) * len * 0.5, y + Math.sin(a + 0.6) * len * 0.5,
      x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  for (const y0 of [crimp, h - crimp]) { // 압착부에서 뻗는 세로 주름
    const dirY = y0 === crimp ? 1 : -1;
    for (let i = 0; i < 26; i++) {
      const x = rnd() * w, len = 30 + rnd() * 90;
      ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 2 + rnd() * 4;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x + (rnd() - 0.5) * 24, y0 + dirY * len); ctx.stroke();
    }
  }
  ctx.filter = 'none';
  for (const y0 of [0, h - crimp]) { // 압착 줄무늬
    ctx.fillStyle = '#808080'; ctx.fillRect(0, y0, w, crimp);
    for (let y = y0 + 3; y < y0 + crimp - 2; y += 7) {
      ctx.fillStyle = '#b4b4b4'; ctx.fillRect(0, y, w, 3);
      ctx.fillStyle = '#585858'; ctx.fillRect(0, y + 3, w, 2);
    }
  }
  const t = toTexture(c, false);
  return t;
}
