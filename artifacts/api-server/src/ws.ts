import { WebSocketServer, WebSocket } from "ws";
import { IncomingMessage } from "http";
import { Server } from "http";
import { logger } from "./lib/logger";

interface Client {
  ws: WebSocket;
  userId: string;
  name: string;
}

interface StoredMessage {
  id: string;
  fromId: string;
  fromName: string;
  text: string;
  timestamp: number;
}

interface StoredStatus {
  id: string;
  fromId: string;
  fromName: string;
  mediaUrl: string;
  mediaType: "image" | "video";
  caption: string;
  timestamp: number;
}

const clients = new Map<string, Client>();
const chatHistory: StoredMessage[] = [];
const statusHistory: StoredStatus[] = [];
const MAX_CHAT = 200;
const MAX_STATUS = 50;

function broadcast(data: object, excludeId?: string) {
  const msg = JSON.stringify(data);
  clients.forEach((client) => {
    if (client.userId !== excludeId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  });
}

function broadcastAll(data: object) {
  const msg = JSON.stringify(data);
  clients.forEach((client) => {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  });
}

function onlineList() {
  return Array.from(clients.values()).map((c) => ({ userId: c.userId, name: c.name }));
}

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: "/api/ws" });

  wss.on("connection", (ws: WebSocket, _req: IncomingMessage) => {
    let userId: string | null = null;

    ws.on("message", (raw) => {
      // Limit message size to 5MB (for images)
      if (raw.toString().length > 5_000_000) return;

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      const type = msg.type as string;

      // ── REGISTER ───────────────────────────────────────────────────
      if (type === "register") {
        userId = msg.userId as string;
        const name = (msg.name as string) || userId;

        clients.set(userId, { ws, userId, name });
        logger.info({ userId, name }, "Client registered");

        // Send history + online list to newcomer
        ws.send(JSON.stringify({
          type: "welcome",
          chatHistory,
          statusHistory,
          onlineUsers: onlineList(),
        }));

        // Tell everyone else someone joined
        broadcast({ type: "user-joined", userId, name, onlineUsers: onlineList() }, userId);
        return;
      }

      if (!userId) return;

      // ── UPDATE NAME ────────────────────────────────────────────────
      if (type === "update-name") {
        const client = clients.get(userId);
        if (client) {
          client.name = (msg.name as string) || userId;
          broadcastAll({ type: "online-users", onlineUsers: onlineList() });
        }
        return;
      }

      // ── GLOBAL CHAT MESSAGE ────────────────────────────────────────
      if (type === "chat") {
        const client = clients.get(userId);
        const stored: StoredMessage = {
          id: msg.id as string,
          fromId: userId,
          fromName: client?.name || userId,
          text: msg.text as string,
          timestamp: Date.now(),
        };
        chatHistory.push(stored);
        if (chatHistory.length > MAX_CHAT) chatHistory.shift();

        broadcastAll({ type: "chat", ...stored });
        return;
      }

      // ── CALL ANNOUNCE (broadcast to all) ──────────────────────────
      if (type === "call-announce") {
        const client = clients.get(userId);
        broadcast({
          type: "call-announce",
          fromId: userId,
          fromName: client?.name || userId,
        }, userId);
        return;
      }

      // ── CALL END (broadcast to all) ────────────────────────────────
      if (type === "call-end") {
        broadcastAll({ type: "call-end", fromId: userId });
        return;
      }

      // ── WEBRTC SIGNAL (direct to one peer) ────────────────────────
      if (type === "signal") {
        const to = msg.to as string;
        const target = clients.get(to);
        if (target && target.ws.readyState === WebSocket.OPEN) {
          const client = clients.get(userId);
          target.ws.send(JSON.stringify({
            type: "signal",
            from: userId,
            fromName: client?.name || userId,
            signal: msg.signal,
          }));
        }
        return;
      }

      // ── STATUS POST (broadcast + store) ───────────────────────────
      if (type === "status") {
        const client = clients.get(userId);
        const stored: StoredStatus = {
          id: msg.id as string,
          fromId: userId,
          fromName: client?.name || userId,
          mediaUrl: (msg.mediaUrl as string) || "",
          mediaType: (msg.mediaType as "image" | "video") || "image",
          caption: (msg.caption as string) || "",
          timestamp: Date.now(),
        };
        statusHistory.push(stored);
        if (statusHistory.length > MAX_STATUS) statusHistory.shift();

        broadcastAll({ type: "status", ...stored });
        return;
      }
    });

    ws.on("close", () => {
      if (userId) {
        clients.delete(userId);
        logger.info({ userId }, "Client disconnected");
        broadcastAll({ type: "user-left", userId, onlineUsers: onlineList() });
      }
    });

    ws.on("error", (err) => {
      logger.error({ err, userId }, "WebSocket error");
    });
  });

  logger.info("WebSocket server ready at /api/ws");
}
