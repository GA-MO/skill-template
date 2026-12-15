import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ROOT } from "./pack.ts";

const DAY_MS = 86_400_000;
export const COOLDOWN_DAYS = 7;

const Manifest = z.object({
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

const Packument = z.object({
  "dist-tags": z.object({ latest: z.string() }),
  time: z.record(z.string(), z.string()),
});
export type Packument = z.output<typeof Packument>;

export type Pin = { readonly name: string; readonly registryName: string; readonly pinned: string };

export type Status =
  | { readonly kind: "latest" }
  | { readonly kind: "cooldown"; readonly latest: string }
  | { readonly kind: "patch-behind"; readonly allowed: string }
  | { readonly kind: "too-new"; readonly allowed: string | null }
  | { readonly kind: "major-behind"; readonly latest: string };

export type Row = Pin & { readonly latest: string; readonly allowed: string | null; readonly status: Status };

type Parts = readonly [number, number, number];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function readPins(manifest: unknown): readonly Pin[] {
  const parsed = Manifest.safeParse(manifest);
  if (!parsed.success) throw new Error("package.json must list dependencies and devDependencies");
  return Object.entries({ ...parsed.data.dependencies, ...parsed.data.devDependencies })
    .map(([name, spec]) => toPin(name, spec))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

function toPin(name: string, spec: string): Pin {
  const alias = /^npm:(@?[^@]+)@(.+)$/.exec(spec);
  const registryName = alias?.[1] ?? name;
  const pinned = alias?.[2] ?? spec;
  if (!SEMVER.test(pinned)) throw new Error(`${name} must be pinned to an exact version, got "${spec}"`);
  return { name, registryName, pinned };
}

function parts(version: string): Parts | undefined {
  const match = SEMVER.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

function compare(a: Parts, b: Parts): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function newestAllowed(packument: Packument, now: Date): string | null {
  const latest = packument["dist-tags"].latest;
  const latestParts = parts(latest);
  if (!latestParts) throw new Error(`latest tag "${latest}" is not a release version`);
  const cutoff = now.getTime() - COOLDOWN_DAYS * DAY_MS;
  const candidates = Object.entries(packument.time).flatMap(([version, published]) => {
    const versionParts = parts(version);
    if (!versionParts || versionParts[0] !== latestParts[0]) return [];
    if (compare(versionParts, latestParts) > 0 || Date.parse(published) > cutoff) return [];
    return [{ version, versionParts }];
  });
  return candidates.toSorted((a, b) => compare(b.versionParts, a.versionParts))[0]?.version ?? null;
}

export function classify(pinned: string, latest: string, allowed: string | null): Status {
  const p = parts(pinned);
  const l = parts(latest);
  if (!p || !l) throw new Error(`cannot compare ${pinned} with ${latest}`);
  if (allowed === null) return p[0] < l[0] ? { kind: "cooldown", latest } : { kind: "too-new", allowed: null };
  const a = parts(allowed);
  if (!a) throw new Error(`cannot compare ${pinned} with ${allowed}`);
  if (p[0] < l[0]) return { kind: "major-behind", latest };
  if (compare(p, a) > 0) return { kind: "too-new", allowed };
  if (compare(p, a) < 0) return { kind: "patch-behind", allowed };
  return pinned === latest ? { kind: "latest" } : { kind: "cooldown", latest };
}

export function isFailure(status: Status): boolean {
  return status.kind === "major-behind" || status.kind === "too-new";
}

function describeStatus(status: Status): string {
  switch (status.kind) {
    case "latest":
      return "latest";
    case "cooldown":
      return `newest allowed (${status.latest} is under ${COOLDOWN_DAYS} days old)`;
    case "patch-behind":
      return `${status.allowed} allowed`;
    case "too-new":
      return status.allowed === null ? `under ${COOLDOWN_DAYS} days old, and so is every release of this major; stay on the previous major` : `under ${COOLDOWN_DAYS} days old, use ${status.allowed}`;
    case "major-behind":
      return `major behind ${status.latest}`;
  }
}

export function renderTable(rows: readonly Row[], checkedOn: string): string {
  return [
    `Checked on npm on ${checkedOn}.`,
    "",
    "| Package | Pinned | Latest on npm | Status |",
    "| --- | --- | --- | --- |",
    ...rows.map((row) => {
      const label = row.name === row.registryName ? row.name : `${row.name} (${row.registryName})`;
      return `| ${label} | ${row.pinned} | ${row.latest} | ${describeStatus(row.status)} |`;
    }),
  ].join("\n");
}

async function fetchPackument(registryName: string): Promise<Packument> {
  const response = await fetch(`https://registry.npmjs.org/${registryName}`);
  if (!response.ok) throw new Error(`npm registry answered ${response.status} for ${registryName}`);
  return Packument.parse(await response.json());
}

async function main(): Promise<number> {
  const now = new Date();
  const pins = readPins(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")));
  const rows = await Promise.all(
    pins.map(async (pin): Promise<Row> => {
      const packument = await fetchPackument(pin.registryName);
      const latest = packument["dist-tags"].latest;
      const allowed = newestAllowed(packument, now);
      return { ...pin, latest, allowed, status: classify(pin.pinned, latest, allowed) };
    }),
  );
  console.log(renderTable(rows, now.toLocaleDateString("en-CA")));
  const failures = rows.filter((row) => isFailure(row.status));
  if (failures.length === 0) return 0;
  console.error(`\n${failures.length} package(s) need attention:\n${failures.map((row) => `  ${row.name} ${row.pinned}: ${describeStatus(row.status)}`).join("\n")}`);
  return 1;
}

if (import.meta.main) process.exitCode = await main();
