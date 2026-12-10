import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPrismMaterial } from './prism-material.js?v=8';
import { makeFrontArt, makeBackArt, makeHoloMask } from './placeholder-art.js?v=7';
import { loadCardFront } from './card-art.js?v=8';
import { createPackMaterials, MAX_PATH_POINTS } from './pack-material.js?v=9';
import { makePackFront, makePackBack, makePackBump } from './pack-art.js?v=8';
import { TearPath } from './tear-path.js?v=8';
import { RevealFx } from './fx.js?v=9';
import { Sparkles, TearGuide, createShadow } from './ambient.js?v=6';
import { Sfx } from './audio.js?v=9';
import { createBooCards } from './boo-art.js?v=1';
import { TearLight } from './tear-light.js?v=4';
import { saveBlob, shareBlob } from './share.js?v=1';

/**
 * 팩 뜯기 경험. 어떤 화면에든 끼워 넣을 수 있다.
 *
 *   const pack = await createPackExperience({ container, onStage });
 *   pack.show();   // 밀봉된 팩이 아래에서 한 바퀴 돌며 올라온다
 *   pack.hide();   // 멈추고 감춘다
 *
 * 단계(stage): hidden → enter(등장) → pack(밀봉, 뜯기 가능) → reveal(카드 등장 연출) → card(돌려보기)
 * onStage(stage) 로 단계가 바뀔 때마다 알려준다. 안내 문구·닫기 버튼 같은 화면 요소는 부르는 쪽이 맡는다.
 */

// 치수(cm). blender/make_pack.py, make_card.py 의 기본값과 맞춘다.
const PACK = { w: 6.6, h: 11.6 };
const CARD = { w: 5.5, h: 8.5 };
const HW = PACK.w / 2, HH = PACK.h / 2;

const GRAB_OUTSIDE = 0.7;  // 팩 바깥으로 이만큼까지는 잡은 것으로 본다
const LEASH = 0.12;        // 손가락과 찢김 끝 사이의 여유
const ALPHA_MAX = 0.38;    // 벌어지는 각(rad)
const BETA_MAX = 1.35;     // 앞으로 젖혀지는 각(rad)
const ENTER_TIME = 1.25;   // 등장에 걸리는 시간(초)

const asset = (path) => new URL(path, import.meta.url).href;

// 앞면 사진 목록. 팩을 새로 열 때마다 이 중 하나가 랜덤으로 들어간다.
// focusX / focusY: 카드 비율로 자를 때 어디를 중심으로 남길지 (0~1)
// depth: 카드를 기울일 때의 입체감용 깊이 맵 · cutout: 사진찍기에 쓰는 배경 없는 인물 (둘 다 tools/make_cutouts.py 가 만든다)
const CARD_IMAGES = [
  { file: 'card-01.jpg' },
  { file: 'card-02.webp', focusY: 0.42 },
  { file: 'card-03.jpg' },
  { file: 'card-04.jpg' },
  { file: 'card-05.jpg', focusX: 0.62 },
  { file: 'card-06.jpg', focusX: 0.3 },
  { file: 'card-07.jpg', focusX: 0.68 },
].map((c) => {
  const name = c.file.replace(/\.\w+$/, '');
  return { ...c, name, url: asset(`./assets/cards/${c.file}`), depth: asset(`./assets/depth/${name}.png`), cutout: asset(`./assets/cutouts/${name}.png`) };
});

const easeOutCubic = (x) => 1 - (1 - x) ** 3;
const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
// 멈춰 있다가 튀어 나가는 스프링(t: 초). 0.32초에 목표에 닿고, 13%쯤 지나쳤다가(0.47초) 통 하고 자리 잡는다.
// 출발 속도가 0이라 첫 프레임에 훌쩍 건너뛰지 않는다.
const SPRING_Z = 0.55, SPRING_W = 8, SPRING_WD = SPRING_W * Math.sqrt(1 - SPRING_Z * SPRING_Z);
const springFromRest = (t) => 1 - Math.exp(-SPRING_Z * SPRING_W * t)
  * (Math.cos(SPRING_WD * t) + (SPRING_Z * SPRING_W / SPRING_WD) * Math.sin(SPRING_WD * t));
const easeOutQuad = (x) => 1 - (1 - x) * (1 - x);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * @param container   3D 캔버스를 넣을 요소
 * @param onStage     단계가 바뀔 때 불린다
 * @param cardInsets  카드 단계에서 위·아래로 다른 화면 요소(닫기 버튼, 안내 문구, 저장·공유 버튼)가 차지하는 높이(px, container 기준)를
 *                    돌려주는 함수. 카드는 그 사이 남는 공간의 가운데에 놓인다
 * @param onPage      어두운 배경 없이 다른 화면 위에 바로 띄울 때 true. 뒤에 부드러운 그림자를 깔고, 남는 후광은 없앤다
 * @param theme       'star' 연예인 사진 카드 · 'tour' 맛집 투어(마스코트 부가 가게 종류별 옷을 입은 카드, 찢는 틈에서 빛이 샌다)
 * @param specialChance  맛집 투어에서 스페셜 카드가 나올 확률(0~1). 실제로는 선착순 100장이지만 프로토타입에서는 확률로 흉내 낸다
 */
export async function createPackExperience({ container, onStage = () => {}, cardInsets = () => ({ top: 0, bottom: 0 }), onPage = false, theme = 'star', specialChance = 0 }) {
  const tour = theme === 'tour';
  // ───────── 기본 장면 ─────────
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping; // 사진 색을 바래지 않게 유지
  const dom = renderer.domElement;
  dom.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  container.appendChild(dom);

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 300);
  const key = new THREE.DirectionalLight(0xffffff, 1.0);
  key.position.set(4, 6, 8);
  scene.add(key);

  const tanHalf = () => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const fitDist = (w, h, margin) => Math.max(h / 2 / tanHalf(), w / 2 / (tanHalf() * camera.aspect)) * margin;
  const packDist = () => fitDist(PACK.w, PACK.h, 1.45);
  /** 카드가 위·아래 화면 요소 사이 공간에 들어오는 카메라 거리 */
  const cardDist = () => {
    const { top, bottom } = cardInsets(), h = container.clientHeight || 1;
    if (!top && !bottom) return fitDist(CARD.w, CARD.h, 1.4);
    const free = Math.max(0.3, (h - top - bottom) / h); // 화면 높이 중 카드가 쓸 수 있는 비율
    return Math.max(CARD.h / 2 / (tanHalf() * free) * 1.06, CARD.w / 2 / (tanHalf() * camera.aspect) * 1.4);
  };
  /**
   * 화면에 보이는 중심을 위·아래 화면 요소 사이의 가운데로 옮긴다 (k: 0 화면 정중앙 ~ 1 다 옮김).
   * 카메라 자체가 아니라 보이는 창을 옮기는 것이라, 카드를 돌려봐도 그 자리에서 돈다.
   */
  function setShift(k) {
    S.shift = k;
    const w = container.clientWidth, h = container.clientHeight;
    const { top, bottom } = cardInsets();
    const up = ((bottom - top) / 2) * k; // 위로 올릴 양(px)
    if (!w || !h || Math.abs(up) < 0.01) { if (camera.view) camera.clearViewOffset(); return; }
    camera.setViewOffset(w, h, 0, up, w, h);
  }

  // ───────── 상태 ─────────
  const S = {
    stage: 'hidden',
    drag: null,      // { id, grab, offset }  offset 이 없으면 아직 방향을 정하는 중
    vel: 0,          // 찢는 속도(cm/s)
    coast: 0,        // 손을 놓은 뒤 남은 속도
    prevLen: 0,
    t: 0,            // 현재 단계의 경과 시간
    burstDone: false,
    camFrom: new THREE.Vector3(),
    flip: 0,
    shift: 0,        // 카드 단계에서 보이는 중심을 옮긴 정도 (0~1)
    float: 0,        // 둥둥 떠 있는 정도 (0~1)
    idle: 0,         // 둥둥·반짝이용 시계
    special: false,  // 이번 팩에 스페셜 카드가 들었는가 (뜯기 전에는 겉으로 드러나지 않는다)
    goldCue: false,  // 찢는 틈의 빛이 금빛으로 물들기 시작했는가
    gold: 0,         // 금빛으로 물든 정도 (0~1)
    flare: 0,        // 물드는 순간의 번쩍임
  };
  const setStage = (stage) => { S.stage = stage; S.t = 0; onStage(stage); };
  const tear = new TearPath(HW, HH, MAX_PATH_POINTS);
  const SIDES = ['plus', 'minus'];
  let bodySide = null; // 카드를 품고 제자리에 남는 큰 조각 ('plus' | 'minus')
  const piece = { // 찢는 선 양쪽 조각의 상태
    plus: { share: 0.5, open: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3() },
    minus: { share: 0.5, open: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3() },
  };

  // ───────── 모델 ─────────
  const loader = new OBJLoader();
  const [packObj, cardObj, loadedArts] = await Promise.all([
    loader.loadAsync(asset('./models/pack.obj')),
    loader.loadAsync(asset('./models/card.obj')),
    tour ? createBooCards()
      : Promise.all(CARD_IMAGES.map((c) => loadCardFront(c.url, c).then((art) => ({ ...art, info: c })).catch((err) => { console.warn(err.message); return null; }))),
  ]);
  const cardArts = loadedArts.filter(Boolean);
  if (!cardArts.length) cardArts.push({ map: makeFrontArt(), holoMask: makeHoloMask() }); // 사진이 하나도 없으면 임시 그래픽
  let cardIndex = -1;
  let made = { index: -1, promise: null }; // 저장·공유용으로 만들어 둔 카드 이미지

  const cardMats = {
    front: createPrismMaterial(cardArts[0]),
    back: new THREE.MeshStandardMaterial({ map: makeBackArt(), roughness: 0.85 }),
    edge: new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.7 }),
  };
  cardObj.traverse((c) => {
    if (c.isMesh) c.material = c.material.map((m) => cardMats[m.name] ?? cardMats.edge);
  });
  const card = new THREE.Group();
  card.add(cardObj);
  const holo = cardMats.front.userData.holo;

  // 팩 안에 든 카드는 은박이 그려진 자리에는 그리지 않는다. 은박은 셰이더에서 휘고 접히는데 카드는 제자리라,
  // 깊이만으로 가리면 휜 은박이 카드 뒤로 넘어간 자리에서 카드가 은박을 뚫고 나온다.
  // 그래서 팩이 먼저 제 자리를 스텐실에 찍고(1), 카드는 그 뒤에 스텐실이 비어 있는 곳에만 그린다.
  function setCardUnderFoil(on) {
    for (const m of Object.values(cardMats)) { m.stencilWrite = on; m.stencilFunc = THREE.NotEqualStencilFunc; m.stencilRef = 1; }
    cardObj.traverse((c) => { if (c.isMesh) c.renderOrder = on ? 1 : 0; });
  }

  // 팩: 같은 형상을 찢는 선의 왼쪽(plus)·오른쪽(minus) 조각으로 두 번 그린다
  const packMats = createPackMaterials({
    frontMap: makePackFront(theme), backMap: makePackBack(), bumpMap: makePackBump(), halfH: HH,
  });
  const U = packMats.uniforms;
  U.uPath.value = tear.flat;
  let packSrc;
  packObj.traverse((c) => { if (c.isMesh) packSrc = c; });
  const groupNames = packSrc.material.map((m) => m.name);

  const pack = new THREE.Group();
  for (const side of SIDES) {
    const mesh = new THREE.Mesh(packSrc.geometry, groupNames.map((n) => packMats.sides[side][n]));
    for (const m of mesh.material) { m.stencilWrite = true; m.stencilRef = 1; m.stencilZPass = THREE.ReplaceStencilOp; } // 은박이 그려진 자리 표시
    mesh.frustumCulled = false; // 셰이더에서 벌어지므로 원래 경계를 벗어난다
    const pivot = new THREE.Group(); // 다 찢긴 뒤 조각이 제 무게중심으로 돌며 날아가게 하는 축
    pivot.add(mesh);
    pack.add(pivot);
    Object.assign(piece[side], { mesh, pivot, u: packMats.sides[side].uniforms });
  }
  const floater = new THREE.Group(); // 밀봉된 팩이 둥둥 떠 있게 하는 바깥 틀 (찢을 때 끌려가는 움직임과 섞이지 않게 따로 둔다)
  floater.add(pack);
  scene.add(floater);

  const fx = new RevealFx(scene, { haloRest: onPage ? 0 : 0.18 });
  const sparkles = new Sparkles(scene);
  const shadow = onPage ? createShadow(scene) : null;
  const guide = new TearGuide(pack, { halfW: HW, halfH: HH, lineY: HH - 0.9 });
  const light = tour ? new TearLight(pack, MAX_PATH_POINTS, { halfW: HW, halfH: HH, cardHalfW: CARD.w / 2, cardHalfH: CARD.h / 2 }) : null; // 찢는 틈에서 새는 빛
  const sfx = new Sfx();

  /** 다음 팩에 들어갈 카드를 랜덤으로 고른다 (직전과 같은 사진은 피한다). want 가 있으면 그 종류(맛집 투어의 가게 종류)의 카드로 정한다 */
  function pickCard(want) {
    let i = Math.floor(Math.random() * cardArts.length);
    if (cardArts.length > 1 && i === cardIndex) i = (i + 1 + Math.floor(Math.random() * (cardArts.length - 1))) % cardArts.length;
    const wanted = want ? cardArts.findIndex((a) => a.info?.outfit === want) : -1;
    if (wanted >= 0) i = wanted;
    cardIndex = i;
    made = { index: -1, promise: null };
    S.special = tour && Math.random() < specialChance;
    if (tour) { // 스페셜 여부와 일련번호는 팩마다 새로 정해지므로 카드를 다시 그린다
      cardArts[i].paint({ special: S.special, serial: 1 + Math.floor(Math.random() * 100) });
      for (const tex of [cardArts[i].map, cardArts[i].holoMask, cardArts[i].depthMap]) renderer.initTexture(tex);
    }
    cardMats.front.map = cardArts[i].map;
    holo.uHoloMask.value = cardArts[i].holoMask;
    holo.uDepthMap.value = cardArts[i].depthMap ?? null;
    holo.uUseDepth.value = cardArts[i].depthMap ? 1 : 0;
  }

  /** 밀봉된 새 팩 상태로 되돌린다 */
  function resetPack(want) {
    pickCard(want);
    Object.assign(S, { drag: null, vel: 0, coast: 0, prevLen: 0, burstDone: false, flip: 0, float: 0, goldCue: false, gold: 0, flare: 0 });
    light?.reset(); U.uGlowAmt.value = 0;
    fx.setGold(S.special);
    floater.position.set(0, 0, 0); floater.rotation.set(0, 0, 0);
    guide.reset();
    tear.reset();
    U.uCount.value = 0; U.uLen.value = 0; U.uFree.value = 0; U.uChord.value.set(1, 0);
    for (const side of SIDES) {
      const p = piece[side];
      p.share = 0.5; p.open = 0; p.u.uAlpha.value = 0; p.u.uBeta.value = 0;
      bodySide = null;
      p.pivot.visible = true; p.pivot.position.set(0, 0, 0); p.pivot.rotation.set(0, 0, 0);
      p.mesh.position.set(0, 0, 0);
    }
    pack.visible = true; pack.position.set(0, 0, 0); pack.rotation.set(0, 0, 0); pack.scale.setScalar(1);
    pack.add(card); card.position.set(0, 0, 0); card.rotation.set(0, 0, 0); card.scale.setScalar(1);
    setCardUnderFoil(true);
    holo.uIntensity.value = holoRest();
    fx.reset();
    camera.position.set(0, 0, packDist());
    setShift(0);
    controls.enabled = false;      // 등장 중에는 아무것도 못 한다
    controls.enableRotate = false; // 밀봉 상태에서는 돌려볼 수 없다
    dom.style.cursor = '';
  }

  // ───────── 뜯기 입력 ─────────
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  /** 포인터가 가리키는 팩 평면 위의 좌표(cm) */
  function pointerOnPack(e) {
    const r = dom.getBoundingClientRect(); // 바깥 틀이 확대·축소돼 있어도 실제 보이는 크기 기준
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const inv = pack.matrixWorld.clone().invert();
    const o = raycaster.ray.origin.clone().applyMatrix4(inv);
    const d = raycaster.ray.direction.clone().transformDirection(inv);
    if (Math.abs(d.z) < 1e-5) return null;
    const k = -o.z / d.z;
    return k > 0 ? { x: o.x + d.x * k, y: o.y + d.y * k } : null;
  }

  /** 이 지점을 잡으면 찢기가 되는가 */
  function canGrab(p) {
    if (!p) return false;
    // 팩 어디를 잡아도 된다. 찢다 만 팩도 아무 데나 잡고 끌면 찢김 끝이 그만큼 따라 움직인다
    return Math.abs(p.x) <= HW + GRAB_OUTSIDE && Math.abs(p.y) <= HH + GRAB_OUTSIDE;
  }

  // OrbitControls 보다 먼저 등록한다
  dom.addEventListener('pointerdown', (e) => {
    if (S.stage !== 'pack' || e.button !== 0) return;
    const p = pointerOnPack(e);
    if (!canGrab(p)) return;
    e.stopImmediatePropagation();
    try { dom.setPointerCapture(e.pointerId); } catch { /* 캡처가 안 되는 입력도 그대로 진행 */ }
    sfx.ensure();
    S.coast = 0;
    S.drag = { id: e.pointerId, grab: p, offset: null };
    if (tear.active && tear.len > 0) S.drag.offset = { x: tear.tip.x - p.x, y: tear.tip.y - p.y }; // 이어서 찢기
    dom.style.cursor = 'grabbing';
  }, true);

  dom.addEventListener('pointermove', (e) => {
    if (S.stage !== 'pack') return;
    const p = pointerOnPack(e);
    if (!S.drag) { dom.style.cursor = canGrab(p) ? 'grab' : ''; return; }
    if (e.pointerId !== S.drag.id || !p) return;

    if (!S.drag.offset) { // 처음 움직인 방향을 보고, 그 반대편 가장자리에서 찢김을 시작한다
      const vx = p.x - S.drag.grab.x, vy = p.y - S.drag.grab.y;
      if (Math.hypot(vx, vy) < 0.2) return;
      const start = tear.startPointFor(S.drag.grab, vx, vy);
      tear.start(start);
      S.drag.offset = { x: start.x - S.drag.grab.x, y: start.y - S.drag.grab.y };
      S.prevLen = 0;
    }
    tear.advance({ x: p.x + S.drag.offset.x, y: p.y + S.drag.offset.y }, LEASH);
  });

  function endDrag(e) {
    if (!S.drag || e.pointerId !== S.drag.id) return;
    S.drag = null;
    S.coast = Math.min(S.vel, 36); // 놓는 순간의 속도만큼 조금 더 찢어진다 (세게 채도 최대 4cm)
    dom.style.cursor = '';
  }
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', endDrag);
  dom.addEventListener('dblclick', () => { if (S.stage === 'card') S.flip += Math.PI; });

  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = false;   // 카드는 돌리기만 한다 (확대·축소 없음)

  // ───────── 단계 진행 ─────────
  /** 등장: 화면 아래에서 한 바퀴 돌며 올라온다 */
  function updateEnter(dt) {
    const t = (S.t += dt);
    const x = clamp01(t / ENTER_TIME);
    const below = camera.position.length() * tanHalf() + HH + 1; // 화면 아래로 완전히 벗어나는 높이
    // 뿅! 작게 튀어 올라 가운데를 살짝 지나쳤다가 통 하고 자리 잡는다
    const k = springFromRest(t), spin = easeOutQuad(clamp01(t / 1.05));
    pack.position.y = -below * (1 - k);
    pack.scale.setScalar(0.35 + 0.65 * k);
    pack.rotation.y = Math.PI * 2 * (1 - spin); // 한 바퀴
    pack.rotation.z = 0.12 * (1 - spin);
    if (x >= 1) {
      pack.position.set(0, 0, 0); pack.rotation.set(0, 0, 0); pack.scale.setScalar(1);
      controls.enabled = true;
      setStage('pack');
    }
  }

  function updateTear(dt) {
    // 손을 놓은 뒤의 관성: 가던 방향으로 조금 더 찢어진다
    if (!S.drag && S.coast > 0.5 && tear.dir && !tear.done) {
      tear.advance({ x: tear.tip.x + tear.dir.x * S.coast * dt, y: tear.tip.y + tear.dir.y * S.coast * dt });
      S.coast *= Math.exp(-9 * dt);
    }

    const grown = Math.max(0, tear.len - S.prevLen);
    S.prevLen = tear.len;
    S.vel = THREE.MathUtils.lerp(S.vel, grown / dt, 0.4);
    sfx.setTear(S.vel / 22);
    const pull = Math.min(S.vel, 45) / 45;

    U.uCount.value = tear.count;
    U.uLen.value = tear.len;
    if (tear.count >= 2) {
      const a = tear.pts[0], c = U.uChord.value;
      c.set(tear.tip.x - a.x, tear.tip.y - a.y);
      if (c.lengthSq() > 1e-6) c.normalize(); else c.set(1, 0);

      // 작은 조각만 벌어지고, 큰 조각(몸통)은 제자리다. 몸통이 움직이면 안에 든 카드가 봉지 밖으로 비어져 나온다.
      // 두 조각이 비슷할 때 몸통이 왔다 갔다 하지 않도록, 한 번 정한 몸통은 반대쪽이 확실히 커져야 바뀐다
      if (grown > 0) {
        const m = tear.measure();
        if (!bodySide) bodySide = m.plus.area >= m.minus.area ? 'plus' : 'minus';
        else if (m[bodySide].area < 0.44) bodySide = bodySide === 'plus' ? 'minus' : 'plus';
        piece.plus.share = bodySide === 'plus' ? 0 : 1;
        piece.minus.share = 1 - piece.plus.share;
      }
      const open = smooth(0.2, 3.5, tear.len) * (1 + 0.35 * pull);
      for (const side of SIDES) {
        const p = piece[side];
        p.open += (open * p.share - p.open) * Math.min(1, dt * 10);
        p.u.uAlpha.value = ALPHA_MAX * p.open;
        p.u.uBeta.value = BETA_MAX * p.open;
      }
    }

    // 당기는 힘에 팩이 살짝 끌려간다
    const k = Math.min(1, dt * 12), d = tear.dir ?? { x: 0, y: 0 };
    pack.position.x += (d.x * pull * 0.3 - pack.position.x) * k;
    pack.position.y += (d.y * pull * 0.3 - pack.position.y) * k;
    pack.rotation.z += (-d.x * pull * 0.05 - pack.rotation.z) * k;

    if (light) updateLight(dt);
    if (tear.done) startReveal();
  }

  /** 찢는 틈의 빛. 처음에는 누구나 흰빛이고, 스페셜이 든 팩은 절반쯤 찢었을 때 금빛으로 물든다 */
  function updateLight(dt) {
    if (S.special && !S.goldCue && tear.dir && tear.len > 0) {
      // 얼마나 찢었나: 지금 방향으로 계속 갔을 때 반대편 가장자리까지 남은 거리로 가늠한다
      const edge = tear.exitPoint(tear.tip, { x: tear.tip.x + tear.dir.x * 100, y: tear.tip.y + tear.dir.y * 100 });
      const left = Math.hypot(edge.x - tear.tip.x, edge.y - tear.tip.y);
      if (tear.len / (tear.len + left) > 0.45) { S.goldCue = true; S.flare = 1; sfx.shimmer(); }
    }
    S.gold += ((S.goldCue ? 1 : 0) - S.gold) * Math.min(1, dt * 4);
    S.flare *= Math.exp(-3.5 * dt);
    const level = smooth(0.05, 1.0, tear.len);
    light.update(tear, { level, open: smooth(0.2, 3.5, tear.len), gold: S.gold, flare: S.flare });
    TearLight.colorFor(S.gold, U.uGlow.value); // 은박의 찢긴 가장자리와 안쪽 면도 같은 색 빛을 받는다
    U.uGlowAmt.value = level * (1 + 0.6 * S.flare);
  }

  function startReveal() {
    S.drag = null; S.burstDone = false;
    S.float = 0; floater.position.set(0, 0, 0); floater.rotation.set(0, 0, 0);
    controls.enabled = false;
    dom.style.cursor = '';
    sfx.setTear(0); sfx.rip();
    U.uCount.value = tear.count; U.uLen.value = tear.len;

    // 두 조각은 서로 반대쪽으로 갈라져 날아간다. 가벼운 조각이 더 멀리 튄다
    const m = tear.measure();
    const away = new THREE.Vector2(m.plus.cx - m.minus.cx, m.plus.cy - m.minus.cy);
    if (away.lengthSq() < 1e-6) away.set(0, 1);
    away.normalize();
    const chord = U.uChord.value;
    for (const side of SIDES) {
      const p = piece[side], c = m[side], sign = side === 'plus' ? 1 : -1;
      p.pivot.position.set(c.cx, c.cy, 0);
      p.mesh.position.set(-c.cx, -c.cy, 0);
      const speed = 5 + 10 * p.share + Math.min(S.vel, 40) * 0.12;
      p.vel.set(away.x * sign * speed, away.y * sign * speed + 4, 2 + 4 * p.share);
      const turn = Math.sign(chord.x * away.y * sign - chord.y * away.x * sign) || 1;
      p.spin.set(0.8 * sign, 1.2 * sign, turn * (0.8 + 2.4 * p.share));
    }

    scene.attach(card); // 카드를 팩에서 분리
    card.position.set(0, 0, 0); card.rotation.set(0, 0, 0);
    S.camFrom.copy(camera.position);
    setStage('reveal');
  }

  const camTo = new THREE.Vector3();
  function updateReveal(dt) {
    const t = (S.t += dt);
    U.uFree.value = clamp01(t / 0.12);
    if (light) { // 조각이 날아가며 빛도 꺼진다
      light.update(tear, { level: 1 - clamp01(t / 0.2), open: 1, gold: S.gold });
      U.uGlowAmt.value = 1 - clamp01(t / 0.5);
    }

    let anyVisible = false;
    for (const side of SIDES) {
      const p = piece[side];
      if (!p.pivot.visible) continue;
      p.vel.y -= 34 * dt;
      p.pivot.position.addScaledVector(p.vel, dt);
      p.pivot.rotation.x += p.spin.x * dt;
      p.pivot.rotation.y += p.spin.y * dt;
      p.pivot.rotation.z += p.spin.z * dt;
      if (p.pivot.position.y < -60) p.pivot.visible = false; else anyVisible = true;
    }
    if (!anyVisible && pack.visible) { pack.visible = false; setCardUnderFoil(false); }

    // 1) 카드가 톡 솟고  2) 한 바퀴 돌며 가운데로
    const a = clamp01((t - 0.1) / 0.35);
    const b = clamp01((t - 0.45) / 0.85);
    card.position.y = THREE.MathUtils.lerp(easeOutCubic(a) * 2.4, 0, easeInOutCubic(b));
    card.rotation.y = a >= 1 ? Math.PI * 2 * (1 - easeOutCubic(b)) : 0;
    card.scale.setScalar(1 + 0.2 * Math.sin(Math.PI * b) * (1 - b));

    if (!S.burstDone && t >= 0.45) { // 짠!
      S.burstDone = true;
      fx.burst();
      sfx.reveal();
    }
    holo.uIntensity.value = holoRest() + (S.burstDone ? 1.8 * Math.exp(-(t - 0.45) * 2.5) : 0);

    // 카메라는 정면으로 돌아오며 카드 크기에 맞춘다
    const c = easeInOutCubic(clamp01((t - 0.1) / 1.0));
    camTo.set(0, 0, 1);
    const dirNow = S.camFrom.clone().normalize().lerp(camTo, c).normalize();
    camera.position.copy(dirNow).multiplyScalar(THREE.MathUtils.lerp(S.camFrom.length(), cardDist(), c));
    setShift(c); // 같은 흐름으로 버튼 위 공간의 가운데로 옮겨 간다

    if (t >= 1.7) {
      pack.visible = false; setCardUnderFoil(false);
      card.position.set(0, 0, 0); card.rotation.set(0, 0, 0); card.scale.setScalar(1);
      controls.enabled = true;
      controls.enableRotate = true; // 개봉된 카드는 돌려볼 수 있다
      setShift(1);
      cardImage(); // 저장·공유 버튼을 누르자마자 쓸 수 있게 미리 만들어 둔다
      setStage('card');
    }
  }

  function updateCard(dt) {
    // 카드는 제자리에서 위아래로만 살짝 떠 있다. 스스로 돌지는 않으므로 프리즘 색은 보는 각도(드래그)로만 변한다.
    S.t += dt;
    card.position.y = Math.sin(S.t * 1.6) * 0.1;
    card.rotation.y += (S.flip - card.rotation.y) * Math.min(1, dt * 6);
    holo.uIntensity.value += (holoRest() - holo.uIntensity.value) * Math.min(1, dt * 3);
  }
  /** 프리즘의 평소 세기. 스페셜 카드는 조금 더 강하다 */
  function holoRest() { return S.special ? 1.5 : 1; }

  /** 늘 살아 있는 것들: 둥둥 떠 있기, 뜯는 곳 안내, 주변 반짝이, 뒤 그림자 */
  function updateAmbient(dt) {
    S.idle += dt;
    // 밀봉된 팩은 손대지 않는 동안 둥둥 떠 있다. 잡으면 바로 가라앉고, 찢다 만 팩은 조금만 움직인다
    const idle = S.stage === 'pack' && !S.drag && S.coast <= 0.5;
    const want = idle ? (tear.len > 0 ? 0.35 : 1) : 0;
    S.float += (want - S.float) * Math.min(1, dt * (want > S.float ? 2.5 : 12));
    const a = S.float, t = S.idle;
    floater.position.y = Math.sin(t * 1.7) * 0.16 * a;
    floater.rotation.set(Math.sin(t * 0.9 + 1) * 0.05 * a, Math.sin(t * 1.1) * 0.14 * a, Math.sin(t * 0.7) * 0.02 * a);

    guide.update(dt, S.stage === 'pack' && !S.drag && tear.len === 0);

    const cardLike = S.stage === 'reveal' || S.stage === 'card';
    sparkles.update(dt, camera, S.stage === 'pack' || S.stage === 'card' ? 1 : 0,
      cardLike ? { hw: CARD.w / 2, hh: CARD.h / 2 } : { hw: HW, hh: HH });

    if (shadow) { // 물체 뒤(카메라 반대편)에 깔린다. 팩과 함께 올라오고, 카드가 나오면 카드 크기로 줄어든다
      const on = S.stage === 'hidden' ? 0 : S.stage === 'enter' ? clamp01(S.t / 0.35) : 1;
      const c = S.stage === 'card' ? 1 : S.stage === 'reveal' ? easeInOutCubic(clamp01(S.t / 1.2)) : 0;
      shadow.material.opacity = 0.8 * on;
      shadow.scale.set(THREE.MathUtils.lerp(10.5, 9, c), THREE.MathUtils.lerp(16.5, 13, c), 1);
      shadow.position.copy(camera.position).normalize().multiplyScalar(-2);
      if (!cardLike) shadow.position.y += pack.position.y + floater.position.y;
    }
  }

  // ───────── 크기 맞춤 ─────────
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    setShift(S.shift);
    const d = S.stage === 'card' ? cardDist() : packDist();
    if (S.stage !== 'reveal') camera.position.setLength(d);
    controls.minDistance = d * 0.6;
    controls.maxDistance = d * 2.2;
    if (S.stage === 'hidden') renderer.render(scene, camera); // 실제 크기의 그리기 버퍼도 등장 전에 미리 만들어 둔다
  }
  new ResizeObserver(resize).observe(container);

  // ───────── 실행 ─────────
  const clock = new THREE.Clock();
  function frame() {
    const dt = Math.max(1e-3, Math.min(clock.getDelta(), 0.05));
    if (S.stage === 'enter') updateEnter(dt);
    else if (S.stage === 'pack') updateTear(dt);
    else if (S.stage === 'reveal') updateReveal(dt);
    else if (S.stage === 'card') updateCard(dt);
    updateAmbient(dt);
    fx.update(dt, camera);
    controls.update();
    renderer.render(scene, camera);
  }

  // 첫 등장과 첫 "짠!" 에서 끊기지 않도록, 셰이더 컴파일과 텍스처 올리기를 화면에 나오기 전에 미리 해 둔다
  for (const a of cardArts) for (const tex of [a.map, a.holoMask, a.depthMap]) if (tex) renderer.initTexture(tex);
  resetPack();
  const hiddenNow = [];
  scene.traverse((o) => { if (!o.visible) { hiddenNow.push(o); o.visible = true; } });
  renderer.render(scene, camera);
  for (const o of hiddenNow) o.visible = false;

  return {
    get stage() { return S.stage; },
    /**
     * 밀봉된 새 팩이 화면 아래에서 한 바퀴 돌며 올라온다. 사용자 입력(클릭) 안에서 부르면 소리도 난다.
     * @param card 맛집 투어에서 이 팩에 들어갈 카드의 가게 종류('chinese' · 'korean' · 'japanese'). 없으면 랜덤
     */
    show({ card } = {}) {
      resize();
      resetPack(card);
      updateEnterStart();
      setStage('enter');
      sfx.ensure();
      sfx.pop(); // 뿅
      clock.getDelta();
      renderer.setAnimationLoop(frame);
    },
    /** 소리를 미리 켠다. 팩이 사용자 입력과 떨어진 시점에 등장할 때(예: 영수증 확인이 끝난 뒤), 그 전의 버튼 클릭 안에서 불러 둔다 */
    unlockAudio() { sfx.ensure(); },
    /** 다른 화면이 위를 덮는 동안 그리기를 멈춘다 / 다시 그린다 (상태는 그대로) */
    pause() { renderer.setAnimationLoop(null); },
    resume() { if (S.stage !== 'hidden') { clock.getDelta(); renderer.setAnimationLoop(frame); } },
    hide() {
      renderer.setAnimationLoop(null);
      sfx.setTear(0);
      S.drag = null;
      setStage('hidden');
    },
    cardImage,
    /** 지금 나온 카드의 정보: { name, cutout(배경 없는 인물 이미지 경로), ... }. 맛집 투어 카드는 special · serial 도 있다 */
    get cardInfo() { return cardArts[cardIndex]?.info ?? null; },
    /** 지금 나온 카드를 PNG 파일로 내려받는다 */
    async saveCard() {
      const { blob, name } = await cardImage();
      saveBlob(blob, name);
    },
    /** 지금 나온 카드를 공유한다. 결과는 share.js 의 shareBlob 과 같다 ('shared' · 'cancelled' · 'copied') */
    async shareCard(options) {
      const { blob, name } = await cardImage(); // 카드가 나올 때 미리 만들어 둔 것이라 바로 끝난다
      return shareBlob(blob, name, options);
    },
    debug: { S, U, tear, piece, pack, card, camera, cardArts, get cardIndex() { return cardIndex; } },
  };

  /** 지금 나온 카드의 앞면 이미지(모서리가 둥근 PNG). 같은 카드는 한 번만 만든다 */
  function cardImage() {
    if (made.index !== cardIndex) made = { index: cardIndex, promise: makeCardImage() };
    return made.promise;
  }
  function makeCardImage() {
    const src = cardArts[cardIndex].map.image;
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d');
    ctx.beginPath();
    ctx.roundRect(0, 0, c.width, c.height, c.width * (0.3 / CARD.w)); // 카드 모델의 모서리 반지름과 같은 비율
    ctx.clip();
    ctx.drawImage(src, 0, 0);
    const info = cardArts[cardIndex].info;
    const name = tour ? `${info.name}${info.special ? `-special-${String(info.serial).padStart(3, '0')}` : ''}.png` : `photocard-${String(cardIndex + 1).padStart(2, '0')}.png`;
    return new Promise((resolve, reject) => c.toBlob((blob) => (blob ? resolve({ blob, name }) : reject(new Error('카드 이미지를 만들지 못했습니다'))), 'image/png'));
  }

  function updateEnterStart() { // 첫 프레임이 그려지기 전에 화면 밖에 둔다
    pack.position.y = -(camera.position.length() * tanHalf() + HH + 1);
    pack.rotation.y = Math.PI * 2;
    pack.scale.setScalar(0.35);
  }
}
