import crypto from "crypto";
import fs from "fs";
import path from "path";
import { config } from "../config";
import { JobRecord, ImageRecord } from "../types";

interface Database {
  jobs: Record<string, JobRecord>;
  images: ImageRecord[];
}

let db: Database | null = null;
let dbPath: string;

function getDbPath(): string {
  if (!dbPath) {
    dbPath = path.join(config.outputDir, "database.json");
  }
  return dbPath;
}

function loadDb(): Database {
  const dbFile = getDbPath();
  if (fs.existsSync(dbFile)) {
    const data = fs.readFileSync(dbFile, "utf-8");
    try {
      return JSON.parse(data) as Database;
    } catch {
      console.warn("[DB] Corrupted database file, starting fresh");
    }
  }
  return { jobs: {}, images: [] };
}

function saveDb(data: Database): void {
  const dbFile = getDbPath();
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  fs.writeFileSync(dbFile, JSON.stringify(data, null, 2), "utf-8");
}

export function getDb(): Database {
  if (!db) {
    db = loadDb();
  }
  return db;
}

export function initDb(): void {
  if (!db) {
    db = loadDb();
  }
  migrateLegacyModelIds(db);
  console.log("[DB] JSON file database initialized at", getDbPath());
}

function migrateLegacyModelIds(database: Database): void {
  const hashesByPath = new Map<string, string | undefined>();
  let changed = false;

  for (const job of Object.values(database.jobs)) {
    if (job.modelId) continue;

    if (!hashesByPath.has(job.modelPath)) {
      const modelId = fs.existsSync(job.modelPath)
        ? crypto.createHash("sha256").update(fs.readFileSync(job.modelPath)).digest("hex")
        : undefined;
      hashesByPath.set(job.modelPath, modelId);
    }

    const modelId = hashesByPath.get(job.modelPath);
    if (modelId) {
      job.modelId = modelId;
      changed = true;
    }
  }

  for (const image of database.images) {
    if (image.modelId) continue;
    const modelId = database.jobs[image.jobId]?.modelId;
    if (modelId) {
      image.modelId = modelId;
      changed = true;
    }
  }

  if (changed) {
    saveDb(database);
  }
}

export function insertJob(job: JobRecord): void {
  const database = getDb();
  database.jobs[job.id] = job;
  saveDb(database);
}

export function updateJobStatus(
  jobId: string,
  status: JobRecord["status"],
  completedAt?: string
): void {
  const database = getDb();
  if (database.jobs[jobId]) {
    database.jobs[jobId].status = status;
    if (completedAt) {
      database.jobs[jobId].completedAt = completedAt;
    }
    saveDb(database);
  }
}

export function getJob(jobId: string): JobRecord | undefined {
  const database = getDb();
  return database.jobs[jobId];
}

export function insertImageRecord(image: ImageRecord): void {
  const database = getDb();
  database.images.push(image);
  saveDb(database);
}

export function getImageCount(modelId?: string): number {
  const database = getDb();
  return modelId
    ? database.images.filter((image) => image.modelId === modelId).length
    : database.images.length;
}

export function getLatestImages(limit: number, offset: number, modelId?: string): ImageRecord[] {
  const database = getDb();
  const filtered = modelId
    ? database.images.filter((image) => image.modelId === modelId)
    : database.images;
  const sorted = [...filtered].reverse();
  return sorted.slice(offset, offset + limit);
}

export function getImageByFilename(filename: string): ImageRecord | undefined {
  const database = getDb();
  return database.images.find((img) => img.filename === filename);
}

function removeImageFile(image: ImageRecord): void {
  const runsDir = path.resolve(config.outputDir, "runs");
  const filePath = path.resolve(image.path);
  const relativePath = path.relative(runsDir, filePath);
  const pathParts = relativePath.split(path.sep);
  if (
    !relativePath ||
    relativePath === ".." ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath) ||
    pathParts.length < 3 ||
    pathParts[1] !== "images"
  ) {
    throw new Error(`Refusing to delete image outside generated image folders: ${image.filename}`);
  }

  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

function removeImageRecords(predicate: (image: ImageRecord) => boolean): number {
  const database = getDb();
  const matches = database.images.filter(predicate);
  const deletedIds = new Set<string>();
  const failures: string[] = [];

  for (const image of matches) {
    try {
      removeImageFile(image);
      deletedIds.add(image.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push(`${image.filename}: ${message}`);
    }
  }

  if (deletedIds.size > 0) {
    database.images = database.images.filter((image) => !deletedIds.has(image.id));
    saveDb(database);
  }

  if (failures.length > 0) {
    throw new Error(
      `Deleted ${deletedIds.size} image(s), but failed to delete ${failures.length}: ${failures.join("; ")}`
    );
  }

  return deletedIds.size;
}

export function deleteImageById(imageId: string): boolean {
  const database = getDb();
  if (!database.images.some((image) => image.id === imageId)) {
    return false;
  }
  return removeImageRecords((image) => image.id === imageId) === 1;
}

export function clearAllImages(): number {
  return removeImageRecords(() => true);
}

export function clearImagesByJobId(jobId: string): number {
  return removeImageRecords((image) => image.jobId === jobId);
}
