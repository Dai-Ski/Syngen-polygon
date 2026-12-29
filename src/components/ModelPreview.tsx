import { useEffect, useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Box3, Mesh, MeshStandardMaterial, Object3D, Vector3 } from "three";

interface ModelPreviewProps {
  file: File;
}

async function loadModel(file: File, extension: string): Promise<Object3D> {
  switch (extension) {
    case ".glb":
    case ".gltf": {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      return (await new GLTFLoader().parseAsync(await file.arrayBuffer(), "")).scene;
    }
    case ".obj": {
      const { OBJLoader } = await import("three/addons/loaders/OBJLoader.js");
      return new OBJLoader().parse(await file.text());
    }
    case ".fbx": {
      const { FBXLoader } = await import("three/addons/loaders/FBXLoader.js");
      return new FBXLoader().parse(await file.arrayBuffer(), "");
    }
    case ".stl": {
      const { STLLoader } = await import("three/addons/loaders/STLLoader.js");
      const geometry = new STLLoader().parse(await file.arrayBuffer());
      geometry.computeVertexNormals();
      return new Mesh(
        geometry,
        new MeshStandardMaterial({
          color: "#aeb8c4",
          metalness: 0.25,
          roughness: 0.45,
        })
      );
    }
    case ".ply": {
      const { PLYLoader } = await import("three/addons/loaders/PLYLoader.js");
      const geometry = new PLYLoader().parse(await file.arrayBuffer());
      geometry.computeVertexNormals();
      return new Mesh(
        geometry,
        new MeshStandardMaterial({
          color: "#aeb8c4",
          metalness: 0.2,
          roughness: 0.5,
          vertexColors: geometry.hasAttribute("color"),
        })
      );
    }
    default:
      throw new Error(`Preview is not supported for ${extension} files`);
  }
}

function FramedModel({ model }: { model: Object3D }) {
  const transform = useMemo(() => {
    const bounds = new Box3().setFromObject(model);
    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    const largestDimension = Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(largestDimension) || largestDimension <= 0) {
      throw new Error("The model has no visible geometry");
    }

    const scale = 1.5 / largestDimension;
    return {
      position: [
        -center.x * scale,
        -center.y * scale,
        -center.z * scale,
      ] as [number, number, number],
      scale,
    };
  }, [model]);

  return (
    <group position={transform.position} scale={transform.scale}>
      <primitive object={model} />
    </group>
  );
}

export default function ModelPreview({ file }: ModelPreviewProps) {
  const [result, setResult] = useState<{
    file: File;
    model?: Object3D;
    error?: string;
  } | null>(null);

  useEffect(() => {
    let disposed = false;
    const extension = `.${file.name.split(".").pop()?.toLowerCase() ?? ""}`;

    loadModel(file, extension)
      .then((loadedModel) => {
        if (!disposed) setResult({ file, model: loadedModel });
      })
      .catch((loadError: unknown) => {
        if (!disposed) {
          setResult({
            file,
            error:
              loadError instanceof Error
                ? loadError.message
                : "Could not load a preview for this model",
          });
        }
      });

    return () => {
      disposed = true;
    };
  }, [file]);

  const currentResult = result?.file === file ? result : null;

  if (currentResult?.error) {
    return (
      <div className="flex h-full items-center justify-center px-4 text-center text-xs text-red-300">
        Preview unavailable: {currentResult.error}
      </div>
    );
  }

  if (!currentResult?.model) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-gray-400">
        Loading preview...
      </div>
    );
  }

  return (
    <Canvas camera={{ position: [2.8, 2.1, 3.2], fov: 40 }} dpr={[1, 2]}>
      <color attach="background" args={["#111827"]} />
      <ambientLight intensity={0.9} />
      <directionalLight position={[4, 5, 4]} intensity={2} />
      <directionalLight position={[-3, 1, -4]} intensity={0.7} />
      <FramedModel model={currentResult.model} />
      <OrbitControls enablePan={false} minDistance={1.5} maxDistance={8} />
    </Canvas>
  );
}
