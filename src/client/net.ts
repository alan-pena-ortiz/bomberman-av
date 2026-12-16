import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

export class Net {
  private ws: WebSocket | null = null;
  onMsg: (m: ServerMsg) => void = () => {};
  onClose: () => void = () => {};

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Espera a que el servidor de verdad conteste (en el plan gratis de Render se duerme y tarda ~1 min en despertar). */
  async wake(maxMs = 120000): Promise<void> {
    const until = Date.now() + maxMs;
    for (;;) {
      try {
        const r = await fetch('/healthz?t=' + Date.now(), { cache: 'no-store' });
        if (r.ok && r.headers.get('x-cnb') === '1') return;
      } catch {
        // sin red o despertando: se reintenta
      }
      if (Date.now() > until) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  async connect(): Promise<void> {
    if (this.open) return;
    await this.wake();
    return this.open ? undefined : this.socket();
  }

  private socket(): Promise<void> {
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
