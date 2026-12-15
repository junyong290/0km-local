import { tabId } from './api';
import type { Membership } from './types';
export interface EventFrame {
  type: string;
  roomId: string;
  roomVersion: number;
  payload: Record<string, unknown>;
}
// The browser and Spring endpoint negotiate STOMP 1.2 over native WebSocket.
export function roomSocket(
  m: Membership,
  onEvent: (event: EventFrame) => void,
  onState: (v: boolean) => void,
) {
  let ws: WebSocket | undefined,
    closed = false,
    connected = false,
    retry = 0,
    heartbeat = 0;
  const frame = (command: string, headers: Record<string, string>, body = '') =>
    command +
    '\n' +
    Object.entries(headers)
      .map(([k, v]) => k + ':' + v + '\n')
      .join('') +
    '\n' +
    body +
    '\0';
  function open() {
    if (closed) return;
    ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws',
      ['v12.stomp'],
    );
    let buffer = '';
    ws.onopen = () =>
      ws?.send(
        frame('CONNECT', {
          'accept-version': '1.2',
          'movement-format': 'rows-1',
          host: location.host,
          'heart-beat': '10000,0',
          tabId,
          controllerVersion: String(m.controllerVersion),
        }),
      );
    ws.onmessage = (e) => {
      if (closed) return;
      buffer += String(e.data);
      let end;
      while ((end = buffer.indexOf('\0')) !== -1) {
        const raw = buffer.slice(0, end).trimStart().replaceAll('\r\n', '\n');
        buffer = buffer.slice(end + 1);
        const idx = raw.indexOf('\n\n'),
          command = raw.split('\n')[0];
        if (command === 'CONNECTED') {
          connected = true;
          ws?.send(
            frame('SUBSCRIBE', {
              id: 'room-events',
              destination: '/user/queue/room-events',
              ack: 'auto',
            }),
          );
          onState(true);
          heartbeat = window.setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) ws.send('\n');
          }, 10000);
        }
        if (command === 'MESSAGE' && idx >= 0) {
          try {
            const evt = JSON.parse(raw.slice(idx + 2));
            if (evt.type === 'MOVEMENT_BATCH' && Array.isArray(evt.payload?.rows1)) {
              evt.payload.members = evt.payload.rows1.map(
                ([
                  userId,
                  membershipId,
                  position,
                  seq,
                  movementVersion,
                  seatVersion,
                  seatId,
                  yaw, run, jump,
                ]: unknown[]) => ({
                  userId,
                  membershipId,
                  position,
                  seq,
                  movementVersion,
                  seatVersion,
                  seatId,
                  yaw, run, jump,
                }),
              );
              delete evt.payload.rows1;
            }
            if ((!evt.roomId || evt.roomId === m.roomId) && (!evt.membershipId || evt.membershipId === m.id)) onEvent(evt);
          } catch {
            onState(false);
          }
        }
        if (command === 'ERROR') {
          ws?.close();
        }
      }
    };
    ws.onclose = () => {
      clearInterval(heartbeat);
      connected = false;
      if (!closed) onState(false);
      if (!closed) retry = window.setTimeout(open, 1800);
    };
    ws.onerror = () => ws?.close();
  }
  open();
  return {
    send(kind: 'move' | 'chat' | 'activity', data: object) {
      if (!connected || ws?.readyState !== WebSocket.OPEN) return false;
      const body = JSON.stringify({
        roomId: m.roomId,
        tabId,
        controllerVersion: m.controllerVersion,
        ...data,
      });
      ws.send(
        frame(
          'SEND',
          {
            destination: '/app/rooms/' + kind,
            'content-type': 'application/json',
            'content-length': String(new TextEncoder().encode(body).length),
          },
          body,
        ),
      );
      return true;
    },
    close() {
      closed = true;
      clearTimeout(retry);
      clearInterval(heartbeat);
      ws?.close();
    },
  };
}
