import React from "react";
import { Navigate } from "react-router-dom";
import Dashboard from "@/pages/Dashboard";
import { useOrg } from "@/context/OrgContext";

export default function Analytics() {
  const { currentOrg } = useOrg();
  // Guests (clients) get the Dashboard only, not the analytics report.
  if (currentOrg?.role === "guest") return <Navigate to="/dashboard" replace />;
  return <Dashboard withPeriodFilter />;
}
