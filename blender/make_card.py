"""포토카드 OBJ 생성기 (Blender 스크립트)

실행:
  blender --background --python blender/make_card.py -- \
      --width 5.5 --height 8.5 --thickness 0.08 --radius 0.3 --out multi-like/pack/models/card.obj

단위는 cm. 카드는 앞면이 three.js 기준 +Z 를 보도록 내보낸다.
재질 그룹: front / back / edge (three.js 에서 이름으로 재질을 배정)
"""
import argparse
import math
import os
import sys

import bmesh
import bpy


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--width", type=float, default=5.5)
    p.add_argument("--height", type=float, default=8.5)
    p.add_argument("--thickness", type=float, default=0.08)
    p.add_argument("--radius", type=float, default=0.3)
    p.add_argument("--segments", type=int, default=12, help="모서리 하나당 분할 수")
    p.add_argument("--out", default="multi-like/pack/models/card.obj")
    return p.parse_args(argv)


def outline(w, h, r, seg):
    """둥근 사각형 외곽선 (x, z) 점 목록, 반시계 방향."""
    r = max(0.0, min(r, w / 2, h / 2))
    hw, hh = w / 2, h / 2
    corners = [  # (중심 x, 중심 z, 시작 각도)
        (hw - r, hh - r, 0.0),
        (-hw + r, hh - r, 90.0),
        (-hw + r, -hh + r, 180.0),
        (hw - r, -hh + r, 270.0),
    ]
    pts = []
    for cx, cz, a0 in corners:
        if r == 0.0:
            pts.append((cx, cz))
            continue
        for i in range(seg + 1):
            a = math.radians(a0 + 90.0 * i / seg)
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return pts


def build(args):
    bpy.ops.wm.read_factory_settings(use_empty=True)

    w, h, t = args.width, args.height, args.thickness
    pts = outline(w, h, args.radius, args.segments)

    mesh = bpy.data.meshes.new("card")
    obj = bpy.data.objects.new("card", mesh)
    bpy.context.scene.collection.objects.link(obj)
    for name in ("front", "back", "edge"):
        mesh.materials.append(bpy.data.materials.new(name))

    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    # Blender: 앞면은 -Y 쪽 (내보낼 때 three.js 의 +Z 가 된다)
    front = [bm.verts.new((x, -t / 2, z)) for x, z in pts]
    back = [bm.verts.new((x, t / 2, z)) for x, z in pts]

    f_front = bm.faces.new(front)
    f_front.material_index = 0
    f_back = bm.faces.new(list(reversed(back)))
    f_back.material_index = 1

    n = len(pts)
    sides = []
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((front[i], back[i], back[j], front[j]))
        f.material_index = 2
        f.smooth = True
        sides.append(f)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

    # UV: 앞면은 그대로, 뒷면은 좌우 반전(뒤집어 봤을 때 이미지가 바로 보이게)
    for f in bm.faces:
        for loop in f.loops:
            x, _, z = loop.vert.co
            u, v = x / w + 0.5, z / h + 0.5
            if f.material_index == 1:
                u = 1.0 - u
            loop[uv].uv = (u, v)

    bm.to_mesh(mesh)
    bm.free()

    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.wm.obj_export(
        filepath=out,
        export_selected_objects=True,
        export_uv=True,
        export_normals=True,
        export_materials=True,
        export_triangulated_mesh=True,
        forward_axis="NEGATIVE_Z",
        up_axis="Y",
    )
    print(f"[make_card] {out}  {w}x{h}x{t}cm r={args.radius}cm")


if __name__ == "__main__":
    build(parse_args())
