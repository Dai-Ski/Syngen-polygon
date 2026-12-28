import { Router } from "express";
import crypto from "crypto";
import multer from "multer";
import path from "path";
import fs from "fs";
import { paths } from "../config";
import { log } from "../services/websocket";

const router = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, paths.models);
  },
  filename: (_req, _file, cb) => {
    cb(null, `${crypto.randomUUID()}.upload`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = [".glb", ".gltf", ".obj", ".fbx", ".stl", ".ply"];
    cb(null, allowed.includes(ext));
  },
});

// Track the latest uploaded model path (in-memory; in production use DB)
let currentModelPath: string | null = null;
let currentModelFilename: string | null = null;
let currentModelId: string | null = null;

export function getCurrentModelPath(): string | null {
  return currentModelPath;
}

export function getCurrentModelFilename(): string | null {
  return currentModelFilename;
}

export function getCurrentModelId(): string | null {
  return currentModelId;
}

router.post(
  "/upload",
  upload.single("file"),
  (req, res, next) => {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "No file uploaded or unsupported file type. Supported: .glb, .gltf, .obj, .fbx, .stl, .ply",
      });
    }

    try {
      const modelId = crypto
        .createHash("sha256")
        .update(fs.readFileSync(req.file.path))
        .digest("hex");
      const extension = path.extname(req.file.originalname).toLowerCase();
      const modelFilename = `${modelId}${extension}`;
      const modelPath = path.join(paths.models, modelFilename);

      if (fs.existsSync(modelPath)) {
        fs.unlinkSync(req.file.path);
      } else {
        fs.renameSync(req.file.path, modelPath);
      }

      currentModelPath = modelPath;
      currentModelFilename = req.file.originalname;
      currentModelId = modelId;

      log(`Model uploaded: ${req.file.originalname} (${req.file.size} bytes)`);

      res.json({
        success: true,
        filename: req.file.originalname,
        size: req.file.size,
        modelId,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
