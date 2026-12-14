import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { env } from "./env.js";
import { AppError } from "../middleware/error.js";

export const MAX_FILES = 5;
export const MAX_FILE_MB = 5;

const ALLOWED = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
]);

fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

export const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, env.UPLOAD_DIR),
    // Random stored name: the original name is kept only in the database.
    filename: (_req, file, cb) =>
      cb(null, crypto.randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase().slice(0, 10)),
  }),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: MAX_FILES },
  fileFilter: (_req, file, cb) => {
    const ok = file.mimetype.startsWith("image/") || ALLOWED.has(file.mimetype);
    cb(ok ? null : new AppError(400, `${file.originalname}: this file type is not allowed`), ok);
  },
});

export const removeFiles = (files = []) =>
  Promise.all(files.map((f) => fs.promises.unlink(f.path).catch(() => {})));
