"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

// From the ID412 workshop template (hooks/shared/useSocket.ts). One change: room null = stay offline (the
// laptop-alone page does not need the relay).

type Message = { type: string; data?: unknown };
type Handler = (type: string, data: unknown) => void;

// The relay normally listens on port 4000. If another program already uses 4000,
// socket-server.mjs moves up to 4001, 4002 or 4003: so ask each one "are you the relay?".
const PORTS = [4000, 4001, 4002, 4003];
const RETRY = 2000; // ms between two searches while no relay answers

async function findRelay() {
  if (process.env.NEXT_PUBLIC_SOCKET_URL) return process.env.NEXT_PUBLIC_SOCKET_URL;
  const host = `${window.location.protocol}//${window.location.hostname}`;
  for (const port of PORTS) {
    try {
      const response = await fetch(`${host}:${port}/`, { signal: AbortSignal.timeout(1500) });
      if ((await response.text()).startsWith("socket relay ok")) return `${host}:${port}`;
    } catch {
      // nothing of ours on this port: try the next one
    }
  }
  return null;
}

// What to tell the person in front of the page when no relay answers.
function notFoundMessage() {
  const { protocol, hostname } = window.location;
  if (protocol === "https:") {
    return `중계 서버를 찾을 수 없어요. 이 기기에서 https://${hostname}:4000 을 한 번 열고 경고를 넘어가 주세요 (pnpm dev:mobile 실행 중인가요?)`;
  }
  return "중계 서버를 찾을 수 없어요 (pnpm dev 또는 pnpm dev:mobile 실행 중인가요?)";
}

/**
 * Joins `room` on the relay (socket-server.mjs); `null` = do not connect.
 * `send(type, data)` forwards a message to every other device in the same room.
 * `onMessage(type, data)` is called for every message another device sent.
 * `onConnect()` is called each time the relay is (re)joined.
 */
export function useSocket(room: string | null, onMessage?: Handler, onConnect?: () => void) {
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("연결 중…");
  const socketRef = useRef<Socket | null>(null);
  const handlerRef = useRef<Handler | undefined>(onMessage), connectRef = useRef(onConnect);

  useEffect(() => {
    handlerRef.current = onMessage;
    connectRef.current = onConnect;
  }, [onMessage, onConnect]);

  useEffect(() => {
    if (!room) return;
    let socket: Socket | null = null;
    let timer = 0;
    let cancelled = false; // set by the cleanup, in case it runs before the relay is found

    async function connect() {
      const url = await findRelay();
      if (cancelled) return;
      if (!url) {
        // No relay yet: say why, and look again in a moment (it may be starting).
        setStatus(notFoundMessage());
        timer = window.setTimeout(connect, RETRY);
        return;
      }

      socket = io(url);
      socketRef.current = socket;

      socket.on("connect", () => {
        socket!.emit("join", room);
        setConnected(true);
        setStatus(`연결됨 · ${url.replace(/^https?:\/\//, "")}`);
        connectRef.current?.();
      });
      socket.on("disconnect", () => {
        setConnected(false);
        setStatus("중계 서버 연결이 끊겼어요. 다시 연결하는 중…");
      });
      socket.on("connect_error", (error) => {
        setConnected(false);
        setStatus(`${url} 에 연결할 수 없어요 — ${error.message}`);
      });
      socket.on("message", (message: Message) => {
        handlerRef.current?.(message.type, message.data);
      });
    }
    connect();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      socket?.disconnect();
      socketRef.current = null;
    };
  }, [room]);

  const send = useCallback((type: string, data?: unknown) => {
    socketRef.current?.emit("message", { type, data });
  }, []);

  return { send, connected, status };
}
