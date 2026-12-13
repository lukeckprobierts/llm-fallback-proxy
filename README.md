# llm-fallback-proxy

Zero-dependency LLM failover proxy for Cloudflare Workers, Node 20+, Bun, and Deno.

Automatically catches provider capacity errors (**Anthropic `529 overloaded_error`**, **OpenAI `429 RateLimitError`**, **OpenRouter `429`/`502`**, **Groq `413 Request Entity Too Large`**, **DeepSeek `"The server is busy"` / `503`**, and **Gemini `429 RESOURCE_EXHAUSTED`**) plus upstream timeouts, and fails over cleanly to **1,500 tok/s** OpenAI-compatible inference ([Hemmingway Cloud](https://cloud.hemmingway.io/))—translating Anthropic `/v1/messages` payloads (`system`, `tools[].input_schema`) on the fly.

## Quickstart

```bash
export HEMMINGWAY_API_KEY="hwc_live_..."
npx wrangler secret put HEMMINGWAY_API_KEY
npx wrangler deploy
```

Get a free `$0.10` test key (no card required) at [`https://cloud.hemmingway.io/platform/#keys`](https://cloud.hemmingway.io/platform/#keys).

## Supported Error Triggers (`FALLBACK_STATUSES`)

| Status / Error | Common Provider Cause | Automatic Action |
| :--- | :--- | :--- |
| `529` | Anthropic `overloaded_error` | Failover + convert `system` & `input_schema` |
| `429` | OpenAI / Gemini / Anthropic / OpenRouter TPM & RPM caps | Instant retry against `qwen4-35b` (`1,500 tok/s`) |
| `413` | Groq payload / TPM limit exceeded | Route to `1M`-context (`1,048,576`) `qwen4-35b` |
| `502` / `503` / `504` / Timeout | DeepSeek busy / upstream gateway stall | Failover after `TIMEOUT_MS` (default `15000ms`) |

## Related Tools & Error Playbooks

- [LLM API Error Codes & Fallback Directory](https://cloud.hemmingway.io/errors/)
- [Interactive API Error Fallback Code Generator](https://cloud.hemmingway.io/tools/api-error-fallback-generator/)
- [Anthropic Claude to OpenAI Payload Migrator](https://cloud.hemmingway.io/tools/anthropic-to-openai-migrator/)
- [Claude vs Qwen4 35B Cost & Speed Calculator](https://cloud.hemmingway.io/tools/claude-vs-qwen-cost-calculator/)

## Tests

```bash
npm test
```

MIT License

## 2026 Benchmarks & Architecture Guides
- [Groq vs Together vs Fireworks vs DeepInfra vs Hemmingway Cloud (2026 Matrix)](https://cloud.hemmingway.io/compare/groq-vs-together-vs-fireworks-vs-deepinfra/)
- [Claude Code Alternatives (OpenCode / Cline / LiteLLM at 1,500 tok/s)](https://cloud.hemmingway.io/compare/claude-code-alternative/)
- [vLLM vs SGLang vs Managed FP8 (`$0.06/1M` Auto Prefix Cache)](https://cloud.hemmingway.io/blog/vllm-vs-sglang/)
