// client-web/src/services/socket.js
import { io } from "socket.io-client";

// mismo host del sitio, con path /socket.io (proxy Nginx)
const socket = io("/", {
  path: "/socket.io/",
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
});

export default socket;
