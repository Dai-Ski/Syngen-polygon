#!/usr/bin/env python
"""SynGen Polygon Blender Render Script

Runs inside Blender (background mode) to generate synthetic views by changing
camera angles while keeping the imported model and lighting fixed.

Compatible with Blender 5.x (uses compositing_node_group / write_still approach).

Usage:
    blender --background --python render.py -- \
        --model <path_to_glb> \
        --output <output_dir> \
        --num-views <N> \
        --seed <S> \
        --job-id <jobId> \
        --dr-params <path_to_json> \
        --width <W> \
        --height <H>
"""

import argparse
import json
import math
import os
import sys
import time

import bpy
import mathutils
from mathutils import Vector


# ─── Argument Parsing ───────────────────────────────────────────────

def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []

    parser = argparse.ArgumentParser(description="SynGen Polygon Blender Render Script")
    parser.add_argument("--model", required=True, help="Path to 3D model file")
    parser.add_argument("--output", required=True, help="Output directory")
    parser.add_argument("--num-views", type=int, default=100, help="Number of images to generate")
    parser.add_argument("--seed", type=int, default=0, help="Random seed")
    parser.add_argument("--job-id", required=True, help="Job identifier")
    parser.add_argument("--dr-params", required=True, help="Path to DR parameters JSON")
    parser.add_argument("--width", type=int, default=800, help="Image width")
    parser.add_argument("--height", type=int, default=600, help="Image height")
    parser.add_argument("--device", type=str, default="CPU", help="Render device: CPU or GPU")
    parser.add_argument("--samples", type=int, default=8, help="Render samples")
    parser.add_argument("--zoom", type=float, default=1.0, help="Camera zoom multiplier")
    parser.add_argument("--auxiliary-passes", action="store_true", help="Render masks and depth maps")
    return parser.parse_args(argv)


# ─── Output Helpers ────────────────────────────────────────────────

def send_json(event, **kwargs):
    """Send a JSON message to stdout for the TS backend to pick up."""
    msg = {"event": event, "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), **kwargs}
    print(json.dumps(msg), flush=True)


def log(message):
    send_json("log", data=message)


def image_generated(count):
    send_json("image_generated", count=count)


def send_status(running, job_id=None):
    send_json("status", running=running, jobId=job_id)


# ─── Scene Setup ────────────────────────────────────────────────────

def clear_scene():
    """Remove all default objects from the scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_model(model_path):
    """Import a 3D model based on its file extension."""
    ext = os.path.splitext(model_path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=model_path)
    elif ext == ".obj":
        bpy.ops.import_scene.obj(filepath=model_path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=model_path)
    elif ext == ".stl":
        bpy.ops.import_scene.stl(filepath=model_path)
    elif ext == ".ply":
        bpy.ops.import_scene.ply(filepath=model_path)
    else:
        raise ValueError(f"Unsupported model format: {ext}")

    mesh_objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not mesh_objects:
        raise ValueError("No mesh objects found in the imported model")
    return mesh_objects


def get_model_bounds(mesh_objects):
    """Measure imported mesh bounds once without changing their transforms."""
    bbox_min = Vector((float("inf"), float("inf"), float("inf")))
    bbox_max = Vector((float("-inf"), float("-inf"), float("-inf")))

    for obj in mesh_objects:
        for corner in obj.bound_box:
            point = obj.matrix_world @ Vector(corner)
            bbox_min.x = min(bbox_min.x, point.x)
            bbox_min.y = min(bbox_min.y, point.y)
            bbox_min.z = min(bbox_min.z, point.z)
            bbox_max.x = max(bbox_max.x, point.x)
            bbox_max.y = max(bbox_max.y, point.y)
            bbox_max.z = max(bbox_max.z, point.z)

    diagonal = (bbox_max - bbox_min).length
    if not math.isfinite(diagonal) or diagonal <= 0:
        raise ValueError("The imported model has invalid or empty bounds")

    return (bbox_min + bbox_max) * 0.5, bbox_min, bbox_max, diagonal


def setup_white_background_compositor(scene):
    """Composite transparent renders onto white without per-pixel Python work."""
    node_group = bpy.data.node_groups.new("WhiteBackground", "CompositorNodeTree")
    node_group.interface.new_socket(
        name="Image",
        in_out="OUTPUT",
        socket_type="NodeSocketColor",
    )
    scene.compositing_node_group = node_group

    nodes = node_group.nodes
    nodes.clear()
    render_layers = nodes.new("CompositorNodeRLayers")
    white = nodes.new("CompositorNodeRGB")
    # Compensate for AgX highlight rolloff so the saved background remains white.
    white.outputs["Color"].default_value = (8, 8, 8, 1)
    alpha_over = nodes.new("CompositorNodeAlphaOver")
    alpha_over.inputs["Factor"].default_value = 1.0
    output = nodes.new("NodeGroupOutput")
    output.is_active_output = True

    node_group.links.new(white.outputs["Color"], alpha_over.inputs["Background"])
    node_group.links.new(render_layers.outputs["Image"], alpha_over.inputs["Foreground"])
    node_group.links.new(alpha_over.outputs["Image"], output.inputs["Image"])


def setup_scene(args, mesh_objects, model_bounds):
    """Configure render settings, camera, and lighting."""
    scene = bpy.context.scene

    # Render engine
    scene.render.engine = "CYCLES"
    selected_backend = configure_render_device(scene, args.device)
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    if selected_backend == "OPTIX":
        scene.cycles.denoiser = "OPTIX"
        scene.cycles.denoising_use_gpu = True
    else:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
        scene.cycles.denoising_use_gpu = False
    if scene.cycles.device == "GPU":
        scene.render.threads_mode = "FIXED"
        scene.render.threads = 4

    # Resolution
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.use_overwrite = True
    scene.render.use_file_extension = True
    scene.render.film_transparent = True
    scene.render.use_compositing = True
    setup_white_background_compositor(scene)

    # Assign unique object indices for segmentation
    for i, obj in enumerate(mesh_objects):
        obj.pass_index = i + 1

    # Create camera
    cam_data = bpy.data.cameras.new("Camera")
    cam_obj = bpy.data.objects.new("Camera", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_data.lens = 50  # 50mm default

    # Keep one neutral key light fixed for every camera view.
    key_light_data = bpy.data.lights.new("KeyLight", type="SUN")
    key_light_data.energy = 2.0
    key_light_data.angle = math.radians(4)
    key_light_obj = bpy.data.objects.new("KeyLight", key_light_data)
    scene.collection.objects.link(key_light_obj)
    key_light_obj.rotation_euler = (math.radians(20), math.radians(-15), 0)

    # AgX preserves highlight detail while the reduced fixed light avoids washout.
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.display_settings.display_device = "sRGB"
    world = bpy.data.worlds.new("World")
    scene.world = world
    if world.node_tree:
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs["Color"].default_value = (1, 1, 1, 1)  # White
            bg.inputs["Strength"].default_value = 0.12

    model_center, bbox_min, _, bbox_diagonal = model_bounds
    ground_gap = max(bbox_diagonal * 0.000001, 0.0000001)
    bpy.ops.mesh.primitive_plane_add(
        size=max(bbox_diagonal * 20, 1),
        location=(model_center.x, model_center.y, bbox_min.z - ground_gap),
    )
    ground = bpy.context.active_object
    ground.name = "Ground"
    ground.is_shadow_catcher = True
    ground_mat = bpy.data.materials.new("GroundMaterial")
    if ground_mat.node_tree:
        bsdf = ground_mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
            bsdf.inputs["Roughness"].default_value = 0.95
    ground.data.materials.append(ground_mat)

    return scene, cam_obj, ground


# ─── Domain Randomization ────────────────────────────────────────────

def apply_camera_view(params, cam_obj, model_center, bbox_diagonal, zoom):
    """Change only the camera position and orientation for each view."""
    direction = Vector(params["cameraDirection"])
    if direction.length == 0:
        raise ValueError("Camera direction cannot be zero")

    direction.normalize()
    distance = bbox_diagonal * 3.0 / zoom
    cam_obj.location = model_center + direction * distance
    target_direction = model_center - cam_obj.location
    cam_obj.rotation_euler = target_direction.to_track_quat("-Z", "Y").to_euler()


def set_flat_materials(mesh_objects):
    """Replace materials with flat emission colors for segmentation masks.
    Returns a dict of original materials for restoration."""
    original = {}
    for obj in mesh_objects:
        idx = obj.pass_index
        r = (idx & 0xFF) / 255.0
        g = ((idx >> 8) & 0xFF) / 255.0
        b = ((idx >> 16) & 0xFF) / 255.0
        for j in range(len(obj.data.materials)):
            orig_mat = obj.data.materials[j]
            key = (obj.name, j)
            original[key] = orig_mat

            # Create new flat emission material (auto has node_tree in Blender 5.x)
            flat_mat = bpy.data.materials.new(f"FlatMask_{idx}_{j}")
            nt = flat_mat.node_tree
            if nt:
                for n in list(nt.nodes):
                    nt.nodes.remove(n)
                emit = nt.nodes.new("ShaderNodeEmission")
                emit.inputs["Color"].default_value = (r, g, b, 1)
                out_node = nt.nodes.new("ShaderNodeOutputMaterial")
                nt.links.new(emit.outputs["Emission"], out_node.inputs["Surface"])

            # Replace material by index
            obj.data.materials[j] = flat_mat

    return original


def restore_materials(mesh_objects, original):
    """Restore original materials after mask rendering."""
    for obj in mesh_objects:
        for j in range(len(obj.data.materials)):
            key = (obj.name, j)
            if key in original:
                obj.data.materials[j] = original[key]


# ─── Rendering ──────────────────────────────────────────────────────

def configure_render_device(scene, requested_device):
    """Select an available Cycles GPU backend, falling back explicitly to CPU."""
    requested = requested_device.upper()
    if requested == "CPU":
        scene.cycles.device = "CPU"
        log("CPU rendering selected by configuration")
        return "CPU"

    device_types = ("OPTIX", "CUDA", "HIP", "ONEAPI") if requested == "GPU" else (requested,)
    preferences = bpy.context.preferences.addons["cycles"].preferences
    last_error = None

    for device_type in device_types:
        try:
            preferences.compute_device_type = device_type
            preferences.get_devices()
            gpu_devices = [device for device in preferences.devices if device.type == device_type]
            if not gpu_devices:
                continue

            for device in preferences.devices:
                device.use = device.type == device_type
            scene.cycles.device = "GPU"
            names = ", ".join(device.name for device in gpu_devices)
            enabled = ", ".join(
                f"{device.name} ({device.type})"
                for device in preferences.devices
                if device.use
            )
            log(f"GPU rendering enabled with {device_type}: {names}; active devices: {enabled}")
            return device_type
        except Exception as e:
            last_error = e

    scene.cycles.device = "CPU"
    reason = f": {last_error}" if last_error else ""
    log(f"GPU rendering not available, falling back to CPU{reason}")
    return "CPU"


def render_rgb(scene, vl, filepath):
    """Render the RGB pass with a compositor-generated white background."""
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.film_transparent = True
    scene.render.use_compositing = True
    vl.use_pass_combined = True
    vl.use_pass_z = False
    vl.use_pass_object_index = False
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)


def render_mask(scene, vl, mesh_objects, filepath):
    """Render segmentation mask using flat emission materials."""
    original = set_flat_materials(mesh_objects)
    # Hide every other mesh (e.g. the ground plane) so the mask only contains
    # the target object(s) on a transparent background.
    hidden = []
    for obj in scene.objects:
        if obj.type == "MESH" and obj not in mesh_objects and not obj.hide_render:
            obj.hide_render = True
            hidden.append(obj)
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.film_transparent = True
    scene.render.use_compositing = False
    vl.use_pass_combined = True
    vl.use_pass_z = False
    vl.use_pass_object_index = False
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    for obj in hidden:
        obj.hide_render = False
    restore_materials(mesh_objects, original)


def render_depth(scene, vl, filepath, ground):
    """Render depth map as OpenEXR."""
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "16"
    vl.use_pass_combined = False
    vl.use_pass_z = True
    scene.render.film_transparent = False  # Depth needs opaque background
    scene.render.use_compositing = False
    ground.hide_render = True
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    ground.hide_render = False
    # Restore defaults
    vl.use_pass_combined = True
    vl.use_pass_z = False
    scene.render.film_transparent = True
    scene.render.use_compositing = True


# ─── Ground Truth Extraction ────────────────────────────────────────

def project_to_2d(cam_obj, point_3d, width, height):
    """Project a 3D world-space point to 2D pixel coordinates using the camera."""
    cam_data = cam_obj.data
    world_to_cam = cam_obj.matrix_world.inverted()
    point_cam = world_to_cam @ mathutils.Vector(point_3d)

    if point_cam.z >= 0:
        return None  # Point is behind the camera

    focal_length = cam_data.lens  # mm
    sensor_width = cam_data.sensor_width  # mm
    if sensor_width == 0 or focal_length == 0:
        return None

    px_per_mm_x = width / sensor_width
    px_per_mm_y = height / sensor_width

    x_ratio = (point_cam.x / (-point_cam.z)) * focal_length
    y_ratio = (point_cam.y / (-point_cam.z)) * focal_length

    x_pixel = x_ratio * px_per_mm_x + width / 2
    y_pixel = y_ratio * px_per_mm_y + height / 2

    return (x_pixel, y_pixel)


def extract_bbox_2d(cam_obj, mesh_objects, width, height):
    """Extract 2D bounding box from 3D object bounding boxes projected to screen."""
    coords_2d = []

    for obj in mesh_objects:
        bbox = obj.bound_box  # 8 corners in object space
        matrix = obj.matrix_world
        for corner in bbox:
            world_corner = matrix @ mathutils.Vector(corner)
            pixel = project_to_2d(cam_obj, world_corner, width, height)
            if pixel is not None:
                coords_2d.append(pixel)

    if not coords_2d:
        return None

    xs = [c[0] for c in coords_2d]
    ys = [c[1] for c in coords_2d]
    x_min = max(0, int(min(xs)))
    y_min = max(0, int(min(ys)))
    x_max = min(width, int(max(xs)))
    y_max = min(height, int(max(ys)))

    if x_max <= x_min or y_max <= y_min:
        return None

    return {
        "x": x_min,
        "y": y_min,
        "width": x_max - x_min,
        "height": y_max - y_min,
        "x_center": (x_min + x_max) / 2.0 / width,
        "y_center": (y_min + y_max) / 2.0 / height,
        "width_norm": (x_max - x_min) / width,
        "height_norm": (y_max - y_min) / height,
    }


# ─── Annotation Export ────────────────────────────────────────────────

def export_coco(annotations, output_dir, num_views, width, height):
    """Export annotations in COCO format."""
    coco = {
        "images": [],
        "annotations": [],
        "categories": [{"id": 1, "name": "object", "supercategory": "object"}],
    }

    ann_id = 1
    for i, ann in enumerate(annotations):
        img_name = f"img_{ann['job_id']}_{ann['view_num']}.png"
        coco["images"].append({
            "id": i + 1,
            "file_name": img_name,
            "width": width,
            "height": height,
        })
        if ann["bbox"]:
            coco["annotations"].append({
                "id": ann_id,
                "image_id": i + 1,
                "category_id": 1,
                "bbox": [
                    ann["bbox"]["x"],
                    ann["bbox"]["y"],
                    ann["bbox"]["width"],
                    ann["bbox"]["height"],
                ],
                "area": ann["bbox"]["width"] * ann["bbox"]["height"],
                "iscrowd": 0,
            })
            ann_id += 1

    path = os.path.join(output_dir, "annotations", "dataset_coco.json")
    with open(path, "w") as f:
        json.dump(coco, f, indent=2)
    log(f"Exported COCO annotations: {path}")


def export_yolo(annotations, output_dir):
    """Export annotations in YOLO format (one TXT per image)."""
    annot_dir = os.path.join(output_dir, "annotations")
    for ann in annotations:
        if ann["bbox"]:
            filename = f"img_{ann['job_id']}_{ann['view_num']}.txt"
            path = os.path.join(annot_dir, filename)
            with open(path, "w") as f:
                f.write(f"0 {ann['bbox']['x_center']:.6f} {ann['bbox']['y_center']:.6f} "
                        f"{ann['bbox']['width_norm']:.6f} {ann['bbox']['height_norm']:.6f}\n")
    log(f"Exported YOLO annotations ({len(annotations)} files)")


def export_voc(annotations, output_dir, width, height):
    """Export annotations in Pascal VOC format (one XML per image)."""
    import xml.etree.ElementTree as ET

    annot_dir = os.path.join(output_dir, "annotations")
    for ann in annotations:
        if not ann["bbox"]:
            continue
        root = ET.Element("annotation")
        ET.SubElement(root, "filename").text = f"img_{ann['job_id']}_{ann['view_num']}.png"
        size = ET.SubElement(root, "size")
        ET.SubElement(size, "width").text = str(width)
        ET.SubElement(size, "height").text = str(height)
        ET.SubElement(size, "depth").text = "3"
        obj = ET.SubElement(root, "object")
        ET.SubElement(obj, "name").text = "object"
        ET.SubElement(obj, "truncated").text = "0"
        ET.SubElement(obj, "difficult").text = "0"
        bndbox = ET.SubElement(obj, "bndbox")
        ET.SubElement(bndbox, "xmin").text = str(ann["bbox"]["x"])
        ET.SubElement(bndbox, "ymin").text = str(ann["bbox"]["y"])
        ET.SubElement(bndbox, "xmax").text = str(ann["bbox"]["x"] + ann["bbox"]["width"])
        ET.SubElement(bndbox, "ymax").text = str(ann["bbox"]["y"] + ann["bbox"]["height"])
        filename = f"img_{ann['job_id']}_{ann['view_num']}.xml"
        path = os.path.join(annot_dir, filename)
        tree = ET.ElementTree(root)
        tree.write(path, encoding="unicode")
    log(f"Exported Pascal VOC annotations")


# ─── Main ───────────────────────────────────────────────────────────

def main():
    args = parse_args()
    if not 0.5 <= args.zoom <= 2.0:
        raise ValueError("Camera zoom must be between 0.5 and 2.0")

    images_dir = os.path.join(args.output, "images")
    masks_dir = os.path.join(args.output, "masks")
    depth_dir = os.path.join(args.output, "depth")
    annotations_dir = os.path.join(args.output, "annotations")
    for d in [images_dir, masks_dir, depth_dir, annotations_dir]:
        os.makedirs(d, exist_ok=True)

    log(f"Starting SynGen Polygon render script")
    log(f"Model: {args.model}")
    log(f"Output: {args.output}")
    log(
        f"Views: {args.num_views}, Seed: {args.seed}, Resolution: "
        f"{args.width}x{args.height}, Zoom: {args.zoom}x"
    )
    log(f"Auxiliary passes: {'enabled' if args.auxiliary_passes else 'disabled'}")

    # Load DR parameters (utf-8-sig handles BOM from Windows tools)
    with open(args.dr_params, "r", encoding="utf-8-sig") as f:
        dr_params = json.load(f)
    log(f"Loaded {len(dr_params)} domain randomization parameter sets")

    # Set up scene
    clear_scene()
    mesh_objects = import_model(args.model)
    model_bounds = get_model_bounds(mesh_objects)
    model_center, _, _, bbox_diagonal = model_bounds
    scene, cam_obj, ground = setup_scene(args, mesh_objects, model_bounds)

    view_layer = scene.view_layers[0]

    log("Starting rendering workflow")
    send_status(True, args.job_id)

    # Rendering loop
    annotations = []
    for i, params in enumerate(dr_params):
        view_num = i + 1
        log(f"Rendering view {view_num}/{len(dr_params)}...")

        # Keep the imported model and fixed light unchanged; vary the camera only.
        apply_camera_view(params, cam_obj, model_center, bbox_diagonal, args.zoom)

        filename_base = f"img_{args.job_id}_{view_num}"

        # 1. RGB image (combined pass, PNG)
        render_rgb(scene, view_layer, os.path.join(images_dir, filename_base))

        if args.auxiliary_passes:
            render_mask(scene, view_layer, mesh_objects, os.path.join(masks_dir, filename_base))
            render_depth(scene, view_layer, os.path.join(depth_dir, filename_base), ground)

        # Extract 2D bounding box
        bbox = extract_bbox_2d(cam_obj, mesh_objects, args.width, args.height)
        annotations.append({
            "job_id": args.job_id,
            "view_num": view_num,
            "bbox": bbox,
        })

        # Notify backend
        image_generated(view_num)
        log(f"View {view_num} complete — images saved")

    # Export annotations
    export_coco(annotations, args.output, len(dr_params), args.width, args.height)
    export_yolo(annotations, args.output)
    export_voc(annotations, args.output, args.width, args.height)

    send_status(False, args.job_id)
    log(f"Workflow complete: {len(dr_params)} images generated")
    send_status(False)


if __name__ == "__main__":
    main()
