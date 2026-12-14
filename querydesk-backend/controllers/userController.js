import { User } from "../models/User.js";
import { Complaint } from "../models/Complaint.js";
import { nextId } from "../models/Counter.js";
import { AppError } from "../middleware/error.js";
import { ROLES, DONE_STATUSES } from "../utils/constants.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const out = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  active: u.active !== false,
  created_at: u.createdAt ? new Date(u.createdAt).toISOString() : null,
});

const parseId = (raw) => {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new AppError(404, "User not found");
  return id;
};

// GET /admin/users?role=staff
export async function listUsers(req, res) {
  const filter = ROLES.includes(req.query.role) ? { role: req.query.role } : {};
  const users = await User.find(filter).sort({ role: 1, name: 1 }).lean();
  res.json(users.map(out));
}

// POST /admin/users  { name, email, password, role }
export async function createUser(req, res) {
  const { name, email, password, role } = req.body ?? {};
  if (!name?.trim() || !email?.trim() || !password) throw new AppError(400, "Name, email and password are required");
  if (!ROLES.includes(role)) throw new AppError(400, "Role must be user, staff or admin");
  const cleanEmail = String(email).toLowerCase().trim();
  if (!EMAIL_RE.test(cleanEmail)) throw new AppError(400, "Enter a valid email address");
  if (String(password).length < 6) throw new AppError(400, "Password must be at least 6 characters");
  if (await User.exists({ email: cleanEmail })) throw new AppError(409, "An account with this email already exists");

  const user = await User.create({ _id: await nextId("users"), name, email: cleanEmail, password: String(password), role });
  res.status(201).json(out(user));
}

// PATCH /admin/users/:id  { name?, role?, active?, password? }
export async function updateUser(req, res) {
  const id = parseId(req.params.id);
  const user = await User.findById(id);
  if (!user) throw new AppError(404, "User not found");

  const { name, role, active, password } = req.body ?? {};
  const isSelf = user._id === req.user._id;

  if (name !== undefined) {
    if (!String(name).trim()) throw new AppError(400, "Name cannot be empty");
    user.name = name;
  }
  if (role !== undefined && role !== user.role) {
    if (!ROLES.includes(role)) throw new AppError(400, "Role must be user, staff or admin");
    if (isSelf) throw new AppError(400, "You cannot change your own role");
    user.role = role;
  }
  if (active !== undefined && Boolean(active) !== (user.active !== false)) {
    if (isSelf) throw new AppError(400, "You cannot disable your own account");
    user.active = Boolean(active);
  }
  if (password !== undefined && password !== "") {
    if (String(password).length < 6) throw new AppError(400, "Password must be at least 6 characters");
    user.password = String(password); // hashed by the pre-save hook
  }
  await user.save();

  // If a staff member was demoted or disabled, free up their open complaints so admins can reassign them.
  if (user.role !== "staff" || user.active === false) {
    const open = await Complaint.updateMany(
      { assignedTo: user._id, status: { $nin: DONE_STATUSES } },
      { $set: { assignedTo: null, status: "Open" }, $push: { history: { label: `Unassigned (${user.name} is no longer active staff)`, by: req.user.name, at: new Date() } } }
    );
    if (open.modifiedCount) console.log(`Unassigned ${open.modifiedCount} complaint(s) from user ${user._id}`);
  }
  res.json(out(user));
}
