// Run only against an isolated demo deployment: creates a synthetic case.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
const origin = process.env.SMOKE_URL || "http://127.0.0.1:9300";
const token = process.env.STEMI_ACCESS_TOKEN;
assert.ok(token, "Smoke deployment must have a test access token");
assert.equal((await fetch(`${origin}/api/stemi`)).status, 401);
const login = await fetch(`${origin}/api/stemi`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: origin },
  body: JSON.stringify({ op: "login", token }),
});
assert.equal(login.status, 200);
const cookie = login.headers.get("set-cookie")?.split(";")[0];
assert.ok(cookie);
async function api(query = "", body) {
  const response = await fetch(`${origin}/api/stemi${query}`, {
    method: body ? "POST" : "GET",
    headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response;
}
assert.equal((await fetch(origin)).status, 200);
assert.equal((await fetch(`${origin}/tools/ekg.html`)).status, 200);
const html = await (await fetch(origin)).text();
const asset = html.match(/(?:src|href)="([^" ]*\/_next\/static\/[^" ]+)"/);
assert.ok(asset, "Page must reference compiled static assets");
assert.equal((await fetch(new URL(asset[1], origin))).status, 200);
if (process.argv[2] === "verify") {
  const id = readFileSync("smoke-case-id.txt", "utf8");
  const state = await (await api()).json();
  assert.ok(state.cases.some((c) => c.id === id && c.label === "Docker smoke"), "Case must survive container recreation");
} else {
  const state = await (await api("", { op: "new" })).json();
  const created = state.cases.find((c) => !c.vn);
  assert.ok(created);
  await api("", { op: "set", id: created.id, field: "label", value: "Docker smoke" });
  for (const action of ["xlsx", "docx", "pptx"]) {
    const response = await api(`?action=${action}&id=${created.id}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 2)], [80, 75], `${action} must be an Office ZIP file`);
  }
  writeFileSync("smoke-case-id.txt", created.id);
}
console.log("Docker smoke checks passed");
