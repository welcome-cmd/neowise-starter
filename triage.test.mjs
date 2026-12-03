import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "./server.mjs";

const manualReview = { status: "manual_review", topic: null, draft: null };

let server;
let base;

before(async () => {
  server = createApp();
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server?.listening) return;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function post(body, { raw = false } = {}) {
  const reply = await fetch(`${base}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  });
  return { status: reply.status, body: await reply.json() };
}

test("rejects empty, missing, non-string, and broken JSON", async () => {
  assert.deepEqual(await post({ text: "" }), {
    status: 400,
    body: { status: "invalid_input" },
  });
  assert.deepEqual(await post({ text: "   " }), {
    status: 400,
    body: { status: "invalid_input" },
  });
  assert.deepEqual(await post({}), {
    status: 400,
    body: { status: "invalid_input" },
  });
  assert.deepEqual(await post({ text: 12 }), {
    status: 400,
    body: { status: "invalid_input" },
  });
  assert.deepEqual(await post("{", { raw: true }), {
    status: 400,
    body: { status: "invalid_input" },
  });
});

test("returns a topic and a non-empty draft for a normal request", async () => {
  const result = await post({ text: "Где доставка моего заказа?" });
  assert.equal(result.status, 200);
  assert.equal(result.body.status, "ready");
  assert.equal(result.body.topic, "delivery");
  assert.equal(typeof result.body.draft, "string");
  assert.ok(result.body.draft.trim());
});

test("timeout and bad model replies become manual review", async () => {
  const started = Date.now();
  assert.deepEqual(await post({ text: "заказ [timeout]" }), {
    status: 200,
    body: manualReview,
  });
  assert.ok(Date.now() - started < 1000, "model wait must stop at 300 ms");

  for (const text of [
    "заказ [error]",
    "заказ [bad-json]",
    "заказ [bad-topic]",
    "заказ [empty-draft]",
  ]) {
    assert.deepEqual(await post({ text }), { status: 200, body: manualReview });
  }
});
