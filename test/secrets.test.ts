/** Passwords and keys someone says never reach a record; ordinary sentences stay as they are. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isolatedCliEnv } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { tempStore } from "./helpers.js";
import { proseWithoutSecrets, takeLeftOut } from "../src/core/redaction.js";
import { publicationWarning, scanRecord } from "../src/core/publication.js";
import { thoughtAfter } from "../src/core/thoughts.js";
import { constraintId } from "../src/core/ids.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import type { Constraint } from "../src/core/types.js";

// Joined here, so no scanner takes this file for a leak.
const RANDOM = ["4fJq8ZtR2mNv7K", "pX3wLc9YbH6sDg", "1TaQ5eUo"].join("");
const key = (...parts: string[]): string => parts.join("");
const KEYS = [
  key("sk_", "live_", RANDOM), key("rk_", "test_", RANDOM), key("AI", "zaSy", RANDOM.slice(0, 33)), key("github", "_pat_11A", RANDOM), key("gl", "pat-", RANDOM.slice(0, 20)),
  key("np", "m_", RANDOM), key("h", "f_", RANDOM), key("S", "G.", RANDOM.slice(0, 22), ".", RANDOM), key("gh", "p_", RANDOM), key("sk", "-ant-api03-", RANDOM), key("AK", "IA", "ABCDEFGH12345678"),
  key("https://hooks.", "slack.com/services/T0AB1CD2E/B0AB1CD2E/", RANDOM.slice(0, 24)),
];
const PASS = key("Winter", "2026");

test("every known key goes, wherever it stands in a sentence", () => {
  for (const k of KEYS) assert.equal(proseWithoutSecrets(`Always test payments with ${k}, never by hand.`), "Always test payments with [secret], never by hand.", k.slice(0, 8));
});

test("a password said in words goes and the sentence stays", () => {
  const said: Array<[string, string]> = [
    [`the admin password is ${PASS}x.`, "the admin password is [secret]."],
    [`the password is ${PASS}!`, "the password is [secret]"],
    [`Log in with the password ${PASS}! first`, "Log in with the password [secret] first"],
    [`the password for the staging database is "${PASS}x"`, `the password for the staging database is "[secret]"`],
    [`הסיסמה היא ${PASS}x`, "הסיסמה היא [secret]"],
    [`היכנס עם הסיסמה ${PASS}!`, "היכנס עם הסיסמה [secret]"],
    [`Das Admin-Passwort lautet ${PASS}x.`, "Das Admin-Passwort lautet [secret]."],
    [`AWS secret is ${key("wJalrXUtnFEMI/", "K7MDENG/", "bPxRfiCYzz9KEYabcd")}`, "AWS secret is [secret]"],
    [`DATABASE_PASSWORD=${key("correct", "horsebattery")} in CI`, "DATABASE_PASSWORD=[secret] in CI"],
    [`Use one client (DB_PASSWORD ${key("Hunter2", "Secret")}, one pool)`, "Use one client (DB_PASSWORD [secret], one pool)"],
    [`the api key is ${key("1b4e28ba-", "2fa1-11d2-883f-0016d3cca427")}`, "the api key is [secret]"],
    [`login failed for postgres://admin:${key("hunter", "22x")}@db/app`, "login failed for postgres://[secret]@db/app"],
  ];
  for (const [text, want] of said) assert.equal(proseWithoutSecrets(text), want);
  assert.equal(proseWithoutSecrets(`Key:\n-----BEGIN ${"RSA"} PRIVATE KEY-----\nMIIabc\n-----END ${"RSA"} PRIVATE KEY-----\nthen restart`), "Key:\n[secret]\nthen restart");
});

test("ordinary text is left alone", () => {
  for (const text of [
    "the password is hashed with bcrypt", "password: string", "token expires after 60 minutes", "api key is read from the env",
    "password is SHA-256 hashed", "The token is 32-byte random", "the token is RS256 signed", "the secret is base64-encoded", "Passwords are 8-64 characters",
    "fixed in 9c05e5bde03fc87810a40fdeca2c05e5bde03fc8", "request 1b4e28ba-2fa1-11d2-883f-0016d3cca427", "see con_1a2b3c4d5e", "the token is dec_1a2b3c4d5e",
    "the fixture aGVsbG8gd29ybGQgMTIzNDU2Nzg5MEFCQ0RFRkdISUo= stays", "https://example.com/a?b=1 and http://localhost:3000/x",
    "the token is src/auth/token2.ts", "the API key is OPENAI_KEY_2", "the token is process.env.TOKEN2", "move the token to phase2", "the token is phase2", "password is validated in checkPassword2()",
    "TOKEN=required", "SECRET_KEY=your-secret-here", "PASSWORD=changeme", "DB_PASSWORD=${DB_PASSWORD}", "export TOKEN=$(openssl rand -hex 6)",
    "sk_live_ and AIza keys are secret", "sk-folding-cube-wrapper-item-large", `{"src/auth/token.ts":"${"0b1b869a57832e81847619d807ddc6c429b7ca78"}"}`, `{"password":"must have 8 characters"}`,
    "הסיסמה נשמרת מוצפנת עם bcrypt", "הטוקן פג אחרי 60 דקות", "הסיסמה היא באורך 12 תווים",
    "Das Passwort wird mit bcrypt gehasht", "Das Token ist 60 Minuten gültig", "Das Passwort ist mindestens 12 Zeichen lang",
  ]) assert.equal(proseWithoutSecrets(text), text);
});

const rule = (statement: string, extra: Partial<Constraint> = {}): Constraint => ({
  id: constraintId(statement), type: "correctness", statement, scope: ["src/pay.ts"], severity: "warning", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null,
  violations: [], status: "draft", valid_from: "2026-01-01T00:00:00.000Z", valid_to: null, provenance: { source: "agent_recorded", confidence: 0.8, evidence: [] }, ...extra,
} as Constraint);

test("the store writes no secret, says so once, and leaves what is on file alone", (t) => {
  const { root, store, cleanup } = tempStore();
  t.after(cleanup);
  takeLeftOut();
  const kept = store.json.put("constraints", rule(`Test payments with ${KEYS[0]}; the password is ${PASS}x`));
  assert.equal(kept.statement, "Test payments with [secret]; the password is [secret]");
  const file = join(root, ".hunch", "constraints", `${kept.id}.json`);
  assert.doesNotMatch(readFileSync(file, "utf8"), new RegExp(`${RANDOM}|${PASS}`));
  assert.equal(takeLeftOut().size, 2);
  assert.equal(takeLeftOut().size, 0);

  // Written by an earlier version: it loads, and saving it again keeps its words.
  const old = rule(`The staging password is ${PASS}y`);
  const oldFile = join(root, ".hunch", "constraints", `${old.id}.json`);
  writeFileSync(oldFile, `${JSON.stringify(old, null, 2)}\n`);
  store.json.clearCache();
  assert.equal(store.json.get("constraints", old.id)!.statement, old.statement);
  store.json.put("constraints", { ...store.json.get("constraints", old.id)!, status: "active", rationale: `token=${KEYS[8]}` });
  const again = JSON.parse(readFileSync(oldFile, "utf8")) as Constraint;
  assert.deepEqual([again.statement, again.status, again.rationale], [old.statement, "active", "token=[secret]"]);
  const moved = rule(`The production password is ${PASS}z`);
  assert.equal(store.json.put("constraints", moved, { asIs: true }).statement, moved.statement, "a record that only changes place");
});

test("a warning does not repeat a secret, and a thought holds none", () => {
  const warning = publicationWarning(scanRecord({ context: `the customer said the password is ${PASS}x yesterday` }, { vocabulary: [/customer/gi] }));
  assert.match(warning, /customer/);
  assert.doesNotMatch(warning, new RegExp(PASS));
  const thought = thoughtAfter(undefined, { question: "q", considering: `the password is ${PASS}x, stored hashed; password is hashed with bcrypt` }, { id: "tht_1", question: "q", who: "", branch: null, now: "2026-01-01T00:00:00.000Z" });
  assert.equal(thought.considering, "the password is [secret], stored hashed; password is hashed with bcrypt");
});

test("a commit message, a failing test's output and a rule typed by hand lose theirs", { timeout: 120_000 }, async (t) => {
  const { root, store, cleanup } = tempStore();
  t.after(cleanup);
  const env = { ...isolatedCliEnv(root), HUNCH_SYNTH_PROVIDER: "deterministic" };
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "pay.ts"), "export const pay = (cents: number): number => cents;\n");
  git("add", "-A");
  git("commit", "-q", "-m", `Use one Stripe client because two raced (password is ${PASS}x, ${KEYS[3]})`);
  const prior = process.env.HUNCH_SYNTH_PROVIDER;
  process.env.HUNCH_SYNTH_PROVIDER = "deterministic";
  t.after(() => { if (prior === undefined) delete process.env.HUNCH_SYNTH_PROVIDER; else process.env.HUNCH_SYNTH_PROVIDER = prior; });
  const { decision } = await syncCommit(store, root, "HEAD", { force: true });
  assert.match(decision!.title, /Use one Stripe client because two raced \(password is \[secret\]/);
  assert.doesNotMatch(JSON.stringify(store.json.loadAll("decisions")), new RegExp(`${PASS}|${RANDOM}`));

  const run = (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, env, encoding: "utf8", timeout: 60_000 });
  const bug = run("record-bug", "--test", "login works", "--message", `login failed for postgres://admin:${key("hunter", "22x")}@db/app token=${KEYS[8]}`);
  assert.equal(bug.status, 0, bug.stderr);
  const constraint = run("record-constraint", `Test with ${KEYS[0]} only`, "--scope", "pay.ts");
  assert.equal(constraint.status, 0, constraint.stderr);
  for (const r of [bug, constraint]) {
    assert.doesNotMatch(r.stdout + r.stderr, new RegExp(`${RANDOM}|hunter22x`));
    assert.match(r.stderr, /not saved; the record says \[secret\]/);
  }
  assert.doesNotMatch(execFileSync("grep", ["-rh", "", join(root, ".hunch", "bugs"), join(root, ".hunch", "constraints")], { encoding: "utf8" }), new RegExp(`${RANDOM}|hunter22x`));
});
