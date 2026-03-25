import { WebSocketServer, WebSocket } from "ws";
import { IncomingMessage } from "http";
import { Server } from "http";
import { logger } from "./lib/logger";

interface Client {
  ws: WebSocket;
  userId: string;
  name: string;
  presence: string;
}

interface StoredStatus {
  id: string; fromId: string; fromName: string;
  mediaUrl: string; mediaType: "image" | "video";
  caption: string; timestamp: number;
}

const clients = new Map<string, Client>();
const globalChat: object[] = [];
const statusHistory: StoredStatus[] = [];
const MAX_GLOBAL = 200;
const MAX_STATUS = 50;

function send(ws: WebSocket, data: object) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

function sendTo(userId: string, data: object) {
  const c = clients.get(userId);
  if (c) send(c.ws, data);
}

function broadcastAll(data: object, excludeId?: string) {
  const msg = JSON.stringify(data);
  clients.forEach((c) => {
    if (c.userId !== excludeId && c.ws.readyState === WebSocket.OPEN) c.ws.send(msg);
  });
}

function onlineList() {
  return Array.from(clients.values()).map((c) => ({ userId: c.userId, name: c.name, presence: c.presence }));
}

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: "/api/ws" });

  wss.on("connection", (ws: WebSocket, _req: IncomingMessage) => {
    let userId: string | null = null;

    ws.on("message", (raw) => {
      if (raw.toString().length > 6_000_000) return;
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      const type = msg.type as string;

      // ── REGISTER ─────────────────────────────────────────────────
      if (type === "register") {
        userId = msg.userId as string;
        const name = (msg.name as string) || userId;
        clients.set(userId, { ws, userId, name, presence: "online" });
        logger.info({ userId, name }, "registered");
        send(ws, { type: "welcome", globalChat, statusHistory, onlineUsers: onlineList() });
        broadcastAll({ type: "online-users", onlineUsers: onlineList() }, userId);
        return;
      }
      if (!userId) return;

      // ── UPDATE NAME ───────────────────────────────────────────────
      if (type === "update-name") {
        const c = clients.get(userId);
        if (c) { c.name = (msg.name as string) || userId; }
        broadcastAll({ type: "online-users", onlineUsers: onlineList() });
        return;
      }

      // ── SET PRESENCE ──────────────────────────────────────────────
      if (type === "set-presence") {
        const c = clients.get(userId);
        if (c) { c.presence = (msg.presence as string) || "online"; }
        broadcastAll({ type: "online-users", onlineUsers: onlineList() });
        return;
      }

      // ── GLOBAL CHAT ───────────────────────────────────────────────
      if (type === "chat") {
        const c = clients.get(userId);
        const stored: Record<string, unknown> = {
          type: "chat", id: msg.id, fromId: userId, fromName: c?.name || userId,
          text: msg.text, timestamp: Date.now(),
        };
        if (msg.mediaUrl) { stored.mediaUrl = msg.mediaUrl; stored.mediaType = msg.mediaType || "image"; }
        globalChat.push(stored);
        if (globalChat.length > MAX_GLOBAL) globalChat.shift();
        broadcastAll(stored);
        return;
      }

      // ── DIRECT MESSAGE ────────────────────────────────────────────
      if (type === "dm") {
        const to = msg.to as string;
        const c = clients.get(userId);
        const payload: Record<string, unknown> = {
          type: "dm", id: msg.id, from: userId, fromName: c?.name || userId,
          to, text: msg.text, timestamp: Date.now(),
        };
        if (msg.mediaUrl) { payload.mediaUrl = msg.mediaUrl; payload.mediaType = msg.mediaType || "image"; }
        sendTo(to, payload);
        return;
      }

      // ── GROUP MESSAGE ─────────────────────────────────────────────
      if (type === "group-message") {
        const memberIds = (msg.memberIds as string[]) || [];
        const c = clients.get(userId);
        const payload: Record<string, unknown> = {
          type: "group-message", id: msg.id, from: userId, fromName: c?.name || userId,
          groupId: msg.groupId, groupName: msg.groupName, text: msg.text, timestamp: Date.now(),
        };
        if (msg.mediaUrl) { payload.mediaUrl = msg.mediaUrl; payload.mediaType = msg.mediaType || "image"; }
        memberIds.forEach((mid) => { if (mid !== userId) sendTo(mid, payload); });
        return;
      }

      // ── DELETE MESSAGE ────────────────────────────────────────────
      if (type === "delete-message") {
        const to = msg.to as string | undefined;
        const payload = { type: "delete-message", msgId: msg.msgId, convKey: msg.convKey, fromId: userId };
        if (to) sendTo(to, payload);
        return;
      }

      // ── CALL A SPECIFIC CONTACT ───────────────────────────────────
      if (type === "call-contact") {
        const to = msg.to as string;
        const c = clients.get(userId);
        sendTo(to, { type: "call-announce", fromId: userId, fromName: c?.name || userId });
        return;
      }

      // ── CALL ACCEPTED (notify caller so they can start WebRTC) ────
      if (type === "call-accepted") {
        const to = msg.to as string;
        const c = clients.get(userId);
        sendTo(to, { type: "call-accepted", fromId: userId, fromName: c?.name || userId });
        return;
      }

      // ── CALL END ──────────────────────────────────────────────────
      if (type === "call-end") {
        const to = msg.to as string | undefined;
        if (to) sendTo(to, { type: "call-end", fromId: userId });
        else broadcastAll({ type: "call-end", fromId: userId });
        return;
      }

      // ── WEBRTC SIGNAL ─────────────────────────────────────────────
      if (type === "signal") {
        const to = msg.to as string;
        const c = clients.get(userId);
        sendTo(to, { type: "signal", from: userId, fromName: c?.name || userId, signal: msg.signal });
        return;
      }

      // ── STATUS POST ───────────────────────────────────────────────
      if (type === "status") {
        const c = clients.get(userId);
        const stored: StoredStatus = {
          id: msg.id as string, fromId: userId, fromName: c?.name || userId,
          mediaUrl: (msg.mediaUrl as string) || "", mediaType: (msg.mediaType as "image" | "video") || "image",
          caption: (msg.caption as string) || "", timestamp: Date.now(),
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
        broadcastAll({ type: "online-users", onlineUsers: onlineList() });
        logger.info({ userId }, "disconnected");
      }
    });

    ws.on("error", (err) => logger.error({ err, userId }, "ws error"));
  });

  logger.info("WebSocket server ready at /api/ws");
}
