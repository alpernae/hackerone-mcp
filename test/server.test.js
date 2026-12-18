import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import { createClient } from "../src/client.js";

async function setup() {
  const calls = [];
  const server = createServer(async (path, options = {}) => { calls.push({ path, ...options }); return { data: [] }; });
  const client = new Client({ name: "test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, calls, close: async () => { await client.close(); await server.close(); } };
}
const call = (client, name, args = {}) => client.callTool({ name, arguments: args });

test("MCP exposes every documented operation and routes new endpoints", async t => {
  const { client, calls, close } = await setup(); t.after(close);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 29);
  assert.equal(new Set(tools.map(tool => tool.name)).size, 29);
  const cases = [
    ["h1_get_profile", {}, "/hackers/me"],
    ["h1_list_invitations", { type: "pentest", state: "open" }, "/hackers/me/invitations"],
    ["h1_list_notifications", { unread: false, page_size: 25 }, "/hackers/me/notifications"],
    ["h1_get_bounty_table", { program_handle: "acme" }, "/hackers/programs/acme/bounty_table"],
    ["h1_get_program_custom_fields", { program_handle: "acme", page_number: 2 }, "/hackers/programs/acme/custom_fields"],
    ["h1_get_program_policy_versions", { program_handle: "acme" }, "/hackers/programs/acme/policy_versions"],
    ["h1_get_program_updates", { program_handle: "acme" }, "/hackers/programs/acme/updates"],
  ];
  for (const [name, args, path] of cases) {
    assert.notEqual((await call(client, name, args)).isError, true);
    assert.equal(calls.at(-1).path, path);
  }
  assert.equal(calls[1].params["filter[type]"], "pentest");
  assert.equal(calls[2].params["filter[unread]"], false);
  assert.equal(calls[4].params["page[number]"], 2);
});

test("report filters, comments, custom fields, and validation reach correct payloads", async t => {
  const { client, calls, close } = await setup(); t.after(close);
  await call(client, "h1_list_reports", { states: ["new", "triaged"], disclosed: false, needs_action: true });
  assert.deepEqual(calls[0].params["filter[state][]"], ["new", "triaged"]);
  assert.equal(calls[0].params["filter[disclosed]"], false);
  const attrs = { team_handle: "acme", title: "title", vulnerability_information: "details", impact: "impact", custom_field_values: [{ custom_field_attribute_id: 5, value: "answer" }] };
  assert.notEqual((await call(client, "h1_create_report", attrs)).isError, true);
  assert.deepEqual(calls[1].body, { data: { type: "report", attributes: attrs } });
  await call(client, "h1_create_comment", { report_id: "123", message: "hello" });
  assert.deepEqual(calls[2], { path: "/hackers/reports/123/activities", method: "POST", body: { data: { type: "activity-comment", attributes: { message: "hello" } } } });
  assert.equal((await call(client, "h1_list_notifications", { page_size: 26 })).isError, true);
  assert.equal((await call(client, "h1_get_program", { program_handle: ".." })).isError, true);
  assert.equal((await call(client, "h1_create_comment", { report_id: "1" })).isError, true);
  assert.equal(calls.length, 3);
});

test("attachment upload sends each local file as multipart", async t => {
  const { client, calls, close } = await setup(); t.after(close);
  const dir = await mkdtemp(join(tmpdir(), "h1-test-")); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "proof.txt"); await writeFile(file, "content");
  const result = await call(client, "h1_upload_report_intent_attachments", { intent_id: "42", file_paths: [file] });
  assert.notEqual(result.isError, true);
  assert.equal(calls[0].path, "/hackers/report_intents/42/attachments");
  const uploaded = calls[0].form.getAll("files[]");
  assert.equal(uploaded[0].name, "proof.txt");
  assert.equal(await uploaded[0].text(), "content");
});

test("existing operations use the documented paths and methods", async t => {
  const { client, calls, close } = await setup(); t.after(close);
  const cases = [
    ["h1_get_hacktivity", {}, "GET", "/hackers/hacktivity"],
    ["h1_get_report", { report_id: "1" }, "GET", "/hackers/reports/1"],
    ["h1_get_balance", {}, "GET", "/hackers/payments/balance"],
    ["h1_get_earnings", {}, "GET", "/hackers/payments/earnings"],
    ["h1_get_payouts", {}, "GET", "/hackers/payments/payouts"],
    ["h1_list_programs", {}, "GET", "/hackers/programs"],
    ["h1_get_program", { program_handle: "acme" }, "GET", "/hackers/programs/acme"],
    ["h1_get_program_scopes", { program_handle: "acme", id_greater_than: 20 }, "GET", "/hackers/programs/acme/structured_scopes"],
    ["h1_get_scope_exclusions", { program_handle: "acme" }, "GET", "/hackers/programs/acme/scope_exclusions"],
    ["h1_get_program_weaknesses", { program_handle: "acme" }, "GET", "/hackers/programs/acme/weaknesses"],
    ["h1_list_report_intents", {}, "GET", "/hackers/report_intents"],
    ["h1_get_report_intent", { intent_id: "1" }, "GET", "/hackers/report_intents/1"],
    ["h1_create_report_intent", { team_handle: "acme", description: "details" }, "POST", "/hackers/report_intents"],
    ["h1_update_report_intent", { intent_id: "1", description: "details" }, "PATCH", "/hackers/report_intents/1"],
    ["h1_delete_report_intent", { intent_id: "1" }, "DELETE", "/hackers/report_intents/1"],
    ["h1_submit_report_intent", { intent_id: "1" }, "POST", "/hackers/report_intents/1/submit"],
    ["h1_list_report_intent_attachments", { intent_id: "1" }, "GET", "/hackers/report_intents/1/attachments"],
    ["h1_delete_report_intent_attachment", { intent_id: "1", attachment_id: "2" }, "DELETE", "/hackers/report_intents/1/attachments/2"],
  ];
  for (const [name, args, method, path] of cases) {
    assert.notEqual((await call(client, name, args)).isError, true, name);
    assert.equal(calls.at(-1).path, path, name);
    assert.equal(calls.at(-1).method ?? "GET", method, name);
  }
  assert.equal(calls[7].params["filter[id__gt]"], 20);
  assert.deepEqual(calls[13].body, { data: { type: "report-intent", attributes: { description: "details" } } });
});

test("HTTP client encodes repeated parameters and retries only reads", async () => {
  const seen = [];
  const env = { HACKERONE_API_USERNAME: "identifier", HACKERONE_API_TOKEN: "token", HACKERONE_MAX_RETRIES: "1" };
  let requests = 0;
  const api = createClient(env, async (url, options) => {
    seen.push({ url, options }); requests++;
    return requests === 1 ? new Response("busy", { status: 429, headers: { "retry-after": "0" } }) : Response.json({ ok: true });
  });
  assert.deepEqual(await api("/hackers/me/reports", { params: { "filter[state][]": ["new", "triaged"], "filter[disclosed]": false } }), { ok: true });
  assert.deepEqual(seen[0].url.searchParams.getAll("filter[state][]"), ["new", "triaged"]);
  assert.equal(seen[0].url.searchParams.get("filter[disclosed]"), "false");
  assert.equal(seen[0].options.headers.Authorization, `Basic ${Buffer.from("identifier:token").toString("base64")}`);
  assert.equal(seen[0].options.redirect, "error");
  let writes = 0;
  const writeApi = createClient(env, async () => { writes++; return new Response("error", { status: 503 }); });
  await assert.rejects(writeApi("/hackers/reports", { method: "POST", body: {} }), /503/);
  assert.equal(writes, 1);
  let conflicts = 0;
  const bountyApi = createClient(env, async () => ++conflicts === 1 ? new Response("changed", { status: 409, headers: { "retry-after": "0" } }) : Response.json({ data: {} }));
  await bountyApi("/hackers/programs/acme/bounty_table");
  assert.equal(conflicts, 2);
});

test("invalid settings and missing credentials fail clearly", async () => {
  assert.throws(() => createClient({ HACKERONE_MAX_RETRIES: "NaN" }), /HACKERONE_MAX_RETRIES/);
  assert.throws(() => createClient({ HACKERONE_API_BASE: "http://example.com/v1" }), /HTTPS/);
  await assert.rejects(createClient({})("/hackers/me"), /HACKERONE_API_USERNAME/);
});
