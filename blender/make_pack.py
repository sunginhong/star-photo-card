"""부스터 팩(은박 봉투) OBJ 생성기 (Blender 스크립트)

실행:
  blender --background --python blender/make_pack.py -- --out multi-like/pack/models/pack.obj

단위는 cm. 앞장/뒷장 두 장의 촘촘한 면으로 이루어진 베개 모양 봉투.
위아래 압착부(crimp)는 납작하고, 가운데는 카드가 들어 있어 볼록하다.
찢김·말림·톱니 가장자리는 three.js 셰이더가 처리하므로 여기서는 형태와 UV 만 만든다.
재질 그룹: front / back
"""
import argparse
import os
import sys

import bpy


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--width", type=float, default=6.6)
    p.add_argument("--height", type=float, default=11.6)
    p.add_argument("--crimp", type=float, default=0.9, help="위아래 압착부 높이")
    p.add_argument("--bulge", type=float, default=0.28, help="가운데 볼록한 정도(한쪽 면)")
    p.add_argument("--eps", type=float, default=0.006, help="앞장·뒷장 최소 간격의 절반")
    p.add_argument("--nx", type=int, default=72)
    p.add_argument("--ny", type=int, default=96)
    p.add_argument("--out", default="multi-like/pack/models/pack.obj")
    return p.parse_args(argv)


def build(a):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    W, H = a.width, a.height
    hw, hh = W / 2, H / 2
    hb = hh - a.crimp  # 볼록한 몸통의 절반 높이

    def depth(x, y):
        fx = max(0.0, 1.0 - (abs(x) / hw) ** 4) ** 0.6
        t = max(0.0, min(1.0, (hb - abs(y)) / 0.9))
        fy = t * t * (3.0 - 2.0 * t)
        return a.eps + a.bulge * fx * fy

    verts, faces, mat_idx = [], [], []
    for side in (0, 1):  # 0 앞장, 1 뒷장
        base = len(verts)
        for j in range(a.ny + 1):
            y = -hh + H * j / a.ny
            for i in range(a.nx + 1):
                x = -hw + W * i / a.nx
                d = depth(x, y)
                # Blender 에서 앞쪽은 -Y (내보내면 three.js 의 +Z)
                verts.append((x, -d if side == 0 else d, y))
        for j in range(a.ny):
            for i in range(a.nx):
                v0 = base + j * (a.nx + 1) + i
                v1, v2, v3 = v0 + 1, v0 + a.nx + 2, v0 + a.nx + 1
                faces.append((v0, v1, v2, v3) if side == 0 else (v0, v3, v2, v1))
                mat_idx.append(side)

    mesh = bpy.data.meshes.new("pack")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for name in ("front", "back"):
        mesh.materials.append(bpy.data.materials.new(name))
    mesh.polygons.foreach_set("material_index", mat_idx)
    mesh.polygons.foreach_set("use_smooth", [True] * len(faces))

    uv = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            x, _, z = mesh.vertices[mesh.loops[li].vertex_index].co
            u, v = x / W + 0.5, z / H + 0.5
            uv.data[li].uv = (1.0 - u if poly.material_index == 1 else u, v)
    mesh.update()

    # 앞장 법선이 실제로 앞(-Y)을 보는지 확인
    assert mesh.polygons[0].normal.y < 0, "front sheet normal is flipped"
    assert mesh.polygons[len(faces) - 1].normal.y > 0, "back sheet normal is flipped"

    obj = bpy.data.objects.new("pack", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    out = os.path.abspath(a.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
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
    print(f"[make_pack] {out}  {W}x{H}cm crimp={a.crimp} verts={len(verts)}")


if __name__ == "__main__":
    build(parse_args())
