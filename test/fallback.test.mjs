import { test } from "node:test";
import assert from "node:assert/strict";
import { anthropicBodyToOpenAI, handleFallbackRequest } from "../src/worker.mjs";

test("passes through healthy 200 primary responses untouched", async () => {
  const req = new Request("https://proxy.local/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer primary" },
    body: JSON.stringify({ model: "gpt-4o", messages: [{ role: "user", content: "hi" }] }),
  });
  const res = await handleFallbackRequest(req, {}, async (url) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Fallback-Used"), "false");
});

test("fails over on Anthropic 529 overloaded_error and converts input_schema -> OpenAI tools[]", async () => {
  const calls = [];
  const req = new Request("https://proxy.local/v1/messages", {
    method: "POST",
    headers: { "x-api-key": "sk-ant-test", "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      system: "Be concise.",
      tools: [{ name: "ping", description: "Ping host", input_schema: { type: "object", properties: { host: { type: "string" } } } }],
      messages: [{ role: "user", content: "Ping cloud" }],
    }),
  });
  const env = {
    PRIMARY_URL: "https://api.anthropic.com/v1/messages",
    FALLBACK_URL: "https://cloud.hemmingway.io/v1/chat/completions",
    HEMMINGWAY_API_KEY: "hwc_live_demo",
  };
  const res = await handleFallbackRequest(req, env, async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (calls.length === 1) return new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error" } }), { status: 529 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "pong" } }] }), { status: 200 });
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "https://cloud.hemmingway.io/v1/chat/completions");
  assert.equal(calls[1].body.model, "qwen4-35b");
  assert.equal(calls[1].body.messages[0].role, "system");
  assert.equal(calls[1].body.tools[0].function.parameters.properties.host.type, "string");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Fallback-Used"), "true");
});

test("fails over on network timeout / thrown fetch error", async () => {
  const req = new Request("https://proxy.local/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: "hi" }] }),
  });
  const env = { HEMMINGWAY_API_KEY: "hwc_live_demo" };
  let n = 0;
  const res = await handleFallbackRequest(req, env, async () => {
    n++;
    if (n === 1) throw new Error("ETIMEDOUT");
    return new Response(JSON.stringify({ id: "fb" }), { status: 200 });
  });
  assert.equal(n, 2);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Fallback-Used"), "true");
});

test("anthropicBodyToOpenAI converts array system blocks", () => {
  const converted = anthropicBodyToOpenAI({
    system: [{ type: "text", text: "Sys line" }],
    messages: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
  });
  assert.deepEqual(converted.messages, [
    { role: "system", content: "Sys line" },
    { role: "user", content: "Hi" },
  ]);
});
