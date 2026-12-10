// 사진찍기: 포토카드 속 인물(배경을 지운 누끼)과 함께 찍는 셀카.
//   한 컷  : 세로 사진 한 장. 인물을 끌어서 옮기고, 두 손가락(또는 휠)으로 크기를 바꿀 수 있다
//   네 컷  : 포토부스 띠지 템플릿. 칸마다 인물이 다른 자리·크기로 서 있고, 3초 간격으로 네 번 찍힌다
//
// 카메라 영상 위에 인물을 얹어 2D 캔버스에 합성한다. 인물은 두 가지로 그릴 수 있다.
//   2D : 누끼 이미지를 그대로
//   3D : 깊이 맵대로 솟은 부조에 사진을 투영 (star-relief.js). 폰을 기울이면 인물이 따라 돌며 입체로 보인다
//
// 카메라는 https(또는 localhost)에서만 실시간으로 열린다. 그 밖의 주소에서는 기기의 기본 카메라로
// 한 장씩 찍어 와서 합성한다(실시간 미리보기 없음).
import { saveBlob, shareBlob } from './share.js?v=1';
import { createStarRelief, RELIEF_MARGIN } from './star-relief.js?v=3';

// 한 장(칸)의 크기와, 그 안에서 인물이 서는 자리.
//   side: 어느 쪽에 설지 · h: 인물 키(칸 높이의 배수, 1 을 넘으면 클로즈업) · w: 인물이 차지할 수 있는 최대 폭(칸 폭의 배수)
//   top : 있으면 머리 위치를 기준으로(아래는 칸 밖으로 잘린다), 없으면 발밑을 칸 아래에 붙인다
const SHOT = {
  single: { w: 900, h: 1200, stars: [{ side: 'right', h: 0.8, w: 0.64 }] },
  four: {
    w: 1056, h: 744,
    stars: [
      { side: 'right', h: 1.0, w: 0.5 },
      { side: 'left', h: 1.4, w: 0.56, top: 0.05 },
      { side: 'right', h: 1.8, w: 0.62, top: 0.03 },
      { side: 'left', h: 1.1, w: 0.5 },
    ],
  },
};
const MAX_YAW = 0.42, MAX_PITCH = 0.2;      // 3D 인물이 돌 수 있는 최대 각(라디안)
const CELL_YAW = [-0.1, 0.16, -0.2, 0.12]; // 네 컷: 칸마다 조금씩 다른 각도로 서 있다
const STRIP = { w: 1200, pad: 72, gap: 36, footer: 330 }; // 네 컷 띠지
const COUNTDOWN = 3;

const ICON = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  single: '<rect x="6" y="4" width="12" height="16" rx="2.5"/>',
  four: '<rect x="8" y="2.5" width="8" height="4" rx="1"/><rect x="8" y="7.5" width="8" height="4" rx="1"/><rect x="8" y="12.5" width="8" height="4" rx="1"/><rect x="8" y="17.5" width="8" height="4" rx="1"/>',
  retake: '<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4.5v3.8h3.8"/>',
  save: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  share: '<path d="M12 15V3.5M8 7l4-4 4 4M7.5 10.5H6.2A1.7 1.7 0 0 0 4.5 12.2v6.6a1.7 1.7 0 0 0 1.7 1.7h11.6a1.7 1.7 0 0 0 1.7-1.7v-6.6a1.7 1.7 0 0 0-1.7-1.7h-1.3"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24">${ICON[name]}</svg>`;

/** 누끼의 왼쪽·오른쪽 끝이 얼마나 불투명한지 보고, 사진 가장자리에서 잘린 쪽을 찾는다 */
function cutSide(img) {
  const c = document.createElement('canvas');
  c.width = 40; c.height = 60;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, 40, 60);
  const d = x.getImageData(0, 0, 40, 60).data;
  const cover = (col) => { let n = 0; for (let r = 0; r < 60; r++) if (d[(r * 40 + col) * 4 + 3] > 128) n++; return n / 60; };
  const l = cover(0), r = cover(39);
  return Math.max(l, r) < 0.3 ? null : l > r ? 'left' : 'right';
}

const loadImage = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(`이미지를 불러오지 못했습니다: ${url}`));
  img.src = url;
});

/** src 를 (x, y, w, h) 칸에 꽉 채워 그린다. mirror 면 좌우를 뒤집는다(셀카 미리보기) */
function drawCover(ctx, src, sw, sh, x, y, w, h, mirror) {
  const s = Math.max(w / sw, h / sh), dw = sw * s, dh = sh * s;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  if (mirror) { ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh); }
  else ctx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

/**
 * @param root   화면을 넣을 요소 (스타일은 부르는 쪽의 .booth-* 규칙)
 * @param toast  짧은 알림을 띄우는 함수
 * @param onClose 닫힐 때
 */
export function createPhotoBooth({ root, toast = () => {}, onClose = () => {} }) {
  root.innerHTML = `
    <div class="booth-top">
      <button class="booth-btn booth-back" aria-label="돌아가기" title="돌아가기">${svg('back')}</button>
      <div class="booth-modes" role="tablist">
        <button data-mode="single" aria-label="한 컷" title="한 컷">${svg('single')}</button>
        <button data-mode="four" aria-label="네 컷" title="네 컷">${svg('four')}</button>
      </div>
      <div class="booth-right">
        <span class="booth-count"></span>
        <button class="booth-3d" aria-label="입체 인물" title="입체 인물" aria-pressed="true">3D</button>
      </div>
    </div>
    <div class="booth-stage">
      <canvas class="booth-view"></canvas>
      <div class="booth-strip" aria-hidden="true">${'<canvas width="176" height="124"></canvas>'.repeat(4)}</div>
    </div>
    <p class="booth-note"></p>
    <div class="booth-bottom">
      <button class="booth-shutter" aria-label="찍기" title="찍기"></button>
      <button class="booth-btn booth-retake" aria-label="다시 찍기" title="다시 찍기">${svg('retake')}</button>
      <button class="booth-btn booth-save" aria-label="저장하기" title="저장하기">${svg('save')}</button>
      <button class="booth-btn booth-share" aria-label="공유하기" title="공유하기">${svg('share')}</button>
    </div>
    <input type="file" accept="image/*" capture="user" hidden>`;
  const $ = (sel) => root.querySelector(sel);
  const canvas = $('.booth-view'), ctx = canvas.getContext('2d');
  const slots = [...root.querySelectorAll('.booth-strip canvas')]; // 네 컷: 찍힌 칸이 하나씩 채워지는 작은 띠지
  const note = $('.booth-note'), count = $('.booth-count'), fileInput = $('input');
  const video = document.createElement('video');
  video.playsInline = true; video.muted = true;

  const S = {
    open: false,
    mode: 'single',
    phase: 'live',     // live(찍는 중) → result(결과 보기)
    live: false,       // 실시간 카메라가 열렸는가 (아니면 기본 카메라로 한 장씩)
    stream: null,
    star: null,        // 인물 누끼 이미지
    starCut: null,     // 누끼가 사진 가장자리에서 잘린 쪽 ('left' | 'right' | null)
    relief: true,      // 인물을 입체(3D)로 그릴지
    cardName: 'card',
    index: 0,          // 지금 찍는 칸
    shots: [],         // 찍힌 칸들 (캔버스)
    countdown: 0,      // 남은 초 (0 이면 세지 않는 중)
    flash: 0,          // 찍힌 순간 번쩍임
    adjust: { dx: 0, dy: 0, scale: 1 }, // 한 컷에서 사용자가 옮긴 인물 위치·크기
    result: null,      // { canvas, blob, name }
    raf: 0,
  };

  // ───────── 3D 인물과 기울기 ─────────
  let relief = null; // 처음 열 때 만든다 (WebGL)
  const tilt = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, base: null, gyro: false, hover: false };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function onOrient(e) { // 폰 기울기: 처음 잡은 자세를 기준으로 얼마나 기울였는지
    if (e.gamma == null || e.beta == null) return;
    tilt.base ??= { g: e.gamma, b: e.beta };
    tilt.gyro = true;
    tilt.toYaw = clamp((e.gamma - tilt.base.g) / 28, -1, 1) * MAX_YAW;
    tilt.toPitch = clamp((e.beta - tilt.base.b) / 28, -1, 1) * MAX_PITCH;
  }
  function listenTilt() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return;
    // 아이폰은 버튼을 누른 그 자리에서 허락을 받아야 한다. 거절하면 천천히 좌우로 도는 것으로 대신한다
    if (DOE.requestPermission) DOE.requestPermission().then((r) => { if (r === 'granted') addEventListener('deviceorientation', onOrient); }).catch(() => {});
    else addEventListener('deviceorientation', onOrient);
  }
  function updateTilt() {
    if (!tilt.gyro && !tilt.hover) { // 기울기를 알 수 없는 기기: 입체가 보이도록 천천히 좌우로
      const t = performance.now() / 1000;
      tilt.toYaw = Math.sin(t * 1.1) * 0.26; tilt.toPitch = Math.sin(t * 0.7) * 0.05;
    }
    tilt.yaw += (tilt.toYaw - tilt.yaw) * 0.14; tilt.pitch += (tilt.toPitch - tilt.pitch) * 0.14;
  }

  // ───────── 그리기 ─────────
  /** 한 칸: 카메라(또는 찍어 온 사진) 위에 인물을 얹는다 */
  function drawShot(c, source, index) {
    const spec = SHOT[S.mode], w = spec.w, h = spec.h;
    c.fillStyle = '#e9e6f2'; c.fillRect(0, 0, w, h);
    if (source) drawCover(c, source.el, source.w, source.h, 0, 0, w, h, source.mirror);
    if (!S.star) return;
    const st = spec.stars[index % spec.stars.length], adj = S.mode === 'single' ? S.adjust : { dx: 0, dy: 0, scale: 1 };
    const ratio = S.star.width / S.star.height;
    const baseH = Math.min(h * st.h, (w * st.w) / ratio), baseW = baseH * ratio; // 폭이 넓은 사진(여러 명)은 폭에 맞춰 줄인다
    const sh = baseH * adj.scale, sw = baseW * adj.scale;
    // 사진이 카드 가장자리에서 잘린 인물은 잘린 쪽을 칸 가장자리에 딱 붙이고(필요하면 좌우를 뒤집는다), 아니면 조금 띄운다
    const flip = S.starCut ? S.starCut !== st.side : st.side === 'left';
    const solid = S.relief && relief?.ready;
    // 입체는 돌면 가장자리가 안쪽으로 들어오므로, 칸에 붙인 쪽은 조금 더 밖으로 밀어 틈이 보이지 않게 한다
    const inset = S.starCut ? (solid ? -baseW * 0.06 : 0) : w * 0.03;
    const baseCx = st.side === 'right' ? w - inset - baseW / 2 : inset + baseW / 2;
    const baseTop = st.top != null ? h * st.top : h - baseH + (solid ? baseH * 0.04 : 0);
    const cx = baseCx + adj.dx, top = baseTop + adj.dy - (sh - baseH) / 2;
    c.save();
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    c.translate(cx, top);
    if (flip) c.scale(-1, 1);
    c.shadowColor = 'rgba(0,0,0,0.28)'; c.shadowBlur = 24; c.shadowOffsetY = 8; // 배경에서 살짝 떠 보이게
    if (solid) {
      const yaw = clamp(tilt.yaw + (S.mode === 'four' ? CELL_YAW[index % 4] : 0), -MAX_YAW, MAX_YAW);
      relief.render(flip ? -yaw : yaw, tilt.pitch); // 그린 직후에 바로 옮겨야 한다 (WebGL 캔버스는 다음 프레임에 비워진다)
      const k = 1 + RELIEF_MARGIN * 2;
      c.drawImage(relief.canvas, (-sw * k) / 2, -sh * RELIEF_MARGIN, sw * k, sh * k);
    } else c.drawImage(S.star, -sw / 2, 0, sw, sh);
    c.restore();
  }

  /** 네 컷 띠지: 테두리 + 네 칸 + 아래 글자 */
  function composeStrip(shots) {
    const spec = SHOT.four, { w, pad, gap, footer } = STRIP;
    const cw = w - pad * 2, ch = cw * (spec.h / spec.w);
    const out = document.createElement('canvas');
    out.width = w; out.height = pad + (ch + gap) * 4 - gap + footer;
    const c = out.getContext('2d');
    const g = c.createLinearGradient(0, 0, w, out.height - footer);
    g.addColorStop(0, '#ff1ba8'); g.addColorStop(0.5, '#ff6cc7'); g.addColorStop(1, '#78ead7');
    c.fillStyle = g; c.fillRect(0, 0, w, out.height);
    const fg = c.createLinearGradient(0, out.height - footer - 90, 0, out.height - footer + 60); // 아래는 검정으로 스며든다
    fg.addColorStop(0, 'rgba(15,15,15,0)'); fg.addColorStop(1, '#0f0f0f');
    c.fillStyle = fg; c.fillRect(0, out.height - footer - 90, w, footer + 90);
    shots.forEach((shot, i) => c.drawImage(shot, pad, pad + i * (ch + gap), cw, ch));

    const fy = out.height - footer + 40;
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = 'italic 900 112px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    c.fillText('PRISM', w / 2, fy + 78);
    c.font = '600 34px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif';
    c.fillStyle = '#ff6cc7';
    const d = new Date(), date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    c.fillText(`PHOTOCARD  ·  ${date}`, w / 2, fy + 176);
    c.fillStyle = '#fff'; // 반짝이
    for (const [x, y, r] of [[150, fy + 60, 20], [1050, fy + 100, 16], [230, fy + 190, 10], [985, fy + 28, 9]]) {
      c.beginPath();
      for (let k = 0; k < 8; k++) { const a = (Math.PI / 4) * k, rr = k % 2 ? r * 0.22 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      c.closePath(); c.fill();
    }
    return out;
  }

  function liveSource() {
    return S.live && video.videoWidth ? { el: video, w: video.videoWidth, h: video.videoHeight, mirror: true } : null;
  }

  function frame() {
    S.raf = requestAnimationFrame(frame);
    if (S.phase === 'result') return; // 결과는 한 번 그려 두면 된다
    updateTilt();
    const spec = SHOT[S.mode];
    if (canvas.width !== spec.w || canvas.height !== spec.h) { canvas.width = spec.w; canvas.height = spec.h; }
    drawShot(ctx, liveSource(), S.index);
    if (S.countdown > 0) { // 남은 초를 크게
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(0, 0, spec.w, spec.h);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.round(spec.h * 0.42)}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 30;
      ctx.fillText(String(Math.ceil(S.countdown)), spec.w / 2, spec.h / 2);
      ctx.shadowColor = 'transparent';
    }
    if (S.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${S.flash})`; ctx.fillRect(0, 0, spec.w, spec.h);
      S.flash = Math.max(0, S.flash - 0.08);
    }
  }

  // ───────── 진행 ─────────
  function syncUi() {
    root.dataset.phase = S.phase;
    root.dataset.mode = S.mode;
    for (const b of root.querySelectorAll('.booth-modes button')) b.classList.toggle('on', b.dataset.mode === S.mode);
    $('.booth-3d').classList.toggle('on', S.relief); $('.booth-3d').setAttribute('aria-pressed', S.relief);
    slots.forEach((el, i) => { el.classList.toggle('done', i < S.shots.length); el.classList.toggle('now', S.phase === 'live' && i === S.index); });
    count.textContent = S.mode === 'four' && S.phase === 'live' ? `${Math.min(S.index + 1, 4)} / 4` : '';
    note.textContent = S.phase === 'result' ? ''
      : !S.live ? '이 주소에서는 실시간 카메라를 열 수 없어, 버튼을 누르면 기본 카메라로 찍어 옵니다'
      : (S.mode === 'single' ? '인물을 끌어서 옮기고, 두 손가락으로 크기를 바꿀 수 있어요' : '버튼을 누르면 3초 간격으로 네 번 찍고, 한 장으로 합쳐요')
        + (S.relief ? (tilt.gyro ? ' · 폰을 기울이면 인물이 돌아요' : '') : '');
  }

  function restart() {
    Object.assign(S, { phase: 'live', index: 0, shots: [], countdown: 0, flash: 0, result: null });
    for (const el of slots) el.getContext('2d').clearRect(0, 0, el.width, el.height);
    syncUi();
  }

  function setMode(mode) {
    if (S.mode === mode || S.countdown > 0) return;
    S.mode = mode;
    S.adjust = { dx: 0, dy: 0, scale: 1 };
    restart();
  }

  /** 지금 칸을 찍는다. source 가 없으면 실시간 영상에서 */
  function capture(source = liveSource()) {
    const spec = SHOT[S.mode];
    const shot = document.createElement('canvas');
    shot.width = spec.w; shot.height = spec.h;
    drawShot(shot.getContext('2d'), source, S.index);
    S.shots.push(shot);
    if (S.mode === 'four') slots[S.index]?.getContext('2d').drawImage(shot, 0, 0, 176, 124); // 방금 찍은 칸을 띠지에 끼운다
    S.flash = 0.9;
    S.index++;
    const need = S.mode === 'four' ? 4 : 1;
    if (S.shots.length >= need) finish();
    else { syncUi(); if (S.live) startCountdown(); } // 실시간이면 다음 칸도 이어서 센다
  }

  let timer = 0;
  function startCountdown() {
    clearInterval(timer);
    S.countdown = COUNTDOWN;
    const t0 = performance.now();
    timer = setInterval(() => {
      S.countdown = COUNTDOWN - (performance.now() - t0) / 1000;
      if (S.countdown <= 0) { clearInterval(timer); S.countdown = 0; if (S.open && S.phase === 'live') capture(); }
    }, 50);
  }

  function finish() {
    const out = S.mode === 'four' ? composeStrip(S.shots) : S.shots[0];
    const name = `${S.cardName}-${S.mode === 'four' ? '4cut' : 'selfie'}.jpg`;
    S.phase = 'result';
    S.result = { canvas: out, name, blob: null };
    canvas.width = out.width; canvas.height = out.height;
    ctx.drawImage(out, 0, 0);
    out.toBlob((blob) => { if (S.result?.canvas === out) S.result.blob = blob; }, 'image/jpeg', 0.92); // 저장·공유를 누르자마자 쓸 수 있게 미리
    syncUi();
  }

  // ───────── 입력 ─────────
  $('.booth-back').onclick = () => api.close();
  for (const b of root.querySelectorAll('.booth-modes button')) b.onclick = () => setMode(b.dataset.mode);
  $('.booth-3d').onclick = () => { if (S.countdown <= 0) { S.relief = !S.relief; syncUi(); } };
  $('.booth-shutter').onclick = () => {
    if (S.phase !== 'live' || S.countdown > 0) return;
    if (S.live) startCountdown();
    else fileInput.click(); // 기본 카메라로 한 장 찍어 온다
  };
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file || !S.open) return;
    const url = URL.createObjectURL(file);
    try { const img = await loadImage(url); capture({ el: img, w: img.naturalWidth, h: img.naturalHeight, mirror: false }); }
    catch (err) { console.warn(err); toast('사진을 불러오지 못했어요'); }
    finally { URL.revokeObjectURL(url); }
  };
  $('.booth-retake').onclick = restart;
  $('.booth-save').onclick = () => {
    if (!S.result?.blob) return toast('잠시만요, 사진을 만드는 중이에요');
    saveBlob(S.result.blob, S.result.name);
    toast('사진을 저장했어요');
  };
  $('.booth-share').onclick = async () => {
    if (!S.result?.blob) return toast('잠시만요, 사진을 만드는 중이에요');
    try { if (await shareBlob(S.result.blob, S.result.name, { title: '포토카드 셀카' }) === 'copied') toast('링크를 복사했어요'); }
    catch (err) { console.warn(err); toast('공유하지 못했어요'); }
  };

  // 한 컷: 인물을 끌어서 옮기고, 두 손가락·휠로 크기를 바꾼다
  const touches = new Map();
  let pinch = 0;
  const toShot = () => SHOT[S.mode].w / canvas.getBoundingClientRect().width; // 화면 px → 사진 px
  const adjustable = () => S.mode === 'single' && S.phase === 'live' && S.countdown <= 0;
  const zoomBy = (k) => { S.adjust.scale = Math.min(2.2, Math.max(0.45, S.adjust.scale * k)); };
  canvas.addEventListener('pointerdown', (e) => {
    if (!adjustable()) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 캡처가 안 되는 입력도 그대로 진행 */ }
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !tilt.gyro) { // 데스크톱: 마우스 위치로 돌려 본다
      const r = canvas.getBoundingClientRect();
      tilt.hover = true;
      tilt.toYaw = clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1) * MAX_YAW;
      tilt.toPitch = clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1) * MAX_PITCH;
    }
    const prev = touches.get(e.pointerId);
    if (!prev || !adjustable()) return;
    const cur = { x: e.clientX, y: e.clientY };
    touches.set(e.pointerId, cur);
    if (touches.size === 1) {
      const k = toShot();
      S.adjust.dx += (cur.x - prev.x) * k; S.adjust.dy += (cur.y - prev.y) * k;
    } else if (touches.size === 2) {
      const [a, b] = [...touches.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) zoomBy(dist / pinch);
      pinch = dist;
    }
  });
  const lift = (e) => { touches.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointerleave', () => { tilt.hover = false; });
  canvas.addEventListener('wheel', (e) => { if (adjustable()) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.06 : 0.94); } }, { passive: false });

  // ───────── 카메라 ─────────
  async function startCamera() {
    S.live = false;
    if (!navigator.mediaDevices?.getUserMedia) return; // https 가 아니면 여기서 끝: 기본 카메라 방식으로
    try {
      S.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      if (!S.open) return stopCamera();
      video.srcObject = S.stream;
      await video.play();
      S.live = true;
    } catch (err) {
      console.warn('카메라를 열지 못했습니다:', err.name);
    }
  }
  function stopCamera() {
    for (const track of S.stream?.getTracks() ?? []) track.stop();
    S.stream = null; S.live = false; video.srcObject = null;
  }

  const api = {
    get isOpen() { return S.open; },
    /** @param cutout 배경 없는 인물 이미지 경로 · depth 같은 구도의 깊이 맵(있으면 3D 로 그릴 수 있다) · name 파일 이름에 쓸 카드 이름 */
    async open({ cutout, depth = null, name = 'card' }) {
      listenTilt(); // 기다리는 일보다 먼저: 버튼을 누른 그 자리여야 허락 창이 뜬다
      tilt.base = null;
      try { relief ??= createStarRelief(); } catch (err) { console.warn('3D 인물을 쓸 수 없습니다:', err.message); }
      relief?.clear();
      S.open = true; S.cardName = name; S.star = null; S.starCut = null; S.adjust = { dx: 0, dy: 0, scale: 1 };
      restart();
      cancelAnimationFrame(S.raf); S.raf = requestAnimationFrame(frame);
      loadImage(cutout).then(async (img) => {
        if (!S.open) return;
        S.star = img; S.starCut = cutSide(img);
        const dimg = depth && relief ? await loadImage(depth).catch(() => null) : null;
        if (dimg && S.open && S.star === img) relief.setStar(img, dimg);
      }).catch((err) => console.warn(err.message));
      await startCamera();
      syncUi();
    },
    close() {
      if (!S.open) return;
      S.open = false;
      clearInterval(timer); cancelAnimationFrame(S.raf);
      removeEventListener('deviceorientation', onOrient);
      stopCamera();
      onClose();
    },
    debug: { S, capture, setMode, SHOT, tilt, get relief() { return relief; } },
  };
  return api;
}
