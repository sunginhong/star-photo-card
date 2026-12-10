import * as THREE from 'three';

// 카드 앞면에 실제 사진을 입힌다.
// 사진은 카드 비율(55:85)에 맞게 가운데를 기준으로 꽉 채워 자르고,
// 배경은 프리즘이 강하게, 인물은 약하게 들어가도록 마스크를 만든다.

const W = 660, H = 1020;

function canvas() {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`이미지를 불러오지 못했습니다: ${url}`));
    img.src = url;
  });
}

/**
 * @param url      사진 경로
 * @param focusX   가로로 어디를 중심으로 자를지 (0 왼쪽 ~ 1 오른쪽)
 * @param focusY   세로로 어디를 중심으로 자를지 (0 위 ~ 1 아래)
 * @param depth    깊이 맵 경로 (사진과 같은 구도). 없으면 입체감 없이 평평하게 보인다
 * @returns {Promise<{map: THREE.Texture, holoMask: THREE.Texture, depthMap: THREE.Texture|null}>}
 */
export async function loadCardFront(url, { focusX = 0.5, focusY = 0.5, depth = null } = {}) {
  const img = await loadImage(url);

  // 깊이 맵도 사진과 똑같이 잘라야 인물 위치가 맞는다
  let depthMap = null;
  if (depth) {
    const dimg = await loadImage(depth).catch(() => null);
    if (dimg) {
      const dc = document.createElement('canvas');
      dc.width = W / 2; dc.height = H / 2;
      const dctx = dc.getContext('2d');
      const ds = Math.max(dc.width / dimg.width, dc.height / dimg.height), ww = dimg.width * ds, hh = dimg.height * ds;
      dctx.fillStyle = '#000'; dctx.fillRect(0, 0, dc.width, dc.height);
      dctx.drawImage(dimg, (dc.width - ww) * focusX, (dc.height - hh) * focusY, ww, hh);
      depthMap = new THREE.CanvasTexture(dc); // 색이 아니라 값이므로 색 공간 변환 없이 쓴다
    }
  }

  const [c, ctx] = canvas();
  const scale = Math.max(W / img.width, H / img.height);
  const dw = img.width * scale, dh = img.height * scale;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, (W - dw) * focusX, (H - dh) * focusY, dw, dh);

  // 마스크(밝을수록 프리즘이 강함): 배경은 강하게, 인물은 약하게.
  //  - 위쪽 양 모서리의 색을 배경색으로 보고, 그 색에 가까운 곳을 배경으로 친다 (단색 배경용)
  //  - 무늬 배경처럼 색으로 가릴 수 없는 사진을 위해, 중심(인물)에서 멀어질수록 강해지는 값도 함께 쓴다
  const src = ctx.getImageData(0, 0, W, H).data;
  const bg = [0, 0, 0];
  let cnt = 0;
  for (let y = 8; y < 60; y += 4) for (const x0 of [8, W - 60]) for (let x = x0; x < x0 + 52; x += 4) {
    const i = (y * W + x) * 4;
    bg[0] += src[i]; bg[1] += src[i + 1]; bg[2] += src[i + 2]; cnt++;
  }
  bg.forEach((v, k) => { bg[k] = v / cnt; });
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  const [mc, mctx] = canvas();
  const out = mctx.createImageData(W, H);
  const cx = W * (0.5 + (focusX - 0.5) * 0.3), cy = H * 0.45;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const dist = Math.hypot(src[i] - bg[0], src[i + 1] - bg[1], src[i + 2] - bg[2]);
    const likeBg = 1 - ss(28, 80, dist);
    const away = ss(0.45, 1.05, Math.hypot((x - cx) / (W * 0.5), (y - cy) / (H * 0.5)));
    const v = Math.round(255 * (0.16 + 0.84 * Math.max(likeBg, away * 0.8)));
    out.data[i] = out.data[i + 1] = out.data[i + 2] = v; out.data[i + 3] = 255;
  }
  mctx.putImageData(out, 0, 0);
  const [bc, bctx] = canvas(); // 경계를 부드럽게
  bctx.filter = 'blur(5px)';
  bctx.drawImage(mc, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const holoMask = new THREE.CanvasTexture(bc);
  holoMask.anisotropy = 8;
  return { map, holoMask, depthMap };
}
