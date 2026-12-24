# Blender 5.x batch script: "HD" pass for the game models.
# Usage: blender --background --python scripts/blender_hd.py -- <src.glb> <dst.glb> <profile>
#   profile "hero"  : clear custom normals, smooth-by-angle, add glossy clear coat (car paint look)
#   profile "build" : apply scale, smooth-by-angle, clean stray data, re-export
import bpy
import sys
import os
import math

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
src, dst, profile = argv[0], argv[1], argv[2] if len(argv) > 2 else 'build'

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
print('HD: imported', len(meshes), 'mesh objects from', os.path.basename(src))

for o in meshes:
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    # Apply object transforms so the exported geometry is in real meters.
    try:
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    except Exception as exc:
        print('HD: transform_apply skipped:', exc)
    if profile == 'hero':
        # Drop the baked split normals, then rebuild smooth shading with sharp hard edges.
        try:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        except Exception as exc:
            print('HD: split normals clear skipped:', exc)
        for op_name in ('shade_smooth_by_angle', 'shade_auto_smooth'):
            try:
                op = getattr(bpy.ops.object, op_name)
                op(angle=math.radians(42))
                print('HD: shading via', op_name)
                break
            except Exception as exc:
                print('HD: shading op', op_name, 'not available:', str(exc).splitlines()[0])
    else:
        for op_name in ('shade_smooth_by_angle', 'shade_auto_smooth'):
            try:
                op = getattr(bpy.ops.object, op_name)
                op(angle=math.radians(30))
                break
            except Exception:
                pass

if profile == 'hero':
    # Glossy clear coat on the armor plates: reads like painted, lacquered metal.
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        for n in mat.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                for key, val in (('Coat Weight', 0.6), ('Coat Roughness', 0.05), ('Coat Tint', (1.0, 0.92, 0.8, 1.0))):
                    if key in n.inputs:
                        try:
                            n.inputs[key].default_value = val
                        except Exception as exc:
                            print('HD: coat input', key, 'skipped:', exc)
                print('HD: clear coat added to material', mat.name)

os.makedirs(os.path.dirname(dst), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=dst,
    export_format='GLB',
    export_apply=True,
    export_yup=True,
    export_texcoords=True,
    export_normals=True,
    export_tangents=False,
    export_materials='EXPORT',
    export_image_format='AUTO',
)
print('HD: wrote', dst)
