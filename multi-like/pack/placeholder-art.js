import * as THREE from 'three';

// 실제 이미지가 준비되기 전까지 쓰는 임시 그래픽.
// 나중에는 TextureLoader 로 읽은 이미지 파일로 바꿔 끼우면 된다.

const W = 660, H = 1020; // 55:85 비율

function canvas() {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  return [c, c.getContext('2d')];
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i, rr = i % 2 ? r * 0.32 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
}

function figure(ctx) { // 인물 자리 표시용 실루엣
  ctx.beginPath(); ctx.ellipse(W / 2, 430, 150, 185, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(60, H);
  ctx.bezierCurveTo(80, 700, 230, 640, W / 2, 640);
  ctx.bezierCurveTo(430, 640, 580, 700, 600, H);
  ctx.closePath(); ctx.fill();
}

function toTexture(c, color = true) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function makeFrontArt() {
  const [c, ctx] = canvas();
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#b9a8e6'); g.addColorStop(0.55, '#d9b4e0'); g.addColorStop(1, '#f1b9cf');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  [[90, 120, 26], [560, 210, 18], [120, 560, 14], [585, 520, 24], [70, 860, 16], [520, 90, 12]]
    .forEach(([x, y, r]) => star(ctx, x, y, r));

  ctx.fillStyle = '#4a4266'; figure(ctx);

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '600 30px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PHOTO HERE', W / 2, H - 60);
  return toTexture(c);
}

// 홀로그램 마스크: 배경은 강하게, 인물 자리는 약하게
export function makeHoloMask() {
  const [c, ctx] = canvas();
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.filter = 'blur(6px)';
  ctx.fillStyle = '#3a3a3a'; figure(ctx);
  return toTexture(c, false);
}

export function makeBackArt() {
  const [c, ctx] = canvas();
  ctx.fillStyle = '#f6f4ef'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2b2b2b';
  ctx.textAlign = 'left';
  ctx.font = '26px Georgia, serif'; ctx.fillText('SAMPLE PRESENTS', 70, 130);
  ctx.font = '64px Georgia, serif'; ctx.fillText('PRISM', 70, 205);
  ctx.fillRect(70, 235, W - 140, 3);
  ctx.font = '24px Georgia, serif';
  ctx.fillText('SCREEN', 70, 300); ctx.fillText('ROW', 370, 300); ctx.fillText('SEAT', 480, 300);
  ctx.font = '60px Georgia, serif';
  ctx.fillText('1', 70, 370); ctx.fillText('07', 370, 370); ctx.fillText('21', 480, 370);
  ctx.font = '24px Georgia, serif'; ctx.fillText('ADMIT ONE', 70, 460);
  ctx.fillRect(70, 760, W - 140, 3);
  let x = 70;
  while (x < W - 70) { // 바코드 모양
    const bw = 2 + Math.floor(Math.random() * 8);
    ctx.fillRect(x, 790, Math.min(bw, W - 70 - x), 110);
    x += bw + 2 + Math.floor(Math.random() * 6);
  }
  ctx.font = '20px Georgia, serif'; ctx.textAlign = 'center';
  ctx.fillText('BACK-SIDE-PLACEHOLDER', W / 2, 945);
  return toTexture(c);
}
