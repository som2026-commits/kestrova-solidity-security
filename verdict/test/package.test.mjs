// Package surface: every export path loads, the verdict never pays without a cap, and only published terms are paid.
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import * as root from "../index.mjs";
import { createKestrovaElizaPlugin } from "../elizaos.mjs";

const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

test("exports", () => {
  for (const k of ["contractRiskVerdict", "contractRiskPreview", "solidityPreview", "solidityFindings", "paidCall",
                   "createKestrovaActionProvider", "createKestrovaElizaPlugin", "createKestrovaPlugin", "targetFrom"])
    assert.equal(typeof root[k], "function", k);
  assert.equal(root.DEFAULT_URL, "https://kestrova.dev");
  assert.ok(root.VERDICT_CHAINS.includes("solana"));
});

test("verdict: price shown, cap enforced, published terms only, paid once", async () => {
  const sol = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
  let payTo = root.PUBLISHED_TERMS[sol].payTo;
  const srv = http.createServer((req, res) => {
    if (!req.headers["payment-signature"]) {
      const offer = { x402Version: 2, accepts: [{ scheme: "exact", network: sol, amount: "10000", payTo,
                                                   asset: root.PUBLISHED_TERMS[sol].asset }] };
      res.writeHead(402, { "payment-required": Buffer.from(JSON.stringify(offer)).toString("base64") }); res.end("{}"); return;
    }
    res.writeHead(200); res.end(JSON.stringify({ verdict: "low", reasons: ["ok"], tier: "verdict" }));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const n = { paid: 0 };
  const paymentFetch = (u, init) => { n.paid++; return fetch(u, { ...init, headers: { ...init.headers, "payment-signature": "x" } }); };
  try {
    let r = await root.contractRiskVerdict({ chain: "solana", address: MINT }, { url });
    assert.equal(r.paid, false); assert.equal(r.priceUsd, 0.01);
    r = await root.contractRiskVerdict({ chain: "solana", address: MINT }, { url, paymentFetch, maxPaymentUsd: 0.009 });
    assert.equal(r.paid, false); assert.equal(n.paid, 0);
    r = await root.contractRiskVerdict({ chain: "solana", address: MINT }, { url, paymentFetch, maxPaymentUsd: 0.01 });
    assert.equal(r.paid, true); assert.equal(r.result.verdict, "low"); assert.equal(n.paid, 1);
    payTo = "Someone1else1111111111111111111111111111111";
    r = await root.contractRiskVerdict({ chain: "solana", address: MINT }, { url, paymentFetch, maxPaymentUsd: 1 });
    assert.equal(r.paid, false); assert.equal(n.paid, 1);
    const said = [];
    payTo = root.PUBLISHED_TERMS[sol].payTo;
    const a = createKestrovaElizaPlugin({ url, paymentFetch, maxPaymentUsd: 0.01 }).actions[0];
    const out = await a.handler({}, { content: { text: `check ${MINT}` } }, undefined, {}, async (c) => { said.push(c.text); return []; });
    assert.equal(out.success, true); assert.match(said[0], /LOW/); assert.match(said[0], /does not mean safe/);
  } finally { await new Promise((r) => srv.close(r)); }
});
