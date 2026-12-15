import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { ROOT } from "./pack.ts";

const ASK = "Is #777 text on a white button readable enough for body text?";
const COMMAND = ["node", "bin/contrast.ts", "#777", "#fff"] as const;

type Line = { readonly text: string; readonly tone: "ask" | "command" | "out" | "pass" | "fail" | "gap" };

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export function heroSvg(ask: string, command: string, output: string): string {
  const lines: Line[] = [
    { text: ask, tone: "ask" },
    { text: "", tone: "gap" },
    { text: `$ ${command}`, tone: "command" },
    ...output.trim().split("\n").map((text): Line => ({ text, tone: /\bpass$/.test(text) ? "pass" : /\bfail$/.test(text) ? "fail" : "out" })),
  ];
  const color = { ask: "#16181d", command: "#4a505c", out: "#16181d", pass: "#14773a", fail: "#b42318", gap: "#16181d" };
  const top = 64;
  const step = 26;
  const height = top + lines.length * step + 32;
  const keep = (text: string) => escape(text).replaceAll(" ", "\u00a0");
  const body = (l: Line) => {
    if (l.tone !== "pass" && l.tone !== "fail") return keep(l.text);
    const cut = l.text.lastIndexOf(" ") + 1;
    return `${keep(l.text.slice(0, cut))}<tspan fill="${color[l.tone]}" font-weight="600">${keep(l.text.slice(cut))}</tspan>`;
  };
  const rows = lines
    .map((l, i) => (l.tone === "gap" ? "" : `<text x="40" y="${top + i * step}" fill="${l.tone === "command" ? color.command : color.out}"${l.tone === "ask" ? ' font-family="ui-sans-serif, system-ui, sans-serif" font-weight="600"' : ""}>${body(l)}</text>`))
    .filter((r) => r !== "")
    .join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="${height}" viewBox="0 0 760 ${height}" role="img" aria-label="${escape(`${ask} The skill runs ${command} and answers from its output.`)}">
  <rect x="0.5" y="0.5" width="759" height="${height - 1}" rx="16" fill="#f6f7f9" stroke="#e4e6eb"/>
  <rect x="16" y="20" width="4" height="${height - 40}" rx="2" fill="#2f5bd3"/>
  <g font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="15">
  ${rows}
  </g>
</svg>
`;
}

if (import.meta.main) {
  const run = Bun.spawnSync([...COMMAND], { cwd: join(ROOT, "skill") });
  if (run.exitCode !== 0) throw new Error(`${COMMAND.join(" ")} failed: ${run.stderr.toString()}`);
  const svg = heroSvg(ASK, COMMAND.map((p) => (p.startsWith("#") ? `'${p}'` : p)).join(" "), run.stdout.toString());
  const out = join(ROOT, "docs", "hero.svg");
  writeFileSync(out, svg);
  console.log(`docs/hero.svg: ${svg.length} bytes, ${gzipSync(svg, { level: 9 }).length} bytes gzip`);
}
