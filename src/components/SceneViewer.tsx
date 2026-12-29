import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, Environment, Grid } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import {
  randomPosition,
  randomRotation,
  randomScale,
  randomLightIntensity,
} from "../utils/randomization";

export interface ModelStats {
  dimensions: [number, number, number];
  triangles: number;
  meshes: number;
}

export interface SceneViewerProps {
  modelUrl: string | null;
  fileName: string | null;
  randomize?: number;
  wireframe?: boolean;
  autoCenter?: boolean;
  onModelStats?: (stats: ModelStats | null) => void;
  onModelError?: (error: string | null) => void;
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose();
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const mat of materials) {
        if (mat) {
          mat.dispose();
        }
      }
    }
  });
}

function computeStats(root: THREE.Object3D): ModelStats {
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);

  let triangles = 0;
  let meshes = 0;
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      meshes += 1;
      const geom = child.geometry;
      if (geom) {
        if (geom.index) {
          triangles += Math.floor(geom.index.count / 3);
        } else if (geom.attributes.position) {
          triangles += Math.floor(geom.attributes.position.count / 3);
        }
      }
    }
  });

  return {
    dimensions: [size.x, size.y, size.z],
    triangles,
    meshes,
  };
}

function applyWireframe(root: THREE.Object3D, wireframe: boolean) {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const mat of materials) {
        if (mat && "wireframe" in mat) {
          (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
        }
      }
    }
  });
}

async function loadModelByExtension(
  url: string,
  fileName: string
): Promise<THREE.Object3D> {
  const ext = "." + (fileName.split(".").pop()?.toLowerCase() ?? "");

  if (ext === ".glb" || ext === ".gltf") {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    return gltf.scene;
  }

  if (ext === ".obj") {
    const loader = new OBJLoader();
    return loader.loadAsync(url);
  }

  if (ext === ".fbx") {
    const loader = new FBXLoader();
    return loader.loadAsync(url);
  }

  if (ext === ".stl") {
    const loader = new STLLoader();
    const geometry = await loader.loadAsync(url);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.45,
      metalness: 0.15,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  if (ext === ".ply") {
    const loader = new PLYLoader();
    const geometry = await loader.loadAsync(url);
    geometry.computeVertexNormals();
    const hasColors = Boolean(geometry.attributes.color);
    const material = new THREE.MeshStandardMaterial({
      color: hasColors ? "#ffffff" : "#94a3b8",
      vertexColors: hasColors,
      roughness: 0.5,
      metalness: 0.1,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  throw new Error(`Unsupported 3D preview format: ${ext}`);
}

export default function SceneViewer({
  modelUrl,
  fileName,
  randomize = 0,
}: SceneViewerProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const transform = useMemo(() => {
    if (randomize === 0) {
      return {
        position: [0, 0, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: 1,
        lightIntensity: 2,
      };
    }
    return {
      position: randomPosition(),
      rotation: randomRotation(),
      scale: randomScale(),
      lightIntensity: randomLightIntensity(),
    };
  }, [randomize]);

  return (
    <div className="relative w-full h-full bg-gray-900 rounded-lg overflow-hidden border border-gray-800">
      <Canvas
        shadows
        gl={{ preserveDrawingBuffer: true, antialias: true }}
        camera={{ position: [3, 2, 5], fov: 50 }}
        style={{ width: "100%", height: "100%" }}
      >
        <ambientLight intensity={0.7} />
        <directionalLight
          position={[5, 8, 5]}
          intensity={transform.lightIntensity}
          castShadow
        />
        <Grid infiniteGrid fadeDistance={30} cellColor="#334155" sectionColor="#475569" />
        <OrbitControls ref={controlsRef} makeDefault />
        <Environment preset="studio" />
      </Canvas>
      {!modelUrl && fileName === null && <div />}
    </div>
  );
}
