"""인물 매트로 셀카용 누끼와 카드 입체감용 깊이 맵을 만든다.

  swift tools/make_mattes.swift multi-like/pack/assets/cards <매트 폴더>
  python3 tools/make_cutouts.py multi-like/pack/assets/cards <매트 폴더> multi-like/pack/assets

출력:
  assets/cutouts/<이름>.png  배경이 투명한 인물 (인물 영역만 남기고 잘라냄, 긴 변 최대 1000px)
  assets/depth/<이름>.png    깊이 맵 (원본과 같은 구도, 긴 변 512px). 흰색 = 앞(인물), 검정 = 뒤(배경)
  assets/cutouts/<이름>-depth.png  누끼와 같은 구도로 자른 깊이 맵 (긴 변 320px). 사진찍기의 입체 인물용

깊이는 추정 모델 없이 매트만으로 만든다: 인물 윤곽에서 안쪽으로 갈수록 둥글게 솟는 부조(베개 모양)에,
몸의 가운데 덩어리가 조금 더 앞으로 나오도록 넓게 흐린 값을 더한다.
"""
import glob
import os
import sys

import cv2
import numpy as np
from PIL import Image

cards_dir, mattes_dir, out_dir = sys.argv[1:4]
os.makedirs(f"{out_dir}/cutouts", exist_ok=True)
os.makedirs(f"{out_dir}/depth", exist_ok=True)

for path in sorted(glob.glob(f"{cards_dir}/*")):
    if os.path.isdir(path):
        continue
    name = os.path.splitext(os.path.basename(path))[0]
    rgb = np.asarray(Image.open(path).convert("RGB"))
    h, w = rgb.shape[:2]

    # 앞쪽 물체 매트를 쓴다 (여러 명·소품까지 잡힌다). 없으면 사람 매트
    matte_path = next((p for p in (f"{mattes_dir}/{name}-fg.png", f"{mattes_dir}/{name}-person.png") if os.path.exists(p)), None)
    if not matte_path:
        print(f"{name}: 매트 없음, 건너뜀")
        continue
    matte = np.asarray(Image.open(matte_path).convert("L").resize((w, h), Image.LANCZOS), dtype=np.float32) / 255
    solid = (matte > 0.5).astype(np.uint8)

    # ── 누끼 ──
    alpha = cv2.GaussianBlur(matte, (0, 0), max(0.6, min(w, h) / 700))           # 가장자리를 살짝 부드럽게
    alpha = np.clip((alpha - 0.08) / 0.84, 0, 1)                                  # 배경 색이 비치는 옅은 테두리를 깎는다
    ys, xs = np.where(alpha > 0.03)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    rgba = np.dstack([rgb, (alpha * 255).astype(np.uint8)])[y0:y1, x0:x1]
    cut = Image.fromarray(rgba)
    scale = min(1.0, 1000 / max(cut.size))
    if scale < 1:
        cut = cut.resize((round(cut.width * scale), round(cut.height * scale)), Image.LANCZOS)
    cut.save(f"{out_dir}/cutouts/{name}.png", optimize=True)

    # ── 깊이 맵 ──
    dist = cv2.distanceTransform(solid, cv2.DIST_L2, 5)
    r = np.clip(dist / (0.16 * min(w, h)), 0, 1)
    pillow = np.sqrt(1 - (1 - r) ** 2)                                            # 윤곽에서 둥글게 솟는다
    broad = cv2.GaussianBlur(matte, (0, 0), 0.14 * min(w, h))                     # 몸 가운데 덩어리
    depth = matte * (0.5 + 0.32 * pillow + 0.18 * broad)
    depth = cv2.GaussianBlur(depth, (0, 0), max(1.0, min(w, h) / 220))
    k = 512 / max(w, h)
    small = cv2.resize(depth, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)
    Image.fromarray((np.clip(small, 0, 1) * 255).astype(np.uint8)).save(f"{out_dir}/depth/{name}.png", optimize=True)

    # 누끼와 같은 구도의 깊이 맵: 윤곽이 뒤로 말려 들어가지 않게 조금 더 넓게 흐린다
    crop = cv2.GaussianBlur(depth, (0, 0), max(1.5, min(w, h) / 120))[y0:y1, x0:x1]
    kc = 320 / max(crop.shape)
    crop = cv2.resize(crop, (round(crop.shape[1] * kc), round(crop.shape[0] * kc)), interpolation=cv2.INTER_AREA)
    Image.fromarray((np.clip(crop, 0, 1) * 255).astype(np.uint8)).save(f"{out_dir}/cutouts/{name}-depth.png", optimize=True)

    print(f"{name}: 누끼 {cut.width}x{cut.height}, 깊이 {small.shape[1]}x{small.shape[0]} (인물 비율 {matte.mean():.2f})")
