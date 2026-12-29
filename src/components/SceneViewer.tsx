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

interface LoadedModelProps {
  modelUrl: string;
  fileName: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
  wireframe: boolean;
  autoCenter: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  onModelStats?: (stats: ModelStats | null) => void;
  onModelError?: (error: string | null) => void;
}

function LoadedModel({
  modelUrl,
  fileName,
  position,
  rotation,
  scale,
  wireframe,
  autoCenter,
  controlsRef,
  onModelStats,
  onModelError,
}: LoadedModelProps) {
  const { camera } = useThree();
  const [rawObject, setRawObject] = useState<THREE.Object3D | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loaded: THREE.Object3D | null = null;

    onModelError?.(null);

    loadModelByExtension(modelUrl, fileName)
      .then((obj) => {
        if (cancelled) {
          disposeObject(obj);
          return;
        }
        loaded = obj;
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });
        setRawObject(obj);
        onModelStats?.(computeStats(obj));

        // Auto-frame camera so tiny or huge models are immediately visible
        const box = new THREE.Box3().setFromObject(obj);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z, 0.5);
        const dist = maxDim * 1.9;
        const targetY = autoCenter ? size.y * 0.5 : center.y;
        const target = new THREE.Vector3(
          autoCenter ? 0 : center.x,
          targetY,
          autoCenter ? 0 : center.z
        );

        camera.position.set(
          target.x + dist * 0.7,
          target.y + dist * 0.5,
          target.z + dist * 0.9
        );
        camera.near = Math.max(maxDim / 1000, 0.01);
        camera.far = Math.max(maxDim * 100, 1000);
        camera.updateProjectionMatrix();

        if (controlsRef.current) {
          controlsRef.current.target.copy(target);
          controlsRef.current.update();
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const msg =
          err instanceof Error ? err.message : "Failed to load 3D model";
        onModelError?.(msg);
        onModelStats?.(null);
        setRawObject(null);
      });

    return () => {
      cancelled = true;
      if (loaded) {
        disposeObject(loaded);
      }
    };
  }, [modelUrl, fileName]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (rawObject) {
      applyWireframe(rawObject, wireframe);
    }
  }, [rawObject, wireframe]);

  const centerOffset = useMemo<[number, number, number]>(() => {
    if (!rawObject || !autoCenter) return [0, 0, 0];
    const box = new THREE.Box3().setFromObject(rawObject);
    const center = new THREE.Vector3();
    box.getCenter(center);
    return [-center.x, -box.min.y, -center.z];
  }, [rawObject, autoCenter]);

  if (!rawObject) return null;

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <primitive object={rawObject} position={centerOffset} />
    </group>
  );
}

export default function SceneViewer({
  modelUrl,
  fileName,
  randomize = 0,
  wireframe = false,
  autoCenter = true,
  onModelStats,
  onModelError,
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
        camera={{
          position: [3, 2, 5],
          fov: 50,
        }}
        style={{ width: "100%", height: "100%" }}
      >
        <color attach="background" args={["#0f172a"]} />
        <ambientLight intensity={0.7} />
        <directionalLight
          position={[5, 8, 5]}
          intensity={transform.lightIntensity}
          castShadow
        />

        {modelUrl && fileName && (
          <LoadedModel
            modelUrl={modelUrl}
            fileName={fileName}
            position={transform.position}
            rotation={transform.rotation}
            scale={transform.scale}
            wireframe={wireframe}
            autoCenter={autoCenter}
            controlsRef={controlsRef}
            onModelStats={onModelStats}
            onModelError={onModelError}
          />
        )}

        <Grid
          infiniteGrid
          fadeDistance={30}
          cellColor="#334155"
          sectionColor="#475569"
        />
        <OrbitControls ref={controlsRef} makeDefault />
        <Environment preset="studio" />
      </Canvas>

      {!modelUrl && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 rounded-lg bg-gray-950/80 border border-gray-800 text-center">
            <p className="text-sm font-medium text-gray-300">
              No 3D model loaded
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Upload a GLB, GLTF, OBJ, FBX, STL, or PLY file to inspect it in 3D
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
