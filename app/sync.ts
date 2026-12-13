"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
// A change made here is sent at once, by the setter; a value that comes from the other device is only shown, never
// sent back (sending it back from a later render could undo a newer change, e.g. while a slider is being dragged).
export function useShared<T>(sync: Sync, key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const latest = useRef(initial); // the newest value, also between renders (several changes in one frame)
  const { values, setters, send } = sync;
  values.current.set(key, value);
  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    setters.current.set(key, (next) => {
      if (JSON.stringify(next) === JSON.stringify(latest.current)) return; // already the same
      latest.current = next as T;
      setValue(next as T);
    });
  }, [key, setters]);

  const set = useCallback((next: T | ((was: T) => T)) => {
    const v = typeof next === "function" ? (next as (was: T) => T)(latest.current) : next;
    if (JSON.stringify(v) === JSON.stringify(latest.current)) return;
    latest.current = v;
    setValue(v);
    sendRef.current("set", { key, value: v });
  }, [key]);

  return [value, set] as const;
}
