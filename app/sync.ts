"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSocket } from "./useSocket";

// The exhibition runs on two devices:
//   /screen — the big screen: the map only
//   /ipad   — the iPad on the podium: the panels and the camera (hand tracking)
// They share their settings through the relay (socket-server.mjs, room "myeongdang"):
//   useShared(sync, key, initial) works like useState, and every change is sent to the other device.
//   A device that joins says "hello"; the device already there answers with all its settings, so a reloaded
//   iPad or screen picks up where the exhibition was.
// Hand gestures that are not settings (turning, zooming, the cursor, picking) are sent as events: sync.on(type, fn).
// "/" is the laptop alone: role "solo", no relay.

export type Role = "solo" | "screen" | "ipad";
const ROOM = "myeongdang";

export function useSync(role: Role) {
  const values = useRef(new Map<string, unknown>()); // every shared setting's current value, for "hello" answers
  const setters = useRef(new Map<string, (value: unknown) => void>());
  const events = useRef(new Map<string, (data: unknown) => void>());
  const sendRef = useRef<(type: string, data?: unknown) => void>(() => {});
  const socket = useSocket(
    role === "solo" ? null : ROOM,
    (type, data) => {
      if (type === "set") {
        const { key, value } = data as { key: string; value: unknown };
        setters.current.get(key)?.(value);
      } else if (type === "settings") {
        for (const [key, value] of Object.entries(data as Record<string, unknown>)) setters.current.get(key)?.(value);
      } else if (type === "hello") {
        sendRef.current("settings", Object.fromEntries(values.current));
      } else {
        events.current.get(type)?.(data);
      }
    },
    () => sendRef.current("hello"),
  );
  sendRef.current = socket.send;
  return useMemo(() => ({
    role,
    send: socket.send,
    on: (type: string, fn: (data: unknown) => void) => { events.current.set(type, fn); },
    connected: socket.connected,
    status: socket.status,
    values,
    setters,
  }), [role, socket.send, socket.connected, socket.status]);
}

export type Sync = ReturnType<typeof useSync>;

// Like useState, shared with the other device. Values must survive JSON (no Sets, Maps or typed arrays).
export function useShared<T>(sync: Sync, key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const fromOther = useRef<string | null>(null); // the value that just came from the other device: do not send it back
  const first = useRef(true);
  const { values, setters, send } = sync;
  values.current.set(key, value);

  useEffect(() => {
    setters.current.set(key, (next) => {
      const json = JSON.stringify(next);
      if (json === JSON.stringify(values.current.get(key))) return; // already the same
      fromOther.current = json;
      setValue(next as T);
    });
  }, [key, setters, values]);

  useEffect(() => {
    if (first.current) { first.current = false; return; } // the starting value is not news
    if (JSON.stringify(value) === fromOther.current) { fromOther.current = null; return; }
    send("set", { key, value });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  return [value, setValue] as const;
}
