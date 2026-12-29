#!/usr/bin/env python
"""Generate the repository's single-screw GLB test model with Blender."""

import math
import os

import bpy
import bmesh


CORE_RADIUS = 0.0023
THREAD_RADIUS = 0.00305
THREAD_PITCH = 0.00235
HEAD_RADIUS = 0.0045
HEAD_HEIGHT = 0.006
HEAD_CENTER_Z = 0.053
HEAD_TOP_Z = HEAD_CENTER_Z + HEAD_HEIGHT / 2


def set_active(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def assign_material(obj, material):
    obj.data.materials.clear()
    obj.data.materials.append(material)


def make_thread(material):
    start_z = 0.0065
    end_z = 0.048
    turns = (end_z - start_z) / THREAD_PITCH
    steps = math.ceil(turns * 32)
    profile = (
        (-THREAD_PITCH / 2, CORE_RADIUS),
        (0, THREAD_RADIUS),
        (THREAD_PITCH / 2, CORE_RADIUS),
    )
    vertices = []
    faces = []

    for step in range(steps + 1):
        t = step / steps
        angle = t * turns * math.tau
        center_z = start_z + (end_z - start_z) * t
        fade = min(1, t * turns / 0.8, (1 - t) * turns / 0.8)
        for z_offset, radius in profile:
            if radius == THREAD_RADIUS:
                radius = CORE_RADIUS + (THREAD_RADIUS - CORE_RADIUS) * fade
            vertices.append(
                (
                    radius * math.cos(angle),
                    radius * math.sin(angle),
                    center_z + z_offset,
                )
            )

    for step in range(steps):
        for edge in range(2):
            a = step * 3 + edge
            faces.append((a, a + 3, a + 4, a + 1))

    mesh = bpy.data.meshes.new("ScrewThreadMesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("ScrewThread", mesh)
    bpy.context.collection.objects.link(obj)
    assign_material(obj, material)
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return obj


def cut_phillips_recess(head):
    slot_length = 0.0062
    slot_width = 0.00105
    slot_depth = 0.00135

    for angle in (0, math.pi / 2):
        bpy.ops.mesh.primitive_cube_add(
            size=1,
            location=(0, 0, HEAD_TOP_Z - slot_depth / 2),
        )
        cutter = bpy.context.object
        cutter.dimensions = (slot_length, slot_width, slot_depth)
        cutter.rotation_euler.z = angle
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

        set_active(head)
        modifier = head.modifiers.new("PhillipsRecess", "BOOLEAN")
        modifier.operation = "DIFFERENCE"
        modifier.solver = "EXACT"
        modifier.object = cutter
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        bpy.data.objects.remove(cutter, do_unlink=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"

    steel = bpy.data.materials.new("Zinc plated steel")
    steel.use_nodes = True
    shader = steel.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (0.32, 0.37, 0.42, 1)
    shader.inputs["Metallic"].default_value = 0.82
    shader.inputs["Roughness"].default_value = 0.28

    bpy.ops.mesh.primitive_cylinder_add(
        vertices=96,
        radius=HEAD_RADIUS,
        depth=HEAD_HEIGHT,
        location=(0, 0, HEAD_CENTER_Z),
    )
    head = bpy.context.object
    head.name = "ScrewHead"
    bevel = head.modifiers.new("Rounded head rim", "BEVEL")
    bevel.width = 0.00035
    bevel.segments = 3
    set_active(head)
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    cut_phillips_recess(head)

    shaft_start = 0.0058
    shaft_end = HEAD_CENTER_Z - HEAD_HEIGHT / 2 + 0.0006
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=64,
        radius=CORE_RADIUS,
        depth=shaft_end - shaft_start,
        location=(0, 0, (shaft_start + shaft_end) / 2),
    )
    shaft = bpy.context.object
    shaft.name = "ScrewShaft"

    tip_length = 0.0062
    bpy.ops.mesh.primitive_cone_add(
        vertices=64,
        radius1=0,
        radius2=CORE_RADIUS,
        depth=tip_length,
        location=(0, 0, tip_length / 2),
    )
    tip = bpy.context.object
    tip.name = "ScrewTip"

    thread = make_thread(steel)
    parts = (head, shaft, tip, thread)
    for part in parts:
        assign_material(part, steel)
        for polygon in part.data.polygons:
            polygon.use_smooth = True

    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = head
    bpy.ops.object.join()
    screw = bpy.context.object
    screw.name = "Single Screw"
    screw.data.name = "Single Screw Mesh"

    # Rest the screw on its threaded shank, with the head slightly raised.
    tilt = math.asin((HEAD_RADIUS - CORE_RADIUS) / HEAD_CENTER_Z)
    screw.rotation_euler.x = math.pi / 2 - tilt
    screw.location.z = CORE_RADIUS

    output_path = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "..", "test_model.glb")
    )
    bpy.ops.object.select_all(action="DESELECT")
    screw.select_set(True)
    bpy.context.view_layer.objects.active = screw
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format="GLB",
        use_selection=True,
    )
    print(f"Generated single-screw test model: {output_path}")


if __name__ == "__main__":
    main()
