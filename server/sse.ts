import type { Response as ExpressResponse } from "express";

export type SseSendFn = (eventName: string, payload: unknown) => void;

const SSE_BASE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

/**
 * Creates a Web API Response streaming Server-Sent Events (for Vercel Functions).
 */
export function createSseResponse(
  handler: (sendEvent: SseSendFn) => Promise<void>,
  extraHeaders: Record<string, string> = {},
  onCleanup?: () => void
): Response {
  const encoder = new TextEncoder();
  let closed = false;
  let cleanedUp = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const runCleanupOnce = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    try {
      onCleanup?.();
    } catch {
      // ignore cleanup errors
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
          runCleanupOnce();
        }
      };

      safeEnqueue(": connected\n\n");

      heartbeat = setInterval(() => {
        safeEnqueue(": keepalive\n\n");
      }, 4000);

      const sendEvent: SseSendFn = (eventName, payload) => {
        safeEnqueue(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      const closeStream = () => {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream may already be closed if client disconnected
          }
        }
        runCleanupOnce();
      };

      void handler(sendEvent)
        .catch((err) => {
          console.error("Unhandled SSE handler error:", err);
          sendEvent("error", {
            error:
              err instanceof Error
                ? err.message
                : "Terjadi kesalahan internal pada server.",
          });
        })
        .finally(closeStream);
    },
    cancel() {
      closed = true;
      runCleanupOnce();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...SSE_BASE_HEADERS,
      ...extraHeaders,
    },
  });
}

/**
 * Starts an SSE stream on an Express response (for local/self-hosted server).
 */
export function startExpressSseStream(res: ExpressResponse) {
  res.status(200);
  for (const [key, value] of Object.entries(SSE_BASE_HEADERS)) {
    res.setHeader(key, value);
  }
  res.flushHeaders();
  res.write(": connected\n\n");

  let closed = false;
  const heartbeat = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(": keepalive\n\n");
    }
  }, 4000);

  res.on("close", () => {
    closed = true;
    clearInterval(heartbeat);
  });

  return {
    sendEvent(eventName: string, payload: unknown) {
      if (!closed && !res.writableEnded) {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    },
    end() {
      closed = true;
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    },
  };
}
