/**
 * The network side of the "openai-compat" provider: which endpoints may be
 * called, the one request that carries HUNCH_SYNTH_API_KEY, and doctor's lines
 * about it. It stands alone so that tooling/build-plugin.mjs can leave it out of
 * the plugin, which makes no such request.
 */
import { isIP } from "node:net";

// con_2ce3f2a547's boundary is "never silently bill." A denylist cannot enforce
// that boundary: new OpenAI-compatible paid providers appear continually, and a
// fully-qualified trailing DNS dot can even evade a naive exact-host comparison.
// Fail closed instead. Loopback, private/link-local IPs, and conventional LAN DNS
// names work without ceremony; every public remote requires the deliberate,
// named HUNCH_SYNTH_ALLOW_METERED=1 opt-in. Publicly hosted self-managed servers
// use that same flag because billing cannot be inferred reliably from a hostname.
function normalizedHostname(url: URL): string {
  return url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

/** Parse the exact base-URL shape this provider can safely compose with
 * `/chat/completions`. Credentials belong in HUNCH_SYNTH_API_KEY; query strings
 * and fragments are rejected because appending a path to either is ambiguous. */
function parseOpenAICompatBaseUrl(baseUrl: string): URL | null {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname || url.username || url.password || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

function isPrivateIpv4(hostname: string): boolean {
  const [a = -1, b = -1] = hostname.split(".").map(Number);
  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127) // shared space, including common tailnets
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168);
}

function isPrivateIpv6(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "::" || host === "::1") return true;
  if (host.startsWith("::ffff:")) {
    const mapped = host.slice("::ffff:".length);
    return isIP(mapped) === 4 && isPrivateIpv4(mapped);
  }
  const first = host.split(":", 1)[0] ?? "";
  return first.startsWith("fc")
    || first.startsWith("fd")
    || /^fe[89ab]/.test(first);
}

function isLocalOrPrivateHost(hostname: string): boolean {
  if (isIP(hostname) === 4) return isPrivateIpv4(hostname);
  if (isIP(hostname) === 6) return isPrivateIpv6(hostname);
  if (hostname === "localhost" || !hostname.includes(".")) return true;
  return [".localhost", ".local", ".lan", ".internal", ".home.arpa"].some((suffix) => hostname.endsWith(suffix));
}

function requiresMeteredOptIn(url: URL): boolean {
  return !isLocalOrPrivateHost(normalizedHostname(url));
}

/** True only when the user explicitly opted in to public (possibly metered) hosts. */
export function meteredHostsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.HUNCH_SYNTH_ALLOW_METERED === "1";
}

/** Whether this base URL is usable, and local or deliberately opted in to. */
export function endpointAllowed(baseUrl: string | undefined): boolean {
  const endpoint = baseUrl ? parseOpenAICompatBaseUrl(baseUrl) : null;
  return !!endpoint && (meteredHostsAllowed() || !requiresMeteredOptIn(endpoint));
}

/** Why no endpoint can be used in this build, or null where one can. */
export const endpointLeftOut: string | null = null;

export interface EndpointRequest {
  baseUrl: string;
  model: string;
  json: boolean;
  timeoutMs: number;
  maxTokens: number;
}

/** Send one prompt to the endpoint and return the text of its answer. */
export async function askEndpoint(prompt: string, { baseUrl, model, json: wantsJson, timeoutMs, maxTokens }: EndpointRequest): Promise<string> {
  const endpoint = parseOpenAICompatBaseUrl(baseUrl);
  if (!endpoint) {
    throw new Error("openai-compat: HUNCH_SYNTH_BASE_URL must be an http(s) base URL without credentials, a query, or a fragment");
  }
  if (requiresMeteredOptIn(endpoint) && !meteredHostsAllowed()) {
    throw new Error(
      `openai-compat: refusing to call public remote ${normalizedHostname(endpoint)} — it may be metered, and con_2ce3f2a547 blocks silent pay-per-token billing. Set HUNCH_SYNTH_ALLOW_METERED=1 if this is deliberate.`,
    );
  }
  endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, "")}/chat/completions`;
  const apiKey = process.env.HUNCH_SYNTH_API_KEY;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        ...(wantsJson ? { response_format: { type: "json_object" } } : {}),
        stream: false,
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`openai-compat: ${endpoint.origin}${endpoint.pathname} returned HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content) {
      throw new Error("openai-compat: endpoint returned no message content");
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

/** Doctor's line about the endpoint in use. It says whether a key is set, never the key. */
export function endpointStatusLine(env: NodeJS.ProcessEnv): string {
  const base = env.HUNCH_SYNTH_BASE_URL || "(unset)";
  const model = env.HUNCH_SYNTH_MODEL || "(unset)";
  const keyNote = env.HUNCH_SYNTH_API_KEY ? " (HUNCH_SYNTH_API_KEY set)" : " (no API key)";
  return `            ↳ LLM synthesis via local/self-hosted endpoint ${base} (model: ${model})${keyNote}`;
}

/** Best-effort: does the configured openai-compat endpoint look like Ollama with
 *  an UNSET num_ctx? Returns
 *  a warning string when the model does not pin num_ctx, or null when the
 *  endpoint is unreachable, does not look like Ollama's /api/show response shape,
 *  or already has num_ctx set. Diagnostics only: it never throws and never blocks.
 *  Deliberately does NOT try to
 *  report the model's effective context length: modern Ollama defaults may come
 *  from server configuration or VRAM tiers, and model_info keys are not a stable
 *  parse target. We therefore report only the observed fact — whether num_ctx is
 *  pinned in the model — without guessing an effective token count. */
export async function probeOllamaNumCtx(baseUrl: string, model: string): Promise<string | null> {
  try {
    const root = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
    const res = await fetch(`${root}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: model }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { parameters?: unknown };
    if (typeof json.parameters !== "string") return null;
    if (/^num_ctx\s+\d+/m.test(json.parameters)) return null;
    return "⚠ This Ollama model does not pin num_ctx; its effective context depends on server/VRAM defaults. For stable large-diff synthesis, see https://www.hunchmemory.com/cookbook and pin num_ctx via a custom Modelfile.";
  } catch {
    return null;
  }
}
