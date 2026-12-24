# Blender 5.x batch script: convert game GLB models to FBX for Unreal Engine import.
# Usage: blender --background --python scripts/blender_to_fbx.py -- <src.glb> <dst.fbx> [<src2.glb> <dst2.fbx> ...]
import bpy
import sys
import os

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
pairs = [(argv[i], argv[i + 1]) for i in range(0, len(argv) - 1, 2)]

for src, dst in pairs:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in meshes:
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        try:
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        except Exception:
            pass
        for op_name in ('shade_smooth_by_angle', 'shade_auto_smooth'):
            try:
                getattr(bpy.ops.object, op_name)(angle=0.6)
                break
            except Exception:
                pass
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    # FBX for Unreal: -Y forward, Z up, textures copied next to the file and embedded.
    bpy.ops.export_scene.fbx(
        filepath=dst,
        use_selection=False,
        apply_scale_options='FBX_SCALE_ALL',
        axis_forward='-Y',
        axis_up='Z',
        path_mode='COPY',
        embed_textures=True,
        use_mesh_modifiers=True,
        mesh_smooth_type='FACE',
    )
    print('FBX:', os.path.basename(src), '->', dst)
