# HackerOne MCP Server

An MCP (Model Context Protocol) server that connects Claude, Codex, and other MCP clients to the HackerOne Hackers API.

## Tools Available

The 29 tools cover the operations in HackerOne's [Hacker Resources](https://api.hackerone.com/hacker-resources/) documentation, reviewed on 2026-12-18. They use the researcher API, not the separate customer API.

| Area | Tools |
| --- | --- |
| Public reports | `h1_get_hacktivity` |
| Account | `h1_get_profile`, `h1_list_invitations`, `h1_list_notifications` |
| Reports | `h1_list_reports`, `h1_get_report`, `h1_create_report`, `h1_create_comment` |
| Payments | `h1_get_balance`, `h1_get_earnings`, `h1_get_payouts` |
| Programs | `h1_list_programs`, `h1_get_program`, `h1_get_bounty_table`, `h1_get_program_custom_fields`, `h1_get_program_policy_versions`, `h1_get_scope_exclusions`, `h1_get_program_scopes`, `h1_get_program_updates`, `h1_get_program_weaknesses` |
| Report intents | `h1_list_report_intents`, `h1_get_report_intent`, `h1_create_report_intent`, `h1_update_report_intent`, `h1_delete_report_intent`, `h1_submit_report_intent`, `h1_list_report_intent_attachments`, `h1_upload_report_intent_attachments`, `h1_delete_report_intent_attachment` |

List tools return one API page at a time, including HackerOne's pagination links. Most accept `page_number` and `page_size`; notifications allow at most 25 items per page and page numbers up to 1000. Notification polling is limited by HackerOne to 30 requests per minute, and listing notifications does not mark them as read. Invitations must be accepted or declined on the website.

`h1_list_reports` accepts arrays for `states`, `severities`, `programs`, `weaknesses`, and `asset_types`, plus `disclosed`, `submitted_after`, `submitted_before`, `needs_action`, and `sort`. `h1_create_report` supports `custom_field_values`; retrieve field IDs with `h1_get_program_custom_fields`. Comments are public and notify report subscribers. Report submission, comments, intent submission, and intent deletion change HackerOne data.

For more than 10,000 structured scopes, use the last scope ID as `id_greater_than` to continue, as described in the API documentation. All responses preserve the API's JSON structure.

---

## Setup

### 1. Install dependencies

```bash
cd hackerone-mcp
npm install
```

### 2. Get your HackerOne API credentials

1. Go to https://hackerone.com/settings/api_token/edit
2. Create a new API token
3. Note the **API token identifier** and generated **token value**; the identifier is not necessarily your HackerOne username

---

## Configuration

### Claude Desktop

Edit your Claude Desktop config file:

- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "hackerone": {
      "command": "node",
      "args": ["/absolute/path/to/hackerone-mcp/index.js"],
      "env": {
        "HACKERONE_API_USERNAME": "your_api_token_identifier",
        "HACKERONE_API_TOKEN": "your_api_token"
      }
    }
  }
}
```

Restart Claude Desktop after saving.

---

### Claude Code (CLI)

Run once to add the MCP server to your Claude Code config:

```bash
claude mcp add hackerone \
  -e HACKERONE_API_USERNAME=your_api_token_identifier \
  -e HACKERONE_API_TOKEN=your_api_token \
  -- node /absolute/path/to/hackerone-mcp/index.js
```

Or set credentials as shell environment variables first:

```bash
export HACKERONE_API_USERNAME=your_api_token_identifier
export HACKERONE_API_TOKEN=your_api_token

claude mcp add hackerone -- node /absolute/path/to/hackerone-mcp/index.js
```

Verify it's registered:
```bash
claude mcp list
```

---

### Codex CLI

Run once to add the MCP server to Codex:

```bash
codex mcp add hackerone \
  --env HACKERONE_API_USERNAME=your_api_token_identifier \
  --env HACKERONE_API_TOKEN=your_api_token \
  -- node /absolute/path/to/hackerone-mcp/index.js
```

Or configure it directly in `config.toml`:

- **macOS/Linux:** `~/.codex/config.toml`
- **Windows:** `%USERPROFILE%\.codex\config.toml`

```toml
[mcp_servers.hackerone]
command = "node"
args = ["/absolute/path/to/hackerone-mcp/index.js"]

[mcp_servers.hackerone.env]
HACKERONE_API_USERNAME = "your_api_token_identifier"
HACKERONE_API_TOKEN = "your_api_token"
```

Verify it's registered:

```bash
codex mcp list
```

In Codex TUI, run `/mcp` to view active MCP servers.

---

### Other MCP Clients (generic stdio)

Pass the environment variables when launching:

```bash
HACKERONE_API_USERNAME=your_api_token_identifier \
HACKERONE_API_TOKEN=your_api_token \
node /path/to/hackerone-mcp/index.js
```

Or configure your client's MCP settings with:
- **command:** `node`
- **args:** `["/path/to/hackerone-mcp/index.js"]`
- **env:** `{ "HACKERONE_API_USERNAME": "...", "HACKERONE_API_TOKEN": "..." }`

---

## Example prompts

Once connected, you can ask your MCP client (Claude, Codex, etc.) things like:

- *"List my HackerOne reports"*
- *"Search Hacktivity for disclosed critical reports"*
- *"Get the full details of report 12345"*
- *"What's in scope for the nodejs program?"*
- *"Show me the policy and bounty info for the security program"*
- *"List all programs I have access to"*

---

## Security Notes

- **Never hardcode** your API token in the source files
- Always use environment variables or your client's secrets manager
- Your API token provides full access to your HackerOne account — treat it like a password

---

## Reliability settings (optional)

If you see intermittent failures (timeouts, 429 rate limits, transient 5xx), you can tune these environment variables:

- `HACKERONE_TIMEOUT_MS` (default: `20000`) — per-request timeout
- `HACKERONE_MAX_RETRIES` (default: `2`) — retries for transient errors on GET requests only; writes are never automatically retried
- `HACKERONE_API_BASE` (default: `https://api.hackerone.com/v1`) — API base URL. HTTPS is required except for loopback testing. Credentials are sent to this address, so use only a trusted endpoint.

Settings must be integers: the timeout must be 1,000–120,000 ms and retries must be 0–6. Redirects are rejected to avoid sending credentials to an unexpected endpoint. Tool arguments are validated before execution.

## Development

Run `npm test` to execute the mocked HTTP and in-memory MCP integration tests. The source is organized into the HTTP client (`src/client.js`), API operations (`src/tools.js`), and MCP server (`src/server.js`). Tests do not require HackerOne credentials and do not create real reports or comments.
