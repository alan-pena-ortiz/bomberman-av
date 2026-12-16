import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

export class Net {
  private ws: WebSocket | null = null;
  onMsg: (m: ServerMsg) => void = () => {};
  onClose: () => void = () => {};

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(): Promise<void> {
    if (this.open) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('timeout'));
      }, 60000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('No se pudo conectar'));
      };
      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.onClose();
        }
      };
      ws.onmessage = (ev) => {
        try {
          this.onMsg(JSON.parse(ev.data));
        } catch (err) {
          console.error(err);
        }
      };
    });
  }

  send(m: ClientMsg): void {
    if (this.open) this.ws!.send(JSON.stringify(m));
  }

  close(): void {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
