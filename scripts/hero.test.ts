import { expect, test } from "bun:test";
import { heroSvg } from "./hero.ts";

test("quotes and markup in the ask or the output cannot break the SVG", () => {
  const svg = heroSvg(`Is "brand blue" <b>readable</b> & 'fine'?`, "node bin/x.ts '#777'", "ratio 4.48:1 <fail>\n");
  expect(svg).toContain('aria-label="Is &quot;brand blue&quot; &lt;b&gt;readable&lt;/b&gt; &amp; &apos;fine&apos;?');
  const withoutEntities = svg.replace(/&(amp|lt|gt|quot|apos);/g, "");
  expect(withoutEntities).not.toContain("<b>");
  expect(withoutEntities).not.toContain("<fail>");
  for (const attr of svg.matchAll(/\s[\w-]+="([^"]*)"/g)) expect(attr[1]).not.toContain("<");
});
