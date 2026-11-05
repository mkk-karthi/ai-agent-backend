import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { ApiError } from "../utils/api-error";

const UPLOAD_DIR = path.join(process.cwd(), "uploads");
const UPLOAD_DIRs = { chat: "/user/chat", avatar: "/user/avatar", tool: "/admin/tool" };

// Ensure uploads directory exists
for (const dir of Object.values(UPLOAD_DIRs)) {
  if (!fs.existsSync(UPLOAD_DIR + dir)) {
    fs.mkdirSync(UPLOAD_DIR + dir, { recursive: true });
  }
}

export const ALLOWED_MIME_TYPES = [
  // Documents
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown",
  // Images
  "image/png",
  "image/jpeg",
  "image/jpg",
  // Spreadsheets / tabular
  "text/csv",
  // Code / data files
  "application/json",
  "application/xml",
  "text/xml",
  "text/html",
  "text/css",
  "application/javascript",
  "text/javascript",
];

export const ALLOWED_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".txt",
  ".md",
  ".png",
  ".jpg",
  ".jpeg",
  ".csv",
  ".json",
  ".xml",
  ".html",
  ".css",
  ".js",
];

import { env } from "./env";

export const MAX_FILE_SIZE = env.MAX_FILE_SIZE; // from env
export const MAX_FILES = env.MAX_FILES; // from env

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (_file.fieldname === "files") {
      cb(null, UPLOAD_DIR + UPLOAD_DIRs.chat);
    } else {
      cb(null, UPLOAD_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = crypto.randomUUID();
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

const fileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mimeOk = ALLOWED_MIME_TYPES.includes(file.mimetype);
  const extOk = ALLOWED_EXTENSIONS.includes(ext);

  if (mimeOk && extOk) {
    cb(null, true);
  } else {
    cb(new ApiError(400, `File type not allowed: ${file.originalname}`));
  }
};

export const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: MAX_FILES,
  },
});
