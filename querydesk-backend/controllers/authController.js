import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { nextId } from "../models/Counter.js";
import { AppError } from "../middleware/error.js";
import { userPublic } from "../utils/serialize.js";

const issueToken = (user) =>
  jwt.sign({ id: user._id, role: user.role }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function login(req, res) {
  const { email, password } = req.body ?? {};
  if (!email || !password) throw new AppError(400, "Email and password are required");

  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select("+password");
  if (!user || !(await user.matchesPassword(String(password)))) {
    throw new AppError(401, "Invalid email or password");
  }
  if (user.active === false) throw new AppError(403, "This account is disabled or still waiting for admin approval.");
  res.json({ token: issueToken(user), user: userPublic(user) });
}

// Public sign-up: role is taken from the email domain (ROLE_EMAIL_DOMAINS), otherwise "user".
export async function register(req, res) {
  const { name, email, password } = req.body ?? {};
  if (!name?.trim() || !email?.trim() || !password) throw new AppError(400, "Name, email and password are required");
  const cleanEmail = String(email).toLowerCase().trim();
  if (!EMAIL_RE.test(cleanEmail)) throw new AppError(400, "Enter a valid email address");
  if (String(password).length < 6) throw new AppError(400, "Password must be at least 6 characters");

  const domain = cleanEmail.split("@")[1];
  let role = "user";
  let active = true;

  if (env.ROLE_DOMAINS.size) {
    // The role comes from the email domain: ananya@student.tce.edu -> user, rahul@staff.tce.edu -> staff, ...
    const mapped = env.ROLE_DOMAINS.get(domain);
    if (!mapped) {
      throw new AppError(400, `Use your college email. Allowed: ${[...env.ROLE_DOMAINS.keys()].map((d) => "@" + d).join(", ")}`);
    }
    role = mapped;
    // Anyone can type an admin address, so staff/admin sign-ups must be approved by an existing admin first.
    if (role !== "user" && !env.AUTO_APPROVE_PRIVILEGED) active = false;
  } else if (env.ALLOWED_EMAIL_DOMAINS.length && !env.ALLOWED_EMAIL_DOMAINS.includes(domain)) {
    throw new AppError(400, `Registration is limited to: ${env.ALLOWED_EMAIL_DOMAINS.map((d) => "@" + d).join(", ")}`);
  }

  const exists = await User.exists({ email: cleanEmail });
  if (exists) throw new AppError(409, "An account with this email already exists");

  const user = await User.create({ _id: await nextId("users"), name, email: cleanEmail, password: String(password), role, active });
  if (!active) {
    return res.status(201).json({
      pending: true,
      message: `Your ${role} account was created and is waiting for an administrator to approve it. You can log in once it is approved.`,
    });
  }
  res.status(201).json({ token: issueToken(user), user: userPublic(user) });
}

export const me = (req, res) => res.json(userPublic(req.user));
