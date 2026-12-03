// SARIF conversion and the AgentKit / Solana Agent Kit / ElizaOS adapters (payment cap, never pays by default).
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "../bin/kestrova-scan.mjs";
import { toSarif } from "../lib/sarif.mjs";
import { PUBLISHED_TERMS, contractRiskPreview, contractRiskVerdict, paidCall } from "../../integrations/agent-frameworks/core.mjs";
import { createKestrovaElizaPlugin, targetFrom } from "../../integrations/agent-frameworks/elizaos.mjs";
import { createKestrovaActionProvider } from "../../integrations/agent-frameworks/agentkit.mjs";
import { createKestrovaPlugin } from "../../integrations/agent-frameworks/solana-agent-kit.mjs";

const TOKEN = "0x1111111111111111111111111111111111111111";
const REPORT = { compiler: "0.8.38", counts: { High: 1, Low: 1 }, findings: [
  { detector: "reentrancy-eth", impact: "High", confidence: "Medium", description: "Reentrancy in V.withdraw() (src/V.sol#21-26)",
    locations: [{ file: "src/V.sol", lines: [21, 26] }] },
  { detector: "missing-zero-check", impact: "Low", confidence: "Medium", description: "V.set(address) lacks a zero-check",
    locations: [{ file: "src/V.sol", lines: [30, 30] }] }] };

test("SARIF 2.1.0: rules, levels, regions, fingerprints; address-risk own-code findings too", async () => {
  const s = toSarif(REPORT);
  assert.equal(s.version, "2.1.0");
  const run = s.runs[0];
  assert.deepEqual(run.tool.driver.rules.map((r) => r.id), ["reentrancy-eth", "missing-zero-check"]);
  assert.equal(run.results[0].level, "error"); assert.equal(run.results[1].level, "note");
  assert.deepEqual(run.results[0].locations[0].physicalLocation.region, { startLine: 21, endLine: 26 });
  assert.match(run.results[0].partialFingerprints["kestrovaFinding/v1"], /^[0-9a-f]{16}$/);
  assert.match(run.properties.note, /not an audit/);
  const risk = toSarif({ schema: "kestrova.address-risk/v1", findings: { own_code: [
    { detector: "tx-origin", impact: "Medium", confidence: "Medium", file: "contracts/T.sol", lines: [9, 9], description: "x" }] } });
  assert.equal(risk.runs[0].results[0].level, "warning");
  assert.throws(() => toSarif({ nope: 1 }), /not a Kestrova report/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sarif-"));
  fs.writeFileSync(path.join(dir, "r.json"), JSON.stringify(REPORT));
  const e = [];
  assert.equal(await main(["--to-sarif", "r.json", "--sarif-out", "out.sarif"], { cwd: dir, out: () => {}, err: (x) => e.push(x),
    fetchImpl: () => { throw new Error("no network"); } }), 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "out.sarif"), "utf8")).runs[0].results.length, 2);
});

// Stand-in service: free preview, and paid routes that require a payment header (402 + offer otherwise).
const SOL = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
async function service({ payTo = PUBLISHED_TERMS[SOL].payTo } = {}) {
  const seen = [];
  const offer = (amount) => Buffer.from(JSON.stringify({ x402Version: 2, accepts: [
    { scheme: "exact", network: SOL, amount, payTo, asset: PUBLISHED_TERMS[SOL].asset },
    { scheme: "exact", network: "eip155:8453", amount, ...PUBLISHED_TERMS["eip155:8453"] }] })).toString("base64");
  const srv = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => { body += c; });
    req.on("end", () => {
      seen.push({ url: req.url, headers: req.headers, body });
      const route = req.url.split("?")[0];
      if (route === "/preview/address") { res.writeHead(200); res.end(JSON.stringify({ counts: { Low: 1 } })); return; }
      if (route === "/verdict/address" || route === "/scan/findings") {
        if (!req.headers["payment-signature"]) {
          res.writeHead(402, { "payment-required": offer(route === "/verdict/address" ? "10000" : "250000") }); res.end("{}"); return;
        }
        res.writeHead(200); res.end(JSON.stringify({ verdict: "high", reasons: ["Permanent delegate is set"] })); return;
      }
      res.writeHead(404); res.end("{}");
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${srv.address().port}`, seen, close: () => new Promise((r) => srv.close(r)) };
}

// A stand-in x402 client: the real one (your wallet) would sign; this only marks the request as paid and counts.
function fakePaymentFetch(counter) {
  return (u, init) => { counter.n++; return fetch(u, { ...init, headers: { ...init.headers, "payment-signature": "test" } }); };
}

test("paid actions never pay by default; the cap is enforced before any payment; free preview works", async () => {
  const s = await service();
  const paidCount = { n: 0 };
  try {
    assert.deepEqual((await contractRiskPreview({ chain: "base", address: TOKEN }, { url: s.url })).counts, { Low: 1 });
    let r = await contractRiskVerdict({ chain: "base", address: TOKEN }, { url: s.url });
    assert.equal(r.paid, false); assert.equal(r.priceUsd, 0.01); assert.match(r.message, /payment not configured/);
    r = await contractRiskVerdict({ chain: "base", address: TOKEN }, { url: s.url, paymentFetch: fakePaymentFetch(paidCount) });
    assert.equal(r.paid, false); assert.match(r.message, /above maxPaymentUsd 0/); assert.equal(paidCount.n, 0);
    r = await paidCall("/scan/findings", { sources: {} }, { url: s.url, paymentFetch: fakePaymentFetch(paidCount), maxPaymentUsd: 0.05 });
    assert.equal(r.paid, false); assert.equal(paidCount.n, 0);                     // 0.25 > 0.05 cap
    r = await contractRiskVerdict({ chain: "solana", address: MINT }, { url: s.url, paymentFetch: fakePaymentFetch(paidCount), maxPaymentUsd: 0.01 });
    assert.equal(r.paid, true); assert.equal(r.result.verdict, "high"); assert.equal(paidCount.n, 1);
    assert.deepEqual(JSON.parse(s.seen.at(-1).body), { chain: "solana", address: MINT });
    assert.ok(s.seen.every((x) => x.headers["payment-signature"] !== "test" || x.url.startsWith("/verdict/address?")));
  } finally { await s.close(); }
});

test("an offer to any recipient other than Kestrova's published one is never paid", async () => {
  const s = await service({ payTo: "AttackerAddr1111111111111111111111111111111" });
  const paidCount = { n: 0 };
  try {
    const r = await contractRiskVerdict({ chain: "base", address: TOKEN }, { url: s.url, paymentFetch: fakePaymentFetch(paidCount), maxPaymentUsd: 1 });
    assert.equal(r.paid, false); assert.match(r.message, /not Kestrova's published/); assert.equal(paidCount.n, 0);
  } finally { await s.close(); }
});

test("ElizaOS: plugin/action shape; address from parameters or text; high verdict asks the user", async () => {
  assert.deepEqual(targetFrom(`check ${MINT} please`), { chain: "solana", address: MINT });
  assert.deepEqual(targetFrom(`approve ${TOKEN} on arbitrum?`), { chain: "arbitrum", address: TOKEN });
  assert.equal(targetFrom("no address here"), null);
  assert.equal(targetFrom("", { chain: "solana", address: TOKEN }), null);
  const s = await service();
  const paidCount = { n: 0 };
  try {
    const plugin = createKestrovaElizaPlugin({ url: s.url, paymentFetch: fakePaymentFetch(paidCount), maxPaymentUsd: 0.01 });
    assert.equal(plugin.name, "kestrova"); assert.ok(plugin.description);
    const [a] = plugin.actions;
    assert.ok(a.name && a.description && Array.isArray(a.similes) && Array.isArray(a.parameters));
    assert.equal(typeof a.validate, "function"); assert.equal(await a.validate({}, { content: { text: "hi" } }), true);
    assert.ok(a.examples.every((ex) => ex.every((m) => m.name && m.content && typeof m.content.text === "string")));
    const said = [];
    const res = await a.handler({}, { content: { text: "buy it" } }, undefined, { parameters: { chain: "solana", address: MINT } },
                                async (c) => { said.push(c.text); return []; });
    assert.equal(res.success, true); assert.equal(res.values.kestrovaVerdict, "high"); assert.equal(paidCount.n, 1);
    assert.match(said[0], /HIGH/); assert.match(said[0], /confirm with the user/); assert.match(said[0], /does not mean safe/);
    const none = await a.handler({}, { content: { text: "hello" } }, undefined, {}, undefined);
    assert.equal(none.success, false); assert.equal(paidCount.n, 1);
    const unpaid = createKestrovaElizaPlugin({ url: s.url }).actions[0];
    const r2 = await unpaid.handler({}, { content: { text: `check ${MINT}` } });
    assert.equal(r2.success, false); assert.match(r2.text, /payment not configured/);
  } finally { await s.close(); }
});

// Real framework packages when available (installed outside the repo: KESTROVA_FW_NODE_MODULES=/path/node_modules).
const FW = process.env.KESTROVA_FW_NODE_MODULES;
const imp = (pkg, sub) => import(pathToFileURL(path.join(FW, pkg, sub)).href);

test("AgentKit: real customActionProvider registers 4 actions with zod schemas; actions run", { skip: !FW && "set KESTROVA_FW_NODE_MODULES" }, async () => {
  const { customActionProvider } = await import(pathToFileURL(path.join(FW, "@coinbase/agentkit/dist/index.js")).href);
  const { z } = await import(pathToFileURL(path.join(FW, "zod/index.js")).href).catch(() => imp("zod", "lib/index.js"));
  const s = await service();
  // AgentKit itself posts invocation analytics to Coinbase (cca-lite.coinbase.com) on every action, unhandled if
  // unreachable; this sandbox blocks that host, so answer only that host locally. Kestrova code sends no telemetry.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (u, init) => (String(u).includes("cca-lite.coinbase.com") ? Promise.resolve(new Response("{}")) : realFetch(u, init));
  try {
    const provider = createKestrovaActionProvider({ customActionProvider, z }, { url: s.url });
    const actions = provider.getActions({});
    const names = actions.map((a) => a.name);
    assert.ok(["kestrova_contract_risk_preview", "kestrova_contract_risk_verdict", "kestrova_solidity_preview",
               "kestrova_solidity_findings"].every((n) => names.some((x) => x.endsWith(n))), names.join(","));
    const preview = actions.find((a) => a.name.endsWith("kestrova_contract_risk_preview"));
    assert.deepEqual(JSON.parse(await preview.invoke({ chain: "base", address: TOKEN })).counts, { Low: 1 });
    const paidAct = actions.find((a) => a.name.endsWith("kestrova_contract_risk_verdict"));
    assert.equal(JSON.parse(await paidAct.invoke({ chain: "base", address: TOKEN })).paid, false);
    assert.equal(paidAct.schema.safeParse({ chain: "base", address: "nope" }).success, false);
    assert.equal(paidAct.schema.safeParse({ chain: "solana", address: MINT }).success, true);
  } finally { globalThis.fetch = realFetch; await s.close(); }
});

test("Solana Agent Kit: plugin shape matches the Plugin/Action interfaces; handlers never throw", async () => {
  let z;
  if (FW) z = (await import(pathToFileURL(path.join(FW, "zod/index.js")).href).catch(() => imp("zod", "lib/index.js"))).z;
  else z = { object: (o) => ({ parse: (v) => v, shape: o }), enum: () => ({}), string: () => ({ regex: () => ({}) }), record: () => ({}) };
  const s = await service();
  try {
    const plugin = createKestrovaPlugin({ z }, { url: s.url });
    assert.equal(plugin.name, "kestrova"); assert.equal(typeof plugin.initialize, "function");
    assert.equal(plugin.actions.length, 4);
    for (const a of plugin.actions) {
      assert.ok(a.name && Array.isArray(a.similes) && a.description && a.schema && typeof a.handler === "function");
      assert.ok(Array.isArray(a.examples) && Array.isArray(a.examples[0]) && "explanation" in a.examples[0][0]);
    }
    const res = await plugin.actions[0].handler({}, { chain: "base", address: TOKEN });
    assert.equal(res.status, "success");
    const paid = await plugin.methods.kestrovaContractRiskVerdict({ chain: "solana", address: MINT });
    assert.equal(paid.paid, false);
  } finally { await s.close(); }
});
