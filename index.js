#!/usr/bin/env node
import { createServer } from "./src/server.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

await createServer().connect(new StdioServerTransport());
