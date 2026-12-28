import { useState, useEffect, useCallback } from "react";
import type { ImageInfo, ImagesResponse } from "../types";
import { ApiClient } from "../api/client";

const api = new ApiClient();

const LIMIT = 10;

interface ImageGalleryProps {
  onImageCountChange: (count: number) => void;
  modelId?: string;
  workflowRunning: boolean;
}

export default function ImageGallery({
  onImageCountChange,
  modelId,
  workflowRunning,
}: ImageGalleryProps) {
  const [images, setImages] = useState<ImageInfo[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [deletingImageId, setDeletingImageId] = useState<string | null>(null);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadImages = useCallback(async (currentOffset: number) => {
    setError(null);
    try {
      const data: ImagesResponse = await api.getImages(LIMIT, currentOffset, modelId);
      setImages(data.images);
      setTotal(data.total);
      onImageCountChange(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load images");
    } finally {
      setIsLoading(false);
    }
  }, [modelId, onImageCountChange]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect
    setOffset(0);
    setIsLoading(true);
    void loadImages(0);
  }, [loadImages]);

  const handlePrev = () => {
    const newOffset = Math.max(0, offset - LIMIT);
    setOffset(newOffset);
    setIsLoading(true);
    void loadImages(newOffset);
  };

  const handleNext = () => {
    const newOffset = offset + LIMIT;
    if (newOffset >= total) return;
    setOffset(newOffset);
    setIsLoading(true);
    void loadImages(newOffset);
  };

  const handleDeleteImage = async (image: ImageInfo) => {
    setDeletingImageId(image.id);
    setError(null);
    try {
      await api.deleteImage(image.id);
      const nextOffset =
        images.length === 1 && offset >= LIMIT ? offset - LIMIT : offset;
      setOffset(nextOffset);
      setIsLoading(true);
      await loadImages(nextOffset);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to delete image";
      setIsLoading(true);
      await loadImages(offset);
      setError(message);
    } finally {
      setDeletingImageId(null);
    }
  };

  const handleDeleteAll = async () => {
    if (
      !window.confirm(
        "Delete all generated RGB images from every model and run? Masks, depth maps, and annotations will be kept."
      )
    ) {
      return;
    }

    setIsDeletingAll(true);
    setError(null);
    try {
      await api.clearAllImages();
      setImages([]);
      setTotal(0);
      setOffset(0);
      onImageCountChange(0);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to delete all images";
      setIsLoading(true);
      await loadImages(offset);
      setError(message);
    } finally {
      setIsDeletingAll(false);
    }
  };

  const hasPrev = offset > 0;
  const hasNext = offset + LIMIT < total;
  const maskImages = images.filter(
    (image): image is ImageInfo & { maskUrl: string } => Boolean(image.maskUrl)
  );
  const startIdx = total > 0 ? total - offset : 0;
  const endIdx = Math.max(0, startIdx - images.length + 1);

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider">
          Latest Images
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500">{total} total</span>
          <button
            onClick={handleDeleteAll}
            disabled={
              total === 0 ||
              isDeletingAll ||
              deletingImageId !== null ||
              isLoading ||
              workflowRunning
            }
            className="rounded px-2 py-1 text-xs text-red-300 hover:bg-red-950 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isDeletingAll ? "Deleting..." : "Delete all"}
          </button>
        </div>
      </div>

      {error && (
        <p className="text-sm text-red-400 mb-3">{error}</p>
      )}

      {isLoading ? (
        <div className="grid grid-cols-5 gap-2">
          {Array.from({ length: LIMIT }).map((_, i) => (
            <div
              key={i}
              className="aspect-square bg-gray-800 rounded-lg animate-pulse"
            />
          ))}
        </div>
      ) : images.length === 0 ? (
        <div className="text-center py-12 text-gray-600 border border-gray-700 rounded-lg">
          <svg
            className="w-12 h-12 mx-auto mb-3 opacity-30"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16l16-16m0 0l-4 4m4-4v4h-4"
            />
          </svg>
          <p>No images generated yet</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-5 gap-2">
            {images.map((img) => (
              <div
                key={img.id}
                className="group relative aspect-square overflow-hidden rounded-lg border border-gray-700 bg-gray-800 transition-colors hover:border-gray-500"
              >
                <img
                  src={api.resolveImageUrl(img.url)}
                  alt={img.filename}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
                <button
                  type="button"
                  aria-label={`Delete ${img.filename}`}
                  title="Delete image"
                  disabled={
                    deletingImageId !== null || isDeletingAll || isLoading
                  }
                  onClick={() => void handleDeleteImage(img)}
                  className="absolute right-2 top-2 rounded bg-gray-950/80 px-2 py-1 text-xs text-red-300 opacity-0 transition-opacity hover:bg-red-950 group-hover:opacity-100 focus:opacity-100 disabled:cursor-wait"
                >
                  {deletingImageId === img.id ? "Deleting..." : "Delete"}
                </button>
              </div>
            ))}
          </div>

          <section className="mt-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider">
                Segmentation Masks
              </h3>
              <span className="text-xs text-gray-500">
                {maskImages.length} of {images.length} available
              </span>
            </div>
            {maskImages.length > 0 ? (
              <div className="grid grid-cols-5 gap-2">
                {maskImages.map((img) => (
                  <figure key={img.id} className="min-w-0">
                    <div className="aspect-square overflow-hidden rounded-lg border border-gray-700 bg-white">
                      <img
                        src={api.resolveImageUrl(img.maskUrl)}
                        alt={`Segmentation mask for ${img.filename}`}
                        className="w-full h-full object-contain"
                        loading="lazy"
                      />
                    </div>
                    <figcaption className="mt-1 truncate text-xs text-gray-500">
                      {img.filename}
                    </figcaption>
                  </figure>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-gray-800 py-5 text-center text-xs text-gray-500">
                No masks for these images. Enable mask and depth rendering when starting a workflow.
              </p>
            )}
          </section>

          <div className="flex items-center justify-between mt-3">
            <span className="text-xs text-gray-500">
              {total > 0
                ? `${endIdx}–${startIdx} of ${total}`
                : ""}
            </span>
            <div className="flex gap-1">
              <button
                onClick={handlePrev}
                disabled={!hasPrev}
                className={`p-1 rounded text-xs transition-colors ${
                  hasPrev
                    ? "text-gray-300 hover:bg-gray-800"
                    : "text-gray-600 cursor-not-allowed"
                }`}
              >
                Prev
              </button>
              <button
                onClick={handleNext}
                disabled={!hasNext}
                className={`p-1 rounded text-xs transition-colors ${
                  hasNext
                    ? "text-gray-300 hover:bg-gray-800"
                    : "text-gray-600 cursor-not-allowed"
                }`}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
