'use client';

import { io, type Socket } from 'socket.io-client';

let socket: Socket | undefined;

export function getSocket() {
  if (!socket) {
    socket = io({ autoConnect: false, reconnection: true, reconnectionAttempts: 8, timeout: 7000 });
  }
  return socket;
}
