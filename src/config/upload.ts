import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { ApiError } from "../utils/api-error";

import { appConfig } from "./app.config";

const UPLOAD_DIR = path.join(process.cwd(), "uploads");
const UPLOAD_DIRs = appConfig.upload.subdirs;

// Ensure uploads directory exists
for (const dir of Object.values(UPLOAD_DIRs)) {
  if (!fs.existsSync(UPLOAD_DIR + dir)) {
    fs.mkdirSync(UPLOAD_DIR + dir, { recursive: true });
  }
}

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
  const mimeOk = Object.values(appConfig.upload.allowedMimeTypes).flat().includes(file.mimetype);
  const extOk = Object.values(appConfig.upload.allowedExtensions).flat().includes(ext);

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
    fileSize: appConfig.upload.maxFileSize,
    files: appConfig.upload.maxFiles,
  },
});

const agentStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR + UPLOAD_DIRs.agent);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = crypto.randomUUID();
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

const agentThumbnailFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const mimeOk = appConfig.upload.allowedMimeTypes.IMAGE.includes(file.mimetype);
  const extOk = appConfig.upload.allowedExtensions.IMAGE.includes(ext);

  if (mimeOk && extOk) {
    cb(null, true);
  } else {
    cb(new ApiError(400, "Invalid thumbnail format. Only PNG, JPG, JPEG, and WEBP are allowed."));
  }
};

export const agentUpload = multer({
  storage: agentStorage,
  fileFilter: agentThumbnailFilter,
  limits: {
    fileSize: appConfig.upload.maxFileSize,
    files: appConfig.upload.maxFiles,
  },
});
