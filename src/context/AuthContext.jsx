import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { api } from "../api/index.js";

const AuthContext = createContext(null);

const readStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem("querydesk_user"));
  } catch {
    return null;
  }
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readStoredUser);

  const login = useCallback(async (email, password) => {
    const { token, user: u } = await api.login(email, password);
    localStorage.setItem("querydesk_token", token);
    localStorage.setItem("querydesk_user", JSON.stringify(u));
    setUser(u);
    return u;
  }, []);

  const register = useCallback(async (name, email, password) => {
    const data = await api.register(name, email, password);
    // Staff/admin sign-ups are created "pending": no token yet, an admin must approve them first.
    if (data.pending) return { pending: true, message: data.message };
    const { token, user: u } = data;
    localStorage.setItem("querydesk_token", token);
    localStorage.setItem("querydesk_user", JSON.stringify(u));
    setUser(u);
    return u;
  }, []);

  // The API client fires this when the server says the token is expired or the account was disabled.
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener("querydesk:unauthorized", onUnauthorized);
    return () => window.removeEventListener("querydesk:unauthorized", onUnauthorized);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("querydesk_token");
    localStorage.removeItem("querydesk_user");
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, login, register, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
