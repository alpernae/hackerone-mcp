import { readFile } from "node:fs/promises";
import { basename } from "node:path";

const string = (description) => ({ type: "string", minLength: 1, description });
const pathValue = (value) => {
  if (value === "." || value === "..") throw new Error("Invalid path identifier");
  return encodeURIComponent(value);
};
const pagination = { page_number: { type: "integer", minimum: 1 }, page_size: { type: "integer", minimum: 1, maximum: 100 } };
const pages = (a) => ({ "page[number]": a.page_number, "page[size]": a.page_size });
const date = { type: "string", format: "date-time" };
const strings = { type: "array", items: { type: "string", minLength: 1 } };
const program = { program_handle: string("Program handle") };
const intent = { intent_id: string("Report intent ID") };
const report = { report_id: string("Report ID") };
const doc = (type, attributes) => ({ data: { type, attributes } });
const programPath = (a, suffix = "") => `/hackers/programs/${pathValue(a.program_handle)}${suffix}`;
const intentPath = (a, suffix = "") => `/hackers/report_intents/${pathValue(a.intent_id)}${suffix}`;
const defs = [];
function define(name, description, properties, required, run, readOnly = true) {
  defs.push({ tool: { name, description, inputSchema: { type: "object", properties, required, additionalProperties: false }, annotations: { readOnlyHint: readOnly, ...(readOnly ? {} : { destructiveHint: true }) } }, run });
}
const get = (name, description, path, properties = {}, required = [], query = () => ({})) =>
  define(name, description, properties, required, (api, a) => api(typeof path === "function" ? path(a) : path, { params: query(a) }));

get("h1_get_hacktivity", "Search public Hacktivity reports with a Lucene query.", "/hackers/hacktivity", {
  query: { type: "string" }, sort: { type: "string", enum: ["latest_disclosable_activity_at", "-latest_disclosable_activity_at", "disclosed_at", "-disclosed_at", "total_awarded_amount", "-total_awarded_amount", "votes", "-votes"] }, ...pagination,
}, [], a => ({ queryString: a.query, sort: a.sort, ...pages(a) }));
get("h1_get_profile", "Get the authenticated researcher's profile.", "/hackers/me");
get("h1_list_invitations", "List program or pentest invitations. Accept or decline them on HackerOne.", "/hackers/me/invitations", {
  type: { type: "string", enum: ["program", "pentest"] }, state: { type: "string", enum: ["open", "accepted", "rejected", "cancelled", "expired"] }, program: string("Program handle"), ...pagination,
}, [], a => ({ "filter[type]": a.type, "filter[state]": a.state, "filter[program]": a.program, ...pages(a) }));
get("h1_list_notifications", "List notifications; this does not mark them as read.", "/hackers/me/notifications", {
  unread: { type: "boolean" }, created_after: date, page_number: { type: "integer", minimum: 1, maximum: 1000 }, page_size: { type: "integer", minimum: 1, maximum: 25 },
}, [], a => ({ "filter[unread]": a.unread, "filter[created_after]": a.created_after, ...pages(a) }));
get("h1_list_reports", "List and filter the authenticated researcher's reports.", "/hackers/me/reports", {
  states: strings, severities: strings, programs: strings, weaknesses: strings, asset_types: strings,
  disclosed: { type: "boolean" }, submitted_after: date, submitted_before: date, needs_action: { type: "boolean" },
  sort: { type: "string", enum: ["created_at", "-created_at", "submitted_at", "-submitted_at", "last_public_activity_at", "-last_public_activity_at"] }, ...pagination,
}, [], a => ({ "filter[state][]": a.states, "filter[severity][]": a.severities, "filter[program][]": a.programs, "filter[weakness][]": a.weaknesses, "filter[asset_type][]": a.asset_types, "filter[disclosed]": a.disclosed, "filter[submitted_after]": a.submitted_after, "filter[submitted_before]": a.submitted_before, "filter[needs_action]": a.needs_action, sort: a.sort, ...pages(a) }));
get("h1_get_report", "Get a report with its relationships.", a => `/hackers/reports/${pathValue(a.report_id)}`, report, ["report_id"]);
define("h1_create_report", "Submit a report to a program.", {
  team_handle: string("Program handle"), title: string("Report title"), vulnerability_information: string("Report description"), impact: string("Security impact"),
  severity_rating: { type: "string", enum: ["none", "low", "medium", "high", "critical"] }, weakness_id: { type: "integer", minimum: 1 }, structured_scope_id: { type: "integer", minimum: 1 },
  custom_field_values: { type: "array", items: { type: "object", properties: { custom_field_attribute_id: { type: "integer", minimum: 1 }, value: { type: "string" } }, required: ["custom_field_attribute_id"], additionalProperties: false } },
}, ["team_handle", "title", "vulnerability_information", "impact"], (api, a) => api("/hackers/reports", { method: "POST", body: doc("report", a) }), false);
define("h1_create_comment", "Post a public comment to a report; subscribers are notified.", { ...report, message: { type: "string", minLength: 1, maxLength: 100000 } }, ["report_id", "message"], (api, a) => api(`/hackers/reports/${pathValue(a.report_id)}/activities`, { method: "POST", body: doc("activity-comment", { message: a.message }) }), false);
get("h1_get_balance", "Get your payment balance.", "/hackers/payments/balance");
get("h1_get_earnings", "List your earnings.", "/hackers/payments/earnings", pagination, [], pages);
get("h1_get_payouts", "List your payouts.", "/hackers/payments/payouts", pagination, [], pages);
get("h1_list_programs", "List accessible programs.", "/hackers/programs", pagination, [], pages);
get("h1_get_program", "Get program details and policy.", a => programPath(a), program, ["program_handle"]);
get("h1_get_bounty_table", "Get a program's bounty table.", a => programPath(a, "/bounty_table"), program, ["program_handle"]);
for (const [name, description, suffix] of [
  ["h1_get_program_custom_fields", "List report submission custom fields.", "/custom_fields"],
  ["h1_get_program_policy_versions", "List program policy versions.", "/policy_versions"],
  ["h1_get_program_updates", "List program updates.", "/updates"],
  ["h1_get_program_weaknesses", "List program weaknesses.", "/weaknesses"],
]) get(name, description, a => programPath(a, suffix), { ...program, ...pagination }, ["program_handle"], pages);
get("h1_get_scope_exclusions", "List excluded report categories.", a => programPath(a, "/scope_exclusions"), program, ["program_handle"]);
get("h1_get_program_scopes", "List structured scopes. For more than 10,000 use id_greater_than.", a => programPath(a, "/structured_scopes"), {
  ...program, id_greater_than: { type: "integer", minimum: 0 }, created_after: date, updated_after: date, ...pagination,
}, ["program_handle"], a => ({ "filter[id__gt]": a.id_greater_than, "filter[created_at__gt]": a.created_after, "filter[updated_at__gt]": a.updated_after, ...pages(a) }));
get("h1_list_report_intents", "List report intents.", "/hackers/report_intents", pagination, [], pages);
get("h1_get_report_intent", "Get a report intent and pipeline status.", a => intentPath(a), intent, ["intent_id"]);
define("h1_create_report_intent", "Create a report intent.", { team_handle: string("Program handle"), description: string("Report details") }, ["team_handle", "description"], (api, a) => api("/hackers/report_intents", { method: "POST", body: doc("report-intent", a) }), false);
define("h1_update_report_intent", "Update a report intent description.", { ...intent, description: string("Report details") }, ["intent_id", "description"], (api, a) => api(intentPath(a), { method: "PATCH", body: doc("report-intent", { description: a.description }) }), false);
define("h1_delete_report_intent", "Permanently delete a report intent.", intent, ["intent_id"], (api, a) => api(intentPath(a), { method: "DELETE" }), false);
define("h1_submit_report_intent", "Submit a ready report intent.", intent, ["intent_id"], (api, a) => api(intentPath(a, "/submit"), { method: "POST" }), false);
get("h1_list_report_intent_attachments", "List report intent attachments.", a => intentPath(a, "/attachments"), intent, ["intent_id"]);
define("h1_upload_report_intent_attachments", "Upload local files to a report intent.", { ...intent, file_paths: { type: "array", minItems: 1, items: string("Local file path") } }, ["intent_id", "file_paths"], async (api, a) => {
  const form = new FormData();
  for (const file of a.file_paths) form.append("files[]", new Blob([await readFile(file)]), basename(file));
  return api(intentPath(a, "/attachments"), { method: "POST", form });
}, false);
define("h1_delete_report_intent_attachment", "Permanently delete a report intent attachment.", { ...intent, attachment_id: string("Attachment ID") }, ["intent_id", "attachment_id"], (api, a) => api(intentPath(a, `/attachments/${pathValue(a.attachment_id)}`), { method: "DELETE" }), false);

export const definitions = defs;
