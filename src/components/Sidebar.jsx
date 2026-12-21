import { NavLink, Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import Icon from "./Icon.jsx";
import Avatar from "./Avatar.jsx";

const LIST_LABEL = { user: "My Complaints", staff: "Assigned to Me", admin: "All Complaints" };

export default function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const links = [
    { to: "/", label: "Dashboard", icon: "grid", end: true },
    ...(user.role !== "staff" ? [{ to: "/complaints/new", label: "New Complaint", icon: "plus" }] : []),
    { to: "/complaints", label: LIST_LABEL[user.role], icon: "inbox", end: true },
    ...(user.role === "admin" || user.role === "staff"
      ? [
          { to: "/queue", label: "Ranked Queue", icon: "list" },
          { to: "/clusters", label: "Duplicate Clusters", icon: "git" },
          { to: "/research", label: "Research Trace", icon: "shield" },
        ]
      : []),
    ...(user.role === "admin"
      ? [
          { to: "/analytics", label: "Analytics", icon: "chart" },
          { to: "/users", label: "Manage Users", icon: "users" },
        ]
      : []),
    { to: "/resources", label: "Resources", icon: "briefcase" },
  ];

  return (
    <aside className="sidebar">
      <Link to="/" className="brand">
        <span className="brand-mark"><Icon name="shield" size={20} /></span>
        <span>
          <span className="brand-name">QueryDesk</span>
          <span className="brand-tag">Support Management</span>
        </span>
      </Link>

      <nav className="side-nav">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className="side-link">
            <Icon name={l.icon} />
            <span>{l.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="side-user">
        <Avatar name={user.name} />
        <div className="side-user-info">
          <strong>{user.name}</strong>
          <span>{user.role}</span>
        </div>
        <button className="icon-btn" onClick={handleLogout} title="Sign out" aria-label="Sign out">
          <Icon name="logout" />
        </button>
      </div>
    </aside>
  );
}