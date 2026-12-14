import { Router } from "express";
import rateLimit from "express-rate-limit";
import { login, register, me } from "../controllers/authController.js";
import { protect } from "../middleware/auth.js";

// Login: only FAILED attempts count, so many people logging in from one campus/NAT IP don't lock each other out.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { detail: "Too many failed attempts. Please try again in a few minutes." },
});

// Register: generous per-IP cap (a whole hostel may share one IP) just to stop bulk spam.
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { detail: "Too many sign-ups from this network. Please try again later." },
});

const router = Router();
router.post("/login", loginLimiter, login);
router.post("/register", registerLimiter, register);
router.get("/me", protect, me);
export default router;
