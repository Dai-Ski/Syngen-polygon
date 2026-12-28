import { Router } from "express";
import path from "path";
import fs from "fs";
import {
  clearAllImages,
  clearImagesByJobId,
  deleteImageById,
  getImageByFilename,
  getImageCount,
  getLatestImages,
} from "../db/database";
import { isWorkflowRunning } from "../services/blender";

const router = Router();

function getMaskPath(imagePath: string): string {
  const runDir = path.dirname(path.dirname(imagePath));
  return path.join(runDir, "masks", path.basename(imagePath));
}

// Count endpoint - must be before /:filename
router.get("/count", (req, res) => {
  const modelId = typeof req.query.modelId === "string" ? req.query.modelId : undefined;
  const count = getImageCount(modelId);
  res.json({ count });
});

// Paginated latest images - must be before /:filename
// eslint-disable-next-line @typescript-eslint/no-unused-vars
router.get("/", (_req, _res, next) => {
  try {
    const limit = Math.min(parseInt(String(_req.query.limit ?? "10"), 10), 50);
    const offset = parseInt(String(_req.query.offset ?? "0"), 10);

    const modelId =
      typeof _req.query.modelId === "string" ? _req.query.modelId : undefined;
    const images = getLatestImages(limit, offset, modelId);
    const total = getImageCount(modelId);

    const base = `/api/images/`;
    const result = images.map((img) => ({
      id: img.id,
      filename: img.filename,
      url: `${base}${img.filename}`,
      ...(fs.existsSync(getMaskPath(img.path))
        ? { maskUrl: `${base}mask/${encodeURIComponent(img.filename)}` }
        : {}),
      timestamp: img.timestamp,
    }));

    // Check if there are more pages by fetching one extra
    const extra = getLatestImages(limit + 1, offset, modelId);
    const hasMore = extra.length > limit;

    _res.json({
      images: result,
      total,
      hasMore,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/mask/:filename", (req, res) => {
  const image = getImageByFilename(req.params.filename);
  if (!image) {
    return res.status(404).json({ error: "Image not found" });
  }

  const maskPath = path.resolve(getMaskPath(image.path));
  if (!fs.existsSync(maskPath)) {
    return res.status(404).json({ error: "Segmentation mask not found" });
  }

  res.sendFile(maskPath);
});

// Serve static image files - must be last
router.get("/:filename", (_req, res) => {
  const { filename } = _req.params;

  // Look up the actual file path from the database
  const img = getImageByFilename(filename);
  if (!img) {
    return res.status(404).json({ error: "Image not found" });
  }

  const filePath = img.path;

  // Prevent directory traversal
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    return res.status(404).json({ error: "Image file not found on disk" });
  }

  res.sendFile(resolvedPath);
});

router.delete("/clear-all", (_req, res, next) => {
  if (isWorkflowRunning()) {
    return res.status(409).json({
      error: "Stop the workflow before deleting all generated images.",
    });
  }

  try {
    const deleted = clearAllImages();
    res.json({ success: true, deleted });
  } catch (err) {
    next(err);
  }
});

router.delete("/:imageId", (req, res, next) => {
  try {
    const deleted = deleteImageById(req.params.imageId);
    if (!deleted) {
      return res.status(404).json({ error: "Image not found" });
    }
    res.json({ success: true, deleted: 1 });
  } catch (err) {
    next(err);
  }
});

// Clear images for a specific job (called when workflow is stopped)
router.post("/clear", (_req, res, next) => {
  const { jobId } = _req.body;
  if (!jobId) {
    return res.status(400).json({ error: "jobId is required" });
  }

  try {
    const cleared = clearImagesByJobId(jobId);
    res.json({ success: true, cleared });
  } catch (err) {
    next(err);
  }
});

export default router;
