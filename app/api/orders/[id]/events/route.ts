import { setTimeout as sleep } from "node:timers/promises";
import { ReadableStream as NodeStream } from "node:stream/web";
import { getOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const maxDuration = 300;

/** Server-sent events: one message per status change, until the order is finished. EventSource reconnects if cut off. */
export const GET = authed<{ params: Promise<{ id: string }> }>(async (user, req, { params }) => {
  const { id } = await params;
  let order = await getOrder(user, id); // fails with 404 before the stream opens
  async function* events() {
    let last = "";
    while (!req.signal.aborted) {
      if (order.status !== last) yield new TextEncoder().encode(`data: ${JSON.stringify(order)}\n\n`);
      last = order.status;
      if (last === "DELIVERED" || last === "CANCELLED") return;
      await sleep(2000);
      order = await getOrder(user, id);
    }
  }
  return new Response(NodeStream.from(events()) as unknown as ReadableStream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" },
  });
});
