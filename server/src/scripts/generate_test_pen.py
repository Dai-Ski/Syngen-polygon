#!/usr/bin/env python
"""Generate a simple, single-object ballpoint pen GLB for demos."""

import math
import os

import bpy


def create_material(name, color, metallic, roughness):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return material


def add_cylinder(name, radius, depth, z, material, vertices=64):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=(0, 0, z),
    )
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = abs(polygon.normal.z) < 0.5
    return obj


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"

    blue = create_material("Blue polymer", (0.025, 0.11, 0.48), 0.08, 0.27)
    silver = create_material("Brushed steel", (0.52, 0.58, 0.64), 0.8, 0.24)
    grip = create_material("Rubber grip", (0.025, 0.03, 0.04), 0.0, 0.55)

    parts = [
        add_cylinder("Barrel", 0.004, 0.101, 0.0645, blue),
        add_cylinder("Cap", 0.00435, 0.03, 0.13, blue),
        add_cylinder("Cap top", 0.0042, 0.003, 0.1465, blue),
        add_cylinder("Metal band", 0.00445, 0.0012, 0.1156, silver),
        add_cylinder("Rubber grip", 0.00412, 0.012, 0.021, grip),
    ]

    bpy.ops.mesh.primitive_cone_add(
        vertices=64,
        radius1=0,
        radius2=0.0024,
        depth=0.014,
        location=(0, 0, 0.007),
    )
    tip = bpy.context.object
    tip.name = "Ballpoint tip"
    tip.data.materials.append(silver)
    for polygon in tip.data.polygons:
        polygon.use_smooth = abs(polygon.normal.z) < 0.5
    parts.append(tip)

    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.0041, 0.132))
    clip = bpy.context.object
    clip.name = "Cap clip"
    clip.dimensions = (0.0012, 0.0011, 0.026)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    clip.data.materials.append(silver)
    bevel = clip.modifiers.new("Soft clip edges", "BEVEL")
    bevel.width = 0.0002
    bevel.segments = 2
    bpy.context.view_layer.objects.active = clip
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    parts.append(clip)

    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()

    pen = bpy.context.object
    pen.name = "Single Pen"
    pen.data.name = "Single Pen Mesh"
    pen.rotation_euler.x = math.pi / 2
    pen.location.z = 0.00435

    output_path = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "..", "test_pen.glb")
    )
    bpy.ops.object.select_all(action="DESELECT")
    pen.select_set(True)
    bpy.context.view_layer.objects.active = pen
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format="GLB",
        use_selection=True,
    )
    print(f"Generated single-pen demo model: {output_path}")


if __name__ == "__main__":
    main()
