import multer from "multer";

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const notFound = (_req, res) => res.status(404).json({ detail: "Route not found" });

// The frontend reads `detail` from error responses.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) return res.status(err.status).json({ detail: err.message });

  if (err instanceof multer.MulterError) {
    const map = {
      LIMIT_FILE_SIZE: "A file is larger than 5 MB.",
      LIMIT_FILE_COUNT: "You can attach up to 5 files.",
      LIMIT_UNEXPECTED_FILE: "Unexpected file field.",
    };
    return res.status(400).json({ detail: map[err.code] || err.message });
  }
  if (err.name === "ValidationError") {
    return res.status(400).json({ detail: Object.values(err.errors).map((e) => e.message).join(", ") });
  }
  if (err.code === 11000) return res.status(409).json({ detail: "That value is already in use" });
  if (err.name === "SyntaxError" && err.status === 400) return res.status(400).json({ detail: "Invalid JSON body" });

  console.error(err);
  res.status(500).json({ detail: "Something went wrong on the server" });
}
