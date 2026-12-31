import axios from "axios";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const t = localStorage.getItem("access_token");
  if (t) config.headers.Authorization = `Bearer ${t}`;
  // Have the server ask before a new status stops other people's timers. A resent request has its
  // body as text, so it is not asked about again.
  if (config.data?.status) config.params = { ...config.params, ask_timers: true };
  return config;
});

// Marking a task done, from any view, stops the timer running on it: say so and refresh the header.
api.interceptors.response.use((res) => {
  const stopped = res.data?.timer_stopped;
  if (stopped) {
    toast.success(`Timer stopped. ${Math.floor(stopped.minutes / 60)}h ${stopped.minutes % 60}m saved.`);
    window.dispatchEvent(new Event("timer-changed"));
  }
  return res;
}, (error) => {
  const detail = error.response?.data?.detail;
  if (detail?.code !== "timers_running") return Promise.reject(error);
  if (window.confirm(detail.msg)) return api({ ...error.config, params: undefined });
  error.response.data.detail = "Status not changed";
  return Promise.reject(error);
});

export function formatApiErrorDetail(detail) {
  if (detail == null) return "Something went wrong. Please try again.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail))
    return detail
      .map((e) => (e && typeof e.msg === "string" ? e.msg : JSON.stringify(e)))
      .filter(Boolean)
      .join(" ");
  if (detail && typeof detail.msg === "string") return detail.msg;
  return String(detail);
}
