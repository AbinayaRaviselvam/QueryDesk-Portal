import { mockApi } from "./mock.js";

export const isMock = import.meta.env.VITE_USE_MOCK !== "false";
export const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

const getToken = () => localStorage.getItem("querydesk_token");

async function request(path, { method = "GET", body } = {}) {
  const headers = {};
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (body && !isForm) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });

  if (!res.ok) {
    // Expired / invalid token: clear the session so the app sends the user back to the login page.
    if (res.status === 401 && token && path !== "/auth/login") {
      localStorage.removeItem("querydesk_token");
      localStorage.removeItem("querydesk_user");
      window.dispatchEvent(new Event("querydesk:unauthorized"));
    }
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data.detail) message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
    } catch { /* ignore */ }
    throw new Error(message);
  }
  return res.status === 204 ? null : res.json();
}

// Same signatures as mockApi. The real backend identifies the user from the JWT,
// so the `user` argument is ignored here.
const realApi = {
  login: (email, password) => request("/auth/login", { method: "POST", body: { email, password } }),

  register: (name, email, password) => request("/auth/register", { method: "POST", body: { name, email, password } }),

  getUsers: () => request("/admin/users"),
  createUser: (data) => request("/admin/users", { method: "POST", body: data }),
  updateUser: (id, patch) => request(`/admin/users/${id}`, { method: "PATCH", body: patch }),

  getComplaints: () => request("/complaints"),
  getComplaint: (id) => request(`/complaints/${id}`),
  createComplaint: (_user, data) => {
    const form = new FormData();
    form.append("title", data.title);
    form.append("description", data.description);
    form.append("category", data.category || "Auto");
    form.append("priority", data.priority || "Auto");
    form.append("group", data.group || "Auto");
    (data.files || []).forEach((f) => form.append("files", f));
    return request("/complaints", { method: "POST", body: form });
  },
  updateComplaint: (id, _user, patch) => request(`/complaints/${id}`, { method: "PATCH", body: patch }),
  overrideScore: (id, _user, data) => request(`/complaints/${id}/override`, { method: "POST", body: data }),
  addComment: (id, _user, data) => request(`/complaints/${id}/comments`, { method: "POST", body: data }),

  getQueue: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") qs.set(k, String(v));
    });
    const q = qs.toString();
    return request(`/complaints/queue${q ? `?${q}` : ""}`);
  },
  getClusters: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All" && v !== "all") qs.set(k, String(v));
    });
    const q = qs.toString();
    return request(`/clusters${q ? `?${q}` : ""}`);
  },
  getCluster: (id) => request(`/clusters/${id}`),
  confirmCluster: (id, _user, data = {}) => request(`/clusters/${id}/confirm`, { method: "POST", body: data }),
  splitCluster: (id, _user, data) => request(`/clusters/${id}/split`, { method: "POST", body: data }),
  getPropensity: () => request("/hdps/propensity"),
  getAuditLogs: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") qs.set(k, String(v));
    });
    const q = qs.toString();
    return request(`/hdps/audit-logs${q ? `?${q}` : ""}`);
  },
  downloadAuditLogsCsv: async () => {
    const token = getToken();
    const res = await fetch(`${BASE_URL}/hdps/audit-logs?format=csv&limit=2000`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    return res.text();
  },

  getResearchTrace: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") qs.set(k, String(v));
    });
    const q = qs.toString();
    return request(`/hdps/research/trace${q ? `?${q}` : ""}`);
  },
  getComplaintResearchTrace: (id, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const q = qs.toString();
    return request(`/hdps/research/trace/${id}${q ? `?${q}` : ""}`);
  },
  runResearchValidation: (body = {}) => request("/hdps/research/validate", { method: "POST", body }),
  downloadResearchExport: async (format, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries({ ...params, format }).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") qs.set(k, String(v));
    });
    const token = getToken();
    const res = await fetch(`${BASE_URL}/hdps/research/trace?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = `Export failed (${res.status})`;
      try {
        const d = await res.json();
        if (d.detail) msg = d.detail;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    const disp = res.headers.get("Content-Disposition") || "";
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : `querydesk-research-trace.${format === "xlsx" ? "xlsx" : format}`;
    const blob = await res.blob();
    return { blob, filename, hash: res.headers.get("X-Reproducibility-Hash") || "" };
  },

  getStaff: () => request("/staff"),
  getAnalytics: () => request("/analytics"),

  getResources: () => request("/resources"),
  getBookings: (resourceId) => request(`/bookings?resource_id=${resourceId}`),
  createBooking: (_user, data) => request("/bookings", { method: "POST", body: data }),
};

export const api = isMock ? mockApi : realApi;
