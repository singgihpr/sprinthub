import { ThemeProvider } from "next-themes";
import React from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { OrgProvider } from "@/context/OrgContext";
import { Toaster } from "@/components/ui/sonner";
import Login from "@/pages/Login";
import AuthCallback from "@/pages/AuthCallback";
import AcceptInvite from "@/pages/AcceptInvite";
import ResetPassword from "@/pages/ResetPassword";
import AppShell from "@/components/AppShell";
import Dashboard from "@/pages/Dashboard";
import Tasks from "@/pages/Tasks";
import TaskPage from "@/pages/TaskPage";
import Projects from "@/pages/Projects";
import Sprints from "@/pages/Sprints";
import Members from "@/pages/Members";
import TeamActivity from "@/pages/TeamActivity";
import ActivityLog from "@/pages/ActivityLog";
import Timesheet from "@/pages/Timesheet";
import MyWork from "@/pages/MyWork";
import Inbox from "@/pages/Inbox";
import Help from "@/pages/Help";
import Docs from "@/pages/Docs";
import Profile from "@/pages/Profile";
import Analytics from "@/pages/Analytics";
import Leaderboard from "@/pages/Leaderboard";

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-slate-500">Loading…</div>;
  if (!user || !user.user_id) return <Navigate to="/login" replace />;
  return children;
}

function AppRoutes() {
  const location = useLocation();
  if (location.hash?.includes("session_id=")) return <AuthCallback />;
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/accept-invite/:token" element={<AcceptInvite />} />
      <Route path="/reset-password/:token" element={<ResetPassword />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <OrgProvider>
              <AppShell />
            </OrgProvider>
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="tasks" element={<Tasks />} />
        <Route path="tasks/:taskId" element={<TaskPage />} />
        <Route path="projects" element={<Projects />} />
        <Route path="sprints" element={<Sprints />} />
        <Route path="members" element={<Members />} />
        <Route path="team" element={<TeamActivity />} />
        <Route path="activity" element={<ActivityLog />} />
        <Route path="timesheet" element={<Timesheet />} />
        <Route path="my-work" element={<MyWork />} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="help" element={<Help />} />
        <Route path="docs" element={<Docs />} />
        <Route path="docs/:docId" element={<Docs />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="leaderboard" element={<Leaderboard />} />
        <Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <div className="App">
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
            <Toaster />
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </div>
  );
}
