import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { AppError } from "./error.js";

export async function protect(req, _res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) throw new AppError(401, "Not authenticated");

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET);
  } catch {
    throw new AppError(401, "Session expired. Please log in again.");
  }
  const user = await User.findById(payload.id);
  if (!user) throw new AppError(401, "This account no longer exists");
  if (user.active === false) throw new AppError(403, "This account is disabled or still waiting for admin approval.");
  req.user = user;
  next();
}

export const authorize = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw new AppError(403, "You do not have permission to do this");
  next();
};
