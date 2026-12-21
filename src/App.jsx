import { Routes, Route, Navigate } from "react-router-dom";
import Sidebar from "./components/Sidebar.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Users from "./pages/Users.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import NewComplaint from "./pages/NewComplaint.jsx";
import Complaints from "./pages/Complaints.jsx";
import ComplaintDetail from "./pages/ComplaintDetail.jsx";
import Analytics from "./pages/Analytics.jsx";
import Queue from "./pages/Queue.jsx";
import Clusters from "./pages/Clusters.jsx";
import ResearchTrace from "./pages/ResearchTrace.jsx";
import Resources from "./pages/Resources.jsx";
import NotFound from "./pages/NotFound.jsx";
import { useAuth } from "./context/AuthContext.jsx";
import "./App.css";

export default function App() {
  const { user } = useAuth();

  return (
    <div className={user ? "shell" : ""}>
      {user && <Sidebar />}
      <main className={user ? "content" : ""}>
        <Routes>
          <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />

          <Route path="/register" element={user ? <Navigate to="/" replace /> : <Register />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/complaints" element={<Complaints />} />
            <Route path="/complaints/new" element={user?.role === "staff" ? <Navigate to="/" replace /> : <NewComplaint />} />
            <Route path="/complaints/:id" element={<ComplaintDetail />} />
            <Route path="/resources" element={<Resources />} />
          </Route>

          <Route element={<ProtectedRoute roles={["staff", "admin"]} />}>
            <Route path="/queue" element={<Queue />} />
            <Route path="/clusters" element={<Clusters />} />
            <Route path="/research" element={<ResearchTrace />} />
          </Route>

          <Route element={<ProtectedRoute role="admin" />}>
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/users" element={<Users />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </div>
  );
}