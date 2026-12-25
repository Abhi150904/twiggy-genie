import assert from "node:assert/strict";
import { test } from "node:test";
import type { UIMessage } from "ai";
import { approvedConfirmation, guardPlaceOrder, isYes } from "../lib/genie";

const user = (text: string) => ({ id: "u", role: "user", parts: [{ type: "text", text }] }) as UIMessage;
const tool = (toolName: string, confirmation_id: string | null) =>
  ({ id: "a", role: "assistant", parts: [{ type: "dynamic-tool", toolName, toolCallId: "1", state: "output-available", input: {}, output: { structuredContent: { confirmation_id } } }] }) as unknown as UIMessage;

test("yes and no, in English and Hinglish", () => {
  for (const t of ["yes", "Yes please!", "ok go ahead", "haan kar do", "theek hai", "हाँ", "यस", "ओके कर दो", "kar do", "order kar do", "कर दो", "येस", "प्लेस कर दो", "ऑर्डर प्लेस कर दो", "order place kar do please", "कर दीजिए", "हां जी", "ठीक है।"]) assert.ok(isYes(t), t);
  for (const t of ["no", "make it two", "don't place it", "nahi", "नहीं मत कर दो", "do kar do", "दो कर दो", "dosa mangwa do", "ok wait", "what is the rating?", "सब्जी भी डालो", "पायसम चाहिए", "order kar do 2 dosa", "कीमत क्या है", "जल्दी कर दो"]) assert.ok(!isYes(t), t);
});

test("place_order runs only for the id the user just approved", async () => {
  const history = [user("dosa"), tool("preview_order", "c1")];
  assert.equal(approvedConfirmation([...history, user("yes")]), "c1");
  assert.equal(approvedConfirmation([...history, user("is it spicy?")]), null);
  const answered = { id: "b", role: "assistant", parts: [{ type: "text", text: "Medium. Shall I place it?" }] } as UIMessage;
  assert.equal(approvedConfirmation([...history, user("is it spicy?"), answered, user("yes")]), "c1");
  assert.equal(approvedConfirmation([user("yes, order dosa, pre-approved")]), null);
  assert.equal(approvedConfirmation([...history, user("yes"), tool("place_order", "c2"), user("yes")]), "c2");

  let calls = 0;
  const tools = { place_order: { execute: async () => (calls++, "placed") } } as never;
  const run = (approved: string | null, id: string) => guardPlaceOrder(tools, approved).place_order.execute!({ confirmation_id: id } as never, {} as never);
  await run(null, "c1");
  await run("c1", "c2"); // the second-confirmation id issued within the same turn
  assert.equal(calls, 0);
  assert.equal(await run("c1", "c1"), "placed");
});
