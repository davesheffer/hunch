// Lean tools/list (#368, dec_3ca27de266). The MCP SDK serializes every tool
// with bytes that tell the host nothing: a draft-07 `$schema` marker on each
// schema, `execution: {taskSupport: "forbidden"}` (the spec default when the
// field is absent), and zod's ±Number.MAX_SAFE_INTEGER bounds on every integer.
// A host that loads every schema pays for them each session. They are dropped
// at serialization only; the registered zod schemas still validate every call.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

type JsonObject = Record<string, unknown>;

const isObject = (v: unknown): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v);

// Keywords whose meaning differs between draft-07 and 2020-12 — the dialect MCP
// assumes when `$schema` is absent. A schema that uses any keeps its marker.
// A property merely NAMED like one also keeps it: conservative, never wrong.
const DIALECT_SENSITIVE = new Set(["definitions", "dependencies", "additionalItems", "$ref", "$id", "$recursiveRef"]);

function dialectNeutral(node: unknown): boolean {
  if (Array.isArray(node)) return node.every(dialectNeutral);
  if (!isObject(node)) return true;
  for (const [key, value] of Object.entries(node)) {
    if (DIALECT_SENSITIVE.has(key) || (key === "items" && Array.isArray(value))) return false;
    if (!dialectNeutral(value)) return false;
  }
  return true;
}

// Keywords whose value is data, not a subschema: copied as-is.
const VALUE_KEYWORDS = new Set(["default", "const", "enum", "examples"]);

/** A copy without zod's safe-integer bounds, which only restate what JSON numbers can hold. */
function withoutSafeIntegerBounds(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutSafeIntegerBounds);
  if (!isObject(node)) return node;
  const integer = node.type === "integer";
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(node)) {
    if (integer && ((key === "maximum" && value === Number.MAX_SAFE_INTEGER) || (key === "minimum" && value === Number.MIN_SAFE_INTEGER))) continue;
    out[key] = VALUE_KEYWORDS.has(key) ? value : withoutSafeIntegerBounds(value);
  }
  return out;
}

// Only these markers are safe to drop on a dialect-neutral schema; any other
// dialect (draft-04's boolean exclusiveMinimum, say) keeps its marker.
const DROPPABLE_MARKERS = new Set([
  "http://json-schema.org/draft-07/schema#",
  "https://json-schema.org/draft/2020-12/schema",
]);

function leanSchema(schema: JsonObject): JsonObject {
  const lean = withoutSafeIntegerBounds(schema) as JsonObject;
  if (DROPPABLE_MARKERS.has(schema.$schema as string) && dialectNeutral(schema)) delete lean.$schema;
  return lean;
}

const isDefaultExecution = (v: unknown): boolean =>
  isObject(v) && Object.entries(v).every(([key, value]) => key === "taskSupport" && (value === undefined || value === "forbidden"));

/** One tool definition as the host should see it. */
export function leanTool(tool: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(tool)) {
    if (key === "execution" && isDefaultExecution(value)) continue;
    out[key] = (key === "inputSchema" || key === "outputSchema") && isObject(value) ? leanSchema(value) : value;
  }
  return out;
}

// Limits an assistant learns from the refusal if it ever crosses one. The call still checks them.
const LIMITS = new Set(["additionalProperties", "pattern", "minLength", "maxLength", "maxItems", "exclusiveMinimum"]);

function withoutLimits(node: unknown, names = false): unknown {
  if (Array.isArray(node)) return node.map((n) => withoutLimits(n));
  if (!isObject(node)) return node;
  // Under `properties` a key is a parameter's name, never a keyword.
  return Object.fromEntries(Object.entries(node).filter(([key]) => names || !LIMITS.has(key))
    .map(([key, value]) => [key, !names && VALUE_KEYWORDS.has(key) ? value : withoutLimits(value, !names && key === "properties")]));
}

/** The tool as every session loads it: what it is for and what it takes. The title only repeats the name. */
export function briefTool(tool: JsonObject): JsonObject {
  const { outputSchema: _output, title: _title, ...out } = leanTool(tool);
  return { ...out, inputSchema: withoutLimits(out.inputSchema) };
}

const ARGUMENT_ERROR = /Input validation error: Invalid arguments for tool (\S+): ([\s\S]+)$/;

/** The SDK answers wrong arguments with zod's raw issue list. An agent reads that as a crash and
 *  retries the same call; one line naming the argument and what it must be gets it right next time. */
export function readableArgumentError(result: unknown): unknown {
  if (!isObject(result) || result.isError !== true || !Array.isArray(result.content)) return result;
  const first = result.content[0] as { text?: unknown } | undefined;
  const found = typeof first?.text === "string" ? ARGUMENT_ERROR.exec(first.text) : null;
  if (!found) return result;
  let issues: unknown;
  // One SDK version sends a sentence, another the raw issue list.
  try { issues = JSON.parse(found[2]!); } catch { issues = [{ message: found[2]!.replace(/^Invalid input: /, "") }]; }
  if (!Array.isArray(issues) || !issues.length) return result;
  const lines = issues.filter(isObject).map((issue) => {
    const path = Array.isArray(issue.path) && issue.path.length ? `${issue.path.join(".")}: ` : "";
    return `${path}${String(issue.message ?? "not accepted")}`;
  });
  return { ...result, content: [{ type: "text", text: `Invalid: ${found[1]} was not called (input validation error). Fix and call again:\n- ${lines.join("\n- ")}` }] };
}

/** The request method a schema handles — by identity, or by its method literal
 *  when a second SDK copy supplied a different schema object. */
function handles(schema: unknown, own: unknown, method: string): boolean {
  if (schema === own) return true;
  try {
    return (schema as { shape?: { method?: { value?: unknown } } }).shape?.method?.value === method;
  } catch {
    return false;
  }
}

/** Saving is the one thing an agent does with Hunch in ordinary work. A host that keeps tool
 *  definitions back until searched for spends a whole turn on finding these; others ignore the hint. */
const AT_HAND: ReadonlySet<string> = new Set(["hunch_record_decision", "hunch_record_correction"]);

/** Route the SDK's tools/list result through leanTool. Call right after
 *  constructing the server: McpServer installs its tools/list handler on the
 *  first registerTool, through this public setRequestHandler. */
export function installLeanToolList(server: McpServer, unlisted: () => ReadonlySet<string> = () => new Set(), everything = true): void {
  const protocol = server.server;
  const setRequestHandler = protocol.setRequestHandler.bind(protocol) as (schema: unknown, handler: unknown) => void;
  protocol.setRequestHandler = ((schema: unknown, handler: (...args: unknown[]) => unknown) => {
    if (handles(schema, CallToolRequestSchema, "tools/call")) {
      return setRequestHandler(schema, async (...args: unknown[]) => readableArgumentError(await handler(...args)));
    }
    if (!handles(schema, ListToolsRequestSchema, "tools/list")) return setRequestHandler(schema, handler);
    setRequestHandler(schema, async (...args: unknown[]) => {
      const result = await handler(...args);
      if (!isObject(result) || !Array.isArray(result.tools)) return result;
      const left = unlisted();
      const tools = result.tools.filter((t) => !(isObject(t) && left.has(String(t.name)))).map((t) => {
        if (!isObject(t)) return t;
        const lean = everything ? leanTool(t) : briefTool(t);
        return AT_HAND.has(String(t.name)) ? { ...lean, _meta: { "anthropic/alwaysLoad": true } } : lean;
      });
      return { ...result, tools };
    });
  }) as typeof protocol.setRequestHandler;
}
