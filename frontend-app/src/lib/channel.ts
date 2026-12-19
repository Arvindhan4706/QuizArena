import { useCallback, useEffect, useRef, useState } from "react";
import type { ModeId, Phase, PublicGameState } from "./types";
import { uid } from "./meta";

export const CHANNEL_NAME = "andzee-live-v1";

export type ClientMsg =
  | { kind: "probe"; pin: string; reqId: string }
  | { kind: "discover"; reqId: string }
  | { kind: "join"; pin: string; reqId: string; name: string; avatar: string }
  | { kind: "answer"; pin: string; playerId: string; qIndex: number; choice: number }
  | { kind: "fifty"; pin: string; playerId: string }
  | { kind: "boost"; pin: string; playerId: string }
  | { kind: "clue"; pin: string; playerId: string }
  | { kind: "leave"; pin: string; playerId: string }
  | { kind: "sync"; pin: string };

export interface RoomInfo {
  pin: string;
  title: string;
  mode: ModeId;
  phase: Phase;
  players: number;
  locked: boolean;
}

export type HostMsg =
  | ({ kind: "probe-ack"; reqId: string } & RoomInfo)
  | ({ kind: "room"; reqId: string } & RoomInfo)
  | { kind: "join-ack"; pin: string; reqId: string; ok: boolean; playerId?: string; error?: string }
  | { kind: "state"; pin: string; state: PublicGameState }
  | { kind: "closed"; pin: string };

export function openChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(CHANNEL_NAME);
  } catch {
    return null;
  }
}

function request<T>(msg: ClientMsg, match: (m: HostMsg) => T | undefined, timeout = 900): Promise<T | null> {
  return new Promise((resolve) => {
    const ch = openChannel();
    if (!ch) return resolve(null);
    const done = (v: T | null) => {
      clearTimeout(t);
      ch.close();
      resolve(v);
    };
    const t = window.setTimeout(() => done(null), timeout);
    ch.onmessage = (e) => {
      const r = match(e.data as HostMsg);
      if (r !== undefined) done(r);
    };
    ch.postMessage(msg);
  });
}

export function probeRoom(pin: string): Promise<RoomInfo | null> {
  const reqId = uid();
  return request({ kind: "probe", pin, reqId }, (m) => (m.kind === "probe-ack" && m.reqId === reqId ? m : undefined));
}

export function joinRoom(pin: string, name: string, avatar: string) {
  const reqId = uid();
  return request<{ ok: boolean; playerId?: string; error?: string }>(
    { kind: "join", pin, reqId, name, avatar },
    (m) => (m.kind === "join-ack" && m.reqId === reqId ? m : undefined),
    1500
  );
}

export function discoverRooms(timeout = 600): Promise<RoomInfo[]> {
  return new Promise((resolve) => {
    const ch = openChannel();
    if (!ch) return resolve([]);
    const reqId = uid();
    const rooms: RoomInfo[] = [];
    ch.onmessage = (e) => {
      const m = e.data as HostMsg;
      if (m.kind === "room" && m.reqId === reqId && !rooms.some((r) => r.pin === m.pin)) {
        rooms.push({ pin: m.pin, title: m.title, mode: m.mode, phase: m.phase, players: m.players, locked: m.locked });
      }
    };
    ch.postMessage({ kind: "discover", reqId } satisfies ClientMsg);
    setTimeout(() => {
      ch.close();
      resolve(rooms);
    }, timeout);
  });
}

/** Player-side subscription to a hosted room. */
export function useRemoteGame(pin: string | null) {
  const [state, setState] = useState<PublicGameState | null>(null);
  const [closed, setClosed] = useState(false);
  const chRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    if (!pin) return;
    setClosed(false);
    const ch = openChannel();
    if (!ch) return;
    chRef.current = ch;
    ch.onmessage = (e) => {
      const m = e.data as HostMsg;
      if (!("pin" in m) || m.pin !== pin) return;
      if (m.kind === "state") setState(m.state);
      if (m.kind === "closed") setClosed(true);
    };
    ch.postMessage({ kind: "sync", pin } satisfies ClientMsg);
    return () => {
      ch.close();
      chRef.current = null;
    };
  }, [pin]);

  const send = useCallback((msg: ClientMsg) => {
    chRef.current?.postMessage(msg);
  }, []);

  return { state, closed, send };
}
