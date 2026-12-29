import { lazy, Suspense, useState, useCallback } from "react";
import type { UploadResponse } from "../types";
import { ApiClient } from "../api/client";

const ModelPreview = lazy(() => import("./ModelPreview"));

const SUPPORTED_EXTENSIONS = [".glb", ".gltf", ".obj", ".fbx", ".stl", ".ply"];

const SAMPLE_MODELS = [
  { label: "Screw", filename: "test_model.glb", url: "/samples/test_model.glb" },
  { label: "Pen", filename: "test_pen.glb", url: "/samples/test_pen.glb" },
] as const;

const api = new ApiClient();

export interface UploadSectionProps {
  onUploadComplete: (info: UploadResponse, localUrl: string) => void;
  onUploadRemove: () => void;
}

export default function UploadSection({
  onUploadComplete,
  onUploadRemove,
}: UploadSectionProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedFilename, setUploadedFilename] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFileSelect = useCallback(
    async (file: File) => {
      const ext = "." + file.name.split(".").pop()?.toLowerCase();
      if (!SUPPORTED_EXTENSIONS.includes(ext)) {
        setError(`Unsupported file type. Supported: ${SUPPORTED_EXTENSIONS.join(", ")}`);
        return;
      }

      onUploadRemove();
      setSelectedFile(file);
      setUploadedFilename(null);
      setIsUploading(true);
      setError(null);

      try {
        const response = await api.uploadFile(file);
        const localUrl = URL.createObjectURL(file);
        setUploadedFilename(response.filename);
        onUploadComplete(response, localUrl);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setIsUploading(false);
      }
    },
    [onUploadComplete, onUploadRemove]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setIsDragging(false);

      const file = e.dataTransfer.files[0];
      if (file) {
        handleFileSelect(file);
      }
    },
    [handleFileSelect]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        handleFileSelect(file);
      }
      e.target.value = "";
    },
    [handleFileSelect]
  );

  const handleRemove = () => {
    setSelectedFile(null);
    setUploadedFilename(null);
    setError(null);
    onUploadRemove();
  };

  const handleSampleLoad = useCallback(
    async (sample: (typeof SAMPLE_MODELS)[number]) => {
      if (isUploading) return;
      setIsUploading(true);
      setError(null);
      try {
        const res = await fetch(sample.url);
        if (!res.ok) {
          throw new Error(`Failed to load sample ${sample.label}`);
        }
        const blob = await res.blob();
        const file = new File([blob], sample.filename, {
          type: "model/gltf-binary",
        });
        await handleFileSelect(file);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load sample");
        setIsUploading(false);
      }
    },
    [handleFileSelect, isUploading]
  );

  return (
    <div className="mb-6">
      <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
        3D Model
      </h2>

      {selectedFile ? (
        <div
          className={`overflow-hidden rounded-lg border bg-gray-800 ${
            isDragging ? "border-blue-500" : "border-gray-700"
          } ${isUploading ? "opacity-70" : ""}`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
        >
          <div className="h-40">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-sm text-gray-400">
                  Loading preview...
                </div>
              }
            >
              <ModelPreview file={selectedFile} />
            </Suspense>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-gray-700 p-3">
            <div className="min-w-0">
              <p className="truncate text-sm text-gray-200">
                {uploadedFilename || selectedFile.name}
              </p>
              <p className="text-xs text-gray-400">
                {isUploading
                  ? "Uploading..."
                  : uploadedFilename
                    ? "Uploaded"
                    : "Preview loaded"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <label className="cursor-pointer rounded px-2 py-1 text-xs text-blue-300 hover:bg-gray-700">
                Replace
                <input
                  type="file"
                  accept={SUPPORTED_EXTENSIONS.join(",")}
                  onChange={handleInputChange}
                  disabled={isUploading}
                  className="hidden"
                />
              </label>
              <button
                onClick={handleRemove}
                disabled={isUploading}
                className="rounded px-2 py-1 text-xs text-gray-400 hover:bg-gray-700 hover:text-gray-200 disabled:opacity-50"
                title="Remove model"
              >
                Remove
              </button>
            </div>
          </div>
          {error && <p className="px-3 pb-3 text-sm text-red-400">{error}</p>}
        </div>
      ) : (
        <>
          <div
            className={`relative border-2 border-dashed rounded-lg p-6 text-center transition-all ${
              isDragging
                ? "border-blue-500 bg-gray-800/50"
                : "border-gray-700 hover:border-gray-600 bg-gray-800/30"
            } ${isUploading ? "pointer-events-none opacity-50" : ""}`}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
          >
            <input
              type="file"
              accept={SUPPORTED_EXTENSIONS.join(",")}
              onChange={handleInputChange}
              disabled={isUploading}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />

            <svg
              className="w-10 h-10 mx-auto mb-3 text-gray-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 16V8a4 4 0 018 0v8m-6 4h6a2 2 0 100-4H9a2 2 0 100 4z"
              />
            </svg>

            <p className="text-sm text-gray-400 mb-1">
              Drag & drop a 3D model, or click to browse
            </p>
            <p className="text-xs text-gray-600">
              GLB, GLTF, OBJ, FBX, STL, PLY
            </p>
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <span className="text-xs text-gray-500">Try sample:</span>
            {SAMPLE_MODELS.map((sample) => (
              <button
                key={sample.filename}
                type="button"
                onClick={() => handleSampleLoad(sample)}
                disabled={isUploading}
                className="px-2.5 py-1 rounded-md text-xs font-medium bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 transition-colors disabled:opacity-50"
              >
                {sample.label}
              </button>
            ))}
          </div>

          {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        </>
      )}
    </div>
  );
}
