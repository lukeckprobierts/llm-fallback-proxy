// Zero-dependency LLM failover proxy (Cloudflare Workers / Node 20+ / Bun / Deno).
const DEFAULT_STATUSES = new Set([413, 429, 502, 503, 504, 529]);

export function anthropicBodyToOpenAI(src, fallbackModel = "qwen4-35b") {
  const messages = [];
  if (typeof src.system === "string" && src.system) {
    messages.push({ role: "system", content: src.system });
  } else if (Array.isArray(src.system)) {
    const txt = src.system.map((b) => (b && b.text) || "").filter(Boolean).join("\n\n");
    if (txt) messages.push({ role: "system", content: txt });
  }
  for (const m of src.messages || []) {
    if (!m || !m.role) continue;
    if (typeof m.content === "string") {
      messages.push({ role: m.role, content: m.content });
    } else if (Array.isArray(m.content)) {
      const txt = m.content.filter((b) => b && b.type === "text" && b.text).map((b) => b.text).join("\n\n");
      if (txt) messages.push({ role: m.role, content: txt });
    }
  }
  const out = {
    model: fallbackModel,
    messages,
    stream: Boolean(src.stream),
  };
  if (typeof src.temperature === "number") out.temperature = src.temperature;
  if (typeof src.max_tokens === "number") out.max_tokens = Math.min(65536, Math.max(1, src.max_tokens));
  if (Array.isArray(src.tools) && src.tools.length) {
    out.tools = src.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description || "",
        parameters: t.input_schema || t.parameters || { type: "object", properties: {} },
      },
    }));
  }
  return out;
}

export async function handleFallbackRequest(req, env = {}, fetchFn = fetch) {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST JSON required" }), { status: 405 });
  }
  const primaryUrl = env.PRIMARY_URL || "https://api.openai.com/v1/chat/completions";
  const fallbackUrl = env.FALLBACK_URL || "https://cloud.hemmingway.io/v1/chat/completions";
  const fallbackModel = env.FALLBACK_MODEL || "qwen4-35b";
  const timeoutMs = Number(env.TIMEOUT_MS) > 0 ? Number(env.TIMEOUT_MS) : 15000;
  const retryCodes = env.FALLBACK_STATUSES
    ? new Set(String(env.FALLBACK_STATUSES).split(",").map((n) => Number(n.trim())).filter(Boolean))
    : DEFAULT_STATUSES;

  const rawBody = await req.text();
  const fwdHeaders = new Headers();
  fwdHeaders.set("Content-Type", "application/json");
  if (req.headers.get("authorization")) fwdHeaders.set("Authorization", req.headers.get("authorization"));
  if (req.headers.get("x-api-key")) fwdHeaders.set("x-api-key", req.headers.get("x-api-key"));
  if (req.headers.get("anthropic-version")) fwdHeaders.set("anthropic-version", req.headers.get("anthropic-version"));

  let primaryRes;
  let primaryFailed = false;
  try {
    primaryRes = await fetchFn(primaryUrl, {
      method: "POST",
      headers: fwdHeaders,
      body: rawBody,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!retryCodes.has(primaryRes.status)) {
      return new Response(primaryRes.body, {
        status: primaryRes.status,
        headers: { "Content-Type": primaryRes.headers.get("content-type") || "application/json", "X-Fallback-Used": "false" },
      });
    }
    primaryFailed = true;
  } catch {
    primaryFailed = true;
  }

  if (!primaryFailed) return primaryRes;

  let parsed = {};
  try { parsed = JSON.parse(rawBody); } catch {}
  const isAnthropic = primaryUrl.includes("anthropic.com") || Boolean(parsed.input_schema || req.headers.get("anthropic-version") || Array.isArray(parsed.tools) && parsed.tools.some((t) => t && t.input_schema));
  const fbPayload = isAnthropic
    ? anthropicBodyToOpenAI(parsed, fallbackModel)
    : { ...parsed, model: fallbackModel };

  const fbKey = env.FALLBACK_API_KEY || env.HEMMINGWAY_API_KEY || "";
  const fbRes = await fetchFn(fallbackUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${fbKey}`,
    },
    body: JSON.stringify(fbPayload),
  });
  return new Response(fbRes.body, {
    status: fbRes.status,
    headers: {
      "Content-Type": fbRes.headers.get("content-type") || "application/json",
      "X-Fallback-Used": "true",
      "X-Fallback-Model": fallbackModel,
    },
  });
}

export default {
  fetch(req, env) {
    return handleFallbackRequest(req, env);
  },
};
