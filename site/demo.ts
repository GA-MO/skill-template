import { contrast, formatRatio, parseColour, ratio, RULES, type Check, type Colour, type Rule } from "../skill/lib/contrast.ts";

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`site/index.html needs #${id}`);
  return found;
}

const fgText = element("fg", HTMLInputElement);
const bgText = element("bg", HTMLInputElement);
const fgPick = element("fg-pick", HTMLInputElement);
const bgPick = element("bg-pick", HTMLInputElement);
const fgError = element("fg-error", HTMLParagraphElement);
const bgError = element("bg-error", HTMLParagraphElement);
const preview = element("preview", HTMLDivElement);
const ratioOut = element("ratio", HTMLElement);
const verdict = element("verdict", HTMLParagraphElement);
const rules = element("rules", HTMLUListElement);
const fix = element("fix", HTMLDivElement);
const fixSwatch = element("fix-swatch", HTMLSpanElement);
const fixText = element("fix-text", HTMLSpanElement);
const useFix = element("use-fix", HTMLButtonElement);
const swap = element("swap", HTMLButtonElement);

let suggested: Colour | null = null;

function read(input: HTMLInputElement, pick: HTMLInputElement, error: HTMLParagraphElement): Colour | null {
  const parsed = parseColour(input.value);
  input.setAttribute("aria-invalid", String(!parsed.ok));
  error.textContent = parsed.ok ? "" : parsed.error;
  if (parsed.ok) pick.value = parsed.colour.hex;
  return parsed.ok ? parsed.colour : null;
}

function showRules(checks: readonly (Rule | Check)[]): void {
  rules.replaceChildren(
    ...checks.map((check) => {
      const item = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = check.label;
      const needs = document.createElement("span");
      needs.className = "needs";
      needs.textContent = `${check.needs}:1`;
      const state = document.createElement("span");
      state.className = "state";
      if ("pass" in check) {
        item.dataset["pass"] = String(check.pass);
        state.textContent = check.pass ? "Pass" : "Fail";
      } else state.textContent = "–";
      item.append(label, needs, state);
      return item;
    }),
  );
}

function update(): void {
  const fg = read(fgText, fgPick, fgError);
  const bg = read(bgText, bgPick, bgError);
  const ready = fg !== null && bg !== null;
  document.body.dataset["demo"] = ready ? "ready" : "invalid";
  if (!ready) {
    ratioOut.textContent = "–";
    verdict.textContent = "Enter two colours to measure them.";
    delete verdict.dataset["pass"];
    preview.style.removeProperty("color");
    preview.style.removeProperty("background-color");
    showRules(RULES);
    suggested = null;
    fix.hidden = true;
    return;
  }
  const result = contrast(fg, bg);
  preview.style.color = fg.hex;
  preview.style.backgroundColor = bg.hex;
  ratioOut.textContent = formatRatio(result.ratio);
  const body = result.checks[0];
  verdict.textContent = body?.pass ? "Passes AA for body text." : "Fails AA for body text.";
  verdict.dataset["pass"] = String(body?.pass ?? false);
  showRules(result.checks);
  suggested = result.fix;
  fix.hidden = suggested === null;
  if (suggested !== null) {
    fixSwatch.style.backgroundColor = suggested.hex;
    fixText.textContent = `${suggested.hex} at ${formatRatio(ratio(suggested, bg))}`;
  }
}

fgText.addEventListener("input", update);
bgText.addEventListener("input", update);
fgPick.addEventListener("input", () => {
  fgText.value = fgPick.value;
  update();
});
bgPick.addEventListener("input", () => {
  bgText.value = bgPick.value;
  update();
});
useFix.addEventListener("click", () => {
  if (suggested === null) return;
  fgText.value = suggested.hex;
  update();
});
swap.addEventListener("click", () => {
  [fgText.value, bgText.value] = [bgText.value, fgText.value];
  update();
});
update();
