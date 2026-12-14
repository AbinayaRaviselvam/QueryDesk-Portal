import "dotenv/config";
import path from "path";

const required = ["MONGO_URI", "JWT_SECRET"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing ${key} in .env (copy .env.example to .env first).`);
    process.exit(1);
  }
}

export const env = {
  PORT: Number(process.env.PORT) || 8000,
  MONGO_URI: process.env.MONGO_URI,
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "7d",
  CLIENT_URLS: (process.env.CLIENT_URL || "http://localhost:5173").split(",").map((s) => s.trim()),
  // Set TRUST_PROXY=1 when deployed behind Nginx / Render / Railway / Heroku so rate limits see each user's real IP.
  TRUST_PROXY: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : false,
  // Optional: only these email domains may self-register, e.g. "yourcollege.edu,students.yourcollege.edu"
  ALLOWED_EMAIL_DOMAINS: (process.env.ALLOWED_EMAIL_DOMAINS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  // Role from email domain, e.g. "student.tce.edu:user,staff.tce.edu:staff,admin.tce.edu:admin".
  // When set, people can only sign up with one of these domains and get the matching role.
  ROLE_DOMAINS: new Map(
    (process.env.ROLE_EMAIL_DOMAINS || "")
      .split(",")
      .map((pair) => pair.split(":").map((x) => x.trim().toLowerCase()))
      .filter(([domain, role]) => domain && ["user", "staff", "admin"].includes(role))
  ),
  // false (default): staff/admin self-signups wait for an admin to approve them in Manage Users.
  // true: they are active immediately (only safe if you verify emails some other way).
  AUTO_APPROVE_PRIVILEGED: process.env.AUTO_APPROVE_PRIVILEGED === "true",
  UPLOAD_DIR: path.resolve(process.env.UPLOAD_DIR || "uploads"),
  isProd: process.env.NODE_ENV === "production",
};
