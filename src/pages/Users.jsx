import { useEffect, useState } from "react";
import { api } from "../api/index.js";
import { useAuth } from "../context/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { usePolling } from "../utils/usePolling.js";

const ROLES = ["user", "staff", "admin"];
const EMPTY = { name: "", email: "", password: "", role: "staff" };

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);
  const [resetId, setResetId] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  const load = () => api.getUsers().then(setUsers).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  usePolling(() => { api.getUsers().then(setUsers).catch(() => {}); }, 30000);

  const replace = (u) => setUsers((list) => list.map((x) => (x.id === u.id ? u : x)));
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const create = async (e) => {
    e.preventDefault();
    setError(""); setSuccess(""); setSaving(true);
    try {
      const created = await api.createUser(form);
      setUsers((list) => [...(list || []), created]);
      setSuccess(`${created.name} was added as ${created.role}.`);
      setForm(EMPTY);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const update = async (id, patch, okMessage) => {
    setError(""); setSuccess("");
    try {
      replace(await api.updateUser(id, patch));
      if (okMessage) setSuccess(okMessage);
    } catch (err) {
      setError(err.message);
    }
  };

  const resetPassword = async (u) => {
    await update(u.id, { password: newPassword }, `Password updated for ${u.name}.`);
    setResetId(null);
    setNewPassword("");
  };

  if (!users && !error) return <div className="spinner">Loading users...</div>;

  const q = query.trim().toLowerCase();
  const shown = (users || []).filter(
    (u) => (filter === "all" || u.role === filter) && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
  );

  return (
    <>
      <PageHeader eyebrow="Administration" title="Manage users" subtitle={`${users?.length ?? 0} accounts`} />

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <form className="card form-card" onSubmit={create} style={{ marginBottom: 20 }}>
        <h2>Add a staff or admin account</h2>
        <div className="form-row">
          <div className="field">
            <label htmlFor="u-name">Full name</label>
            <input id="u-name" value={form.name} onChange={set("name")} required />
          </div>
          <div className="field">
            <label htmlFor="u-email">Email</label>
            <input id="u-email" type="email" value={form.email} onChange={set("email")} required />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor="u-pass">Temporary password</label>
            <input id="u-pass" type="text" value={form.password} onChange={set("password")} minLength={6} required />
          </div>
          <div className="field">
            <label htmlFor="u-role">Role</label>
            <select id="u-role" value={form.role} onChange={set("role")}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>
        <button className="btn" disabled={saving}>{saving ? "Adding..." : "Add account"}</button>
      </form>

      <div className="toolbar">
        <input placeholder="Search by name or email..." value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>

      <div className="card table-card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={5} className="empty">No users found.</td></tr>}
              {shown.map((u) => {
                const self = u.id === me.id;
                return (
                  <tr key={u.id}>
                    <td><strong>{u.name}</strong>{self && <span className="muted"> (you)</span>}</td>
                    <td className="muted">{u.email}</td>
                    <td>
                      <select className="select-sm" value={u.role} disabled={self}
                        onChange={(e) => update(u.id, { role: e.target.value }, `${u.name} is now ${e.target.value}.`)}>
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                    <td>{u.active ? "Active" : <span className="muted">Disabled / awaiting approval</span>}</td>
                    <td>
                      {resetId === u.id ? (
                        <span style={{ display: "inline-flex", gap: 6 }}>
                          <input className="select-sm" type="text" placeholder="New password" value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)} />
                          <button type="button" className="btn btn-outline" disabled={newPassword.length < 6} onClick={() => resetPassword(u)}>Save</button>
                          <button type="button" className="btn btn-outline" onClick={() => { setResetId(null); setNewPassword(""); }}>Cancel</button>
                        </span>
                      ) : (
                        <span style={{ display: "inline-flex", gap: 6 }}>
                          <button type="button" className="btn btn-outline" onClick={() => { setResetId(u.id); setNewPassword(""); }}>Reset password</button>
                          {!self && (
                            <button type="button" className="btn btn-outline"
                              onClick={() => update(u.id, { active: !u.active }, `${u.name} was ${u.active ? "disabled" : "approved / enabled"}.`)}>
                              {u.active ? "Disable" : "Approve"}
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
