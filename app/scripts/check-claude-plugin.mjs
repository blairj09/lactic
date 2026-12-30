// Starts Lactic through the Claude plugin (claude-plugin/) the way Claude does, and talks MCP to it.
// Needs an installed Lactic (or Lactic Preview). CI runs it on Windows, where nobody tests by hand.
//
//   node app/scripts/check-claude-plugin.mjs           the plugin finds Lactic and lists its tools
//   node app/scripts/check-claude-plugin.mjs --opens   and using a tool opens Lactic, which answers
//                                                      with the sample rider (scripts/sample-rider.ts)
//                                                      and keeps running when Claude stops the server

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
// What the MCP SDK starts servers with; on Windows it finds the .cmd beside an extensionless name.
import spawn from "cross-spawn";

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), "../../claude-plugin");
const { command, args = [] } = JSON.parse(readFileSync(join(plugin, ".mcp.json"), "utf8")).mcpServers.lactic;
const inPlugin = (s) => s.replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin);

const server = spawn(inPlugin(command), args.map(inPlugin), { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
server.on("error", (e) => fail(`couldn't start: ${e.message}`));
const waiting = new Map();
createInterface({ input: server.stdout }).on("line", (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    fail(`something other than MCP on stdout: ${line}`);
  }
  waiting.get(m.id)?.(m);
});

function fail(why) {
  console.error(`✗ ${why}`);
  process.exit(1);
}

let n = 0;
function ask(method, params = {}, seconds = 60) {
  const id = ++n;
  return new Promise((done) => {
    const timer = setTimeout(() => fail(`${method}: no answer in ${seconds} s`), seconds * 1000);
    waiting.set(id, (m) => {
      clearTimeout(timer);
      if (m.error) fail(`${method}: ${m.error.message}`);
      done(m.result);
    });
    server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
}

const hello = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "plugin-check", version: "1" } });
if (hello.serverInfo?.name !== "lactic") fail(`answered as ${JSON.stringify(hello.serverInfo)}`);
console.log(`✓ the plugin started Lactic ${hello.serverInfo.version}`);
const { tools } = await ask("tools/list");
if (!tools?.length) fail("no tools");
console.log(`✓ tools: ${tools.map((t) => t.name).join(", ")}`);

if (process.argv.includes("--opens")) {
  if (process.platform !== "win32") fail("--opens only knows how to look for Lactic on Windows");
  const running = () => execFileSync("tasklist", ["/fi", "imagename eq lactic.exe", "/fo", "csv", "/nh"], { encoding: "utf8" }).split("\n").filter((l) => l.includes("lactic.exe")).length;
  if (running() !== 1) fail(`expected only the plugin's Lactic process before a tool is used, found ${running()}`);
  const answer = await ask("tools/call", { name: tools[0].name, arguments: {} }, 90);
  const said = answer.content[0].text;
  if (answer.isError || !said.includes("268")) fail(`expected the sample rider's FTP, 268 W, in: ${said.slice(0, 600)}`);
  console.log(`✓ ${tools[0].name} opened Lactic, which answered: ${said.slice(0, 160)}`);
  // How AI apps stop a server on Windows: it and every process under it.
  execFileSync("taskkill", ["/pid", String(server.pid), "/t", "/f"], { stdio: "inherit" });
  await new Promise((r) => setTimeout(r, 2000));
  if (running() !== 1) fail(`Lactic should keep running after Claude stops the server; ${running()} processes left`);
  console.log("✓ Lactic keeps running after Claude stops the server");
}
process.exit(0);
