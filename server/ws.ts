import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { getUserByToken } from './security.ts';

const userSockets = new Map<string, Set<WebSocket>>();

export function initWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const aliveSockets = new WeakSet<WebSocket>();

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (!aliveSockets.has(client)) {
        client.terminate();
        continue;
      }
      aliveSockets.delete(client);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token = url.searchParams.get('token') || '';
    const user = getUserByToken(token);

    if (!user || Boolean(user.suspended)) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    aliveSockets.add(ws);
    ws.on('pong', () => {
      aliveSockets.add(ws);
    });

    const userId = String(user.id);
    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId)!.add(ws);

    ws.send(
      JSON.stringify({
        event: 'ws:connected',
        payload: { userId, username: String(user.username) },
      })
    );

    ws.on('close', () => {
      const set = userSockets.get(userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(userId);
        }
      }
    });
  });
}

export function pushRealtimeEvent(
  userId: string,
  event: string,
  payload: unknown
): void {
  const set = userSockets.get(userId);
  if (!set) return;
  const serialized = JSON.stringify({ event, payload });
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}
