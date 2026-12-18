import Ajv from "ajv";
import addFormats from "ajv-formats";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createClient } from "./client.js";
import { definitions } from "./tools.js";

export function createServer(request = createClient()) {
  const server = new Server({ name: "hackerone-mcp", version: "2.0.0" }, { capabilities: { tools: {} } });
  const ajv = new Ajv({ allErrors: true });
  addFormats(ajv);
  const validators = new Map(definitions.map(({ tool }) => [tool.name, ajv.compile(tool.inputSchema)]));
  const handlers = new Map(definitions.map(({ tool, run }) => [tool.name, run]));
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions.map(({ tool }) => tool) }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      const validate = validators.get(params.name);
      if (!validate) throw new Error(`Unknown tool: ${params.name}`);
      const args = params.arguments ?? {};
      if (!validate(args)) throw new Error(`Invalid arguments: ${ajv.errorsText(validate.errors)}`);
      const result = await handlers.get(params.name)(request, args);
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text", text: `Error: ${error.message}` }], isError: true };
    }
  });
  return server;
}
