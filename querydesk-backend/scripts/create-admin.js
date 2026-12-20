// Usage: npm run create-admin -- "Full Name" admin@yourcollege.edu StrongPassword [role]
// Creates (or promotes) an account WITHOUT touching any other data. Safe to run on a live database.
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { nextId } from "../models/Counter.js";
import { ROLES } from "../utils/constants.js";

const [name, emailRaw, password, role = "admin"] = process.argv.slice(2);
if (!name || !emailRaw || !password) {
  console.error('Usage: npm run create-admin -- "Full Name" email password [user|staff|admin]');
  process.exit(1);
}
if (!ROLES.includes(role)) { console.error(`Role must be one of: ${ROLES.join(", ")}`); process.exit(1); }
if (password.length < 6) { console.error("Password must be at least 6 characters"); process.exit(1); }

const email = emailRaw.toLowerCase().trim();
await mongoose.connect(env.MONGO_URI);
console.log("Connected to:", mongoose.connection.host, "/", mongoose.connection.name);

const existing = await User.findOne({ email });
if (existing) {
  existing.role = role;
  existing.active = true;
  existing.password = password; // re-hashed by the pre-save hook
  await existing.save();
  console.log(`Updated existing account ${email}: role=${role}, password reset, enabled.`);
} else {
  await User.create({ _id: await nextId("users"), name, email, password, role });
  console.log(`Created ${role} account ${email}.`);
}
await mongoose.disconnect();
