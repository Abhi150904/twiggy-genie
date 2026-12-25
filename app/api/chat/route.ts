import { createMCPClient } from "@ai-sdk/mcp";
import { openai } from "@ai-sdk/openai";
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage } from "ai";
import { AppError } from "@/lib/errors";
import { approvedConfirmation, guardPlaceOrder, instructionsFor } from "@/lib/genie";
import { authed, requestToken } from "@/lib/http";

export const maxDuration = 120;

export const POST = authed(async (user, req) => {
  if (!process.env.OPENAI_API_KEY) throw new AppError("no_model", "Genie needs OPENAI_API_KEY to be set", 503);
  const body = (await req.json()) as { messages?: UIMessage[] };
  const messages = Array.isArray(body.messages) ? body.messages.filter((m) => m?.role === "user" || m?.role === "assistant").slice(-30) : [];
  if (!messages.length || messages.some((m) => !Array.isArray(m.parts)) || JSON.stringify(messages.at(-1)).length > 4000) {
    throw new AppError("bad_request", "Send at least one message, each under 4,000 characters");
  }

  // Genie is an ordinary MCP client: same endpoint, same token, same guardrails as any other assistant.
  const mcp = await createMCPClient({
    transport: { type: "http", url: new URL("/mcp", req.url).href, headers: { Authorization: `Bearer ${await requestToken(req)}` } },
  });
  const close = () => mcp.close();
  try {
    const result = streamText({
      model: openai(process.env.GENIE_MODEL ?? "gpt-6-luna"),
      providerOptions: { openai: { store: false } }, // the browser sends the history; keep no copy at OpenAI
      instructions: await instructionsFor(user),
      messages: await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true }),
      tools: guardPlaceOrder(await mcp.tools(), approvedConfirmation(messages)),
      stopWhen: isStepCount(12),
      abortSignal: req.signal,
      timeout: { stepMs: 30_000 }, // a stalled call must not hang the chat; firstChunkMs does not fire with this provider
      onEnd: close,
      onError: close,
      onAbort: close,
    });
    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        messageMetadata: ({ part }) => (part.type === "finish" ? { usage: part.totalUsage } : undefined),
        onError: (e) => {
          console.error(e);
          return "Genie could not reach its language model. Please try again.";
        },
      }).pipeThrough(new TransformStream({
        // A timeout arrives as a silent abort; tell the user instead.
        transform: (chunk, out) => out.enqueue(chunk.type === "abort" ? { type: "error", errorText: "Genie took too long. Please send that again." } : chunk),
      })),
    });
  } catch (e) {
    await close();
    throw e;
  }
});
