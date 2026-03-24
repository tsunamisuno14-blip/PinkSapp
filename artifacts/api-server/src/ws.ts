import { WebSocketServer, WebSocket } from "ws";
import { IncomingMessage } from "http";
import { Server } from "http";
import { logger } from "./lib/logger";

interface RegisteredClient {
  ws: WebSocket;
  userId: string;
  name?: string;
}

const clients = new Map<string, RegisteredClient>();

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: "/api/ws" });

  wss.on("connection", (ws: WebSocket, _req: IncomingMessage) => {
    let userId: string | null = null;

    ws.on("message", (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      const type = msg.type as string;

      if (type === "register") {
        userId = msg.userId as string;
        const name = msg.name as string | undefined;
        clients.set(userId, { ws, userId, name });
        logger.info({ userId }, "Client registered");
        ws.send(JSON.stringify({ type: "registered", userId }));
        return;
      }

      if (!userId) return;

      if (type === "message") {
        const to = msg.to as string;
        const target = clients.get(to);
        if (target && target.ws.readyState === WebSocket.OPEN) {
          target.ws.send(
            JSON.stringify({
              type: "message",
              from: userId,
              fromName: msg.fromName,
              text: msg.text,
              id: msg.id,
            })
          );
        }
        return;
      }

      if (type === "signal") {
        const to = msg.to as string;
        const target = clients.get(to);
        if (target && target.ws.readyState === WebSocket.OPEN) {
          target.ws.send(
            JSON.stringify({
              type: "signal",
              from: userId,
              fromName: msg.fromName,
              signal: msg.signal,
            })
          );
        }
        return;
      }

      if (type === "status") {
        // Broadcast status post to all other connected clients
        const post = {
          type: "status",
          from: userId,
          fromName: msg.fromName,
          mediaUrl: msg.mediaUrl,
          mediaType: msg.mediaType,
          caption: msg.caption,
          id: msg.id,
          timestamp: Date.now(),
        };
        clients.forEach((client) => {
          if (client.userId !== userId && client.ws.readyState === WebSocket.OPEN) {
            client.ws.send(JSON.stringify(post));
          }
        });
        return;
      }
    });

    ws.on("close", () => {
      if (userId) {
        clients.delete(userId);
        logger.info({ userId }, "Client disconnected");
      }
    });

    ws.on("error", (err) => {
      logger.error({ err, userId }, "WebSocket error");
    });
  });

  logger.info("WebSocket server ready at /api/ws");
}
