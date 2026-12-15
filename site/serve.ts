import { existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { readIdentity, ROOT } from "../scripts/pack.ts";
import { build } from "./build.ts";

const port = Number(process.env["PORT"] ?? "4300");
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`PORT must be a whole number from 1024 to 65535, got "${process.env["PORT"]}"`);
const dir = await build(join(ROOT, "dist", "site"), readIdentity());

Bun.serve({
  port,
  hostname: "127.0.0.1",
  fetch(request) {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname)).replace(/^(\.\.[/\\])+/, "");
    const file = join(dir, path.endsWith("/") ? `${path}index.html` : path);
    if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) return new Response("Not found", { status: 404 });
    return new Response(Bun.file(file), { headers: { "cache-control": "no-store" } });
  },
});
console.log(`site on http://127.0.0.1:${port}/`);
