const useLocal =
  typeof window !== "undefined" &&
  ["localhost", "127.0.0.1"].includes(window.location.hostname) &&
  import.meta.env.VITE_USE_LOCAL_API === "true";

const API_URL = useLocal
  ? "http://127.0.0.1:8000/api"
  : "https://enviguard-backend.onrender.com/api";

export const WS_URL = API_URL.replace(/^http/, "ws").replace(/\/api$/, "/ws/live");

export default API_URL;
