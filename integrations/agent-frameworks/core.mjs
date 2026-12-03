// Framework-agnostic Kestrova client for autonomous agents (used by the AgentKit, Solana Agent Kit and ElizaOS adapters).
//
// Payment safety: this module never holds keys and never signs. Paid calls happen ONLY when the agent developer
// passes BOTH an x402-capable `paymentFetch` (e.g. a fetch wrapped by their own x402 client and wallet) AND a
// `maxPaymentUsd` cap. Before paymentFetch is called, the server's 402 offer is checked: every offered rail must be
// Kestrova's published USDC recipient on Base or Solana and fit the cap. Otherwise nothing is paid.
export const DEFAULT_URL = "https://kestrova.dev";
export const VERSION = "0.2.0";
const UA = `kestrova-agent-tools/${VERSION}`;

// The only payment terms these adapters will let a paymentFetch pay (network -> USDC asset and Kestrova recipient).
export const PUBLISHED_TERMS = {
  "eip155:8453": { asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0xB40d2B1B0717dA534e4A98463546cA3E58206cA0" },
  "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp": { asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                                               payTo: "CWJdBXpfaARqqWA6XrDXsVGVcZMM8rMcQbSfLqFwNeqc" },
};

export const CHAINS = ["base", "ethereum", "bnb", "arbitrum", "optimism", "polygon"];
export const VERDICT_CHAINS = [...CHAINS, "solana"];
export const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
export const ANY_ADDRESS = /^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/;

export class KestrovaError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

function base(url) { return (url || DEFAULT_URL).replace(/\/+$/, ""); }

async function call(fetchImpl, url, path, body, tag) {
  const res = await fetchImpl(`${base(url)}${path}?src=${tag}`, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json", "user-agent": UA },
    body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { res, json, text };
}

function offerOf(res) {
  const h = res.headers.get("payment-required");
  if (!h) return null;
  try { return JSON.parse(Buffer.from(h, "base64").toString("utf8")); } catch { return null; }
}

/** True only for Kestrova's published USDC recipient on Base or Solana mainnet. */
export function isPublishedTerm(a) {
  const t = PUBLISHED_TERMS[a?.network];
  if (!t || a.scheme !== "exact") return false;
  const evm = String(a.network).startsWith("eip155:");
  const same = (x, y) => (evm ? String(x).toLowerCase() === y.toLowerCase() : String(x) === y);
  return same(a.asset, t.asset) && same(a.payTo, t.payTo);
}

function fail(json, text, status) {
  return new KestrovaError((json && (json.error || json.detail)) || text.slice(0, 200), status, json);
}

/** Free: Slither preview of a deployed EVM contract's verified source (severity counts, one example finding). */
export async function contractRiskPreview({ chain = "base", address }, { url, fetchImpl = fetch, tag = "agent" } = {}) {
  const { res, json, text } = await call(fetchImpl, url, "/preview/address", { chain, address }, tag);
  if (res.status === 200 && json) return json;
  throw fail(json, text, res.status);
}

/** Free: Slither preview of Solidity sources (severity counts + High/Medium detector names). */
export async function solidityPreview({ sources }, { url, fetchImpl = fetch, tag = "agent" } = {}) {
  const { res, json, text } = await call(fetchImpl, url, "/preview", { sources }, tag);
  if (res.status === 200 && json) return json;
  throw fail(json, text, res.status);
}

/**
 * Paid x402 call with pinned terms and a hard price cap. Returns {paid:false, ...} without paying when payment is
 * not configured, the offer is not Kestrova's published terms, or it exceeds the cap; {paid:true, result} on
 * success; never retries a payment.
 */
export async function paidCall(path, body, { url, fetchImpl = fetch, paymentFetch, maxPaymentUsd = 0, tag = "agent" } = {}) {
  const probe = await call(fetchImpl, url, path, body, tag);
  if (probe.res.status !== 402) {
    if (probe.res.ok) return { paid: false, result: probe.json };
    throw fail(probe.json, probe.text, probe.res.status);
  }
  const offer = offerOf(probe.res);
  const accepts = offer?.accepts || [];
  const amounts = accepts.map((a) => Number(a.amount)).filter((n) => Number.isFinite(n) && n > 0);
  if (!amounts.length || amounts.length !== accepts.length) throw new KestrovaError("402 without a readable payment offer", 402);
  const priceUsd = Math.max(...amounts) / 1e6;                       // every offered rail must fit the cap
  const terms = accepts.map((a) => ({ network: a.network, amount: a.amount, payTo: a.payTo, asset: a.asset }));
  if (!accepts.every(isPublishedTerm))
    return { paid: false, priceUsd, terms, message: "the payment offer is not Kestrova's published USDC terms on Base or Solana; not paid" };
  if (typeof paymentFetch !== "function")
    return { paid: false, priceUsd, terms, message: "payment not configured: pass an x402 paymentFetch (your own wallet) and maxPaymentUsd to enable this paid action" };
  if (!(priceUsd <= Number(maxPaymentUsd)))
    return { paid: false, priceUsd, terms, message: `price ${priceUsd} USD is above maxPaymentUsd ${maxPaymentUsd}; not paid` };
  const res = await paymentFetch(`${base(url)}${path}?src=${tag}`, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json", "user-agent": UA },
    body: JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  if (res.ok) return { paid: true, priceUsd, result: json };
  // Not charged on errors (the service only settles successful results); never retry a payment automatically.
  return { paid: false, priceUsd, status: res.status, error: (json && (json.error || json.status)) || text.slice(0, 200),
           doNotPayAgain: res.status === 202 || res.status === 409 || undefined,
           recovery: json && json.recovery ? `${base(url)}${String(json.recovery).replace(/^POST /, "")}` : undefined };
}

/** Paid (0.01 USDC): low/medium/high risk verdict for a deployed EVM contract or a Solana token mint / program. */
export function contractRiskVerdict({ chain = "base", address }, opts = {}) {
  return paidCall("/verdict/address", { chain, address }, opts);
}

/** Paid (0.25 USDC): every Slither finding with file and line for Solidity sources. */
export function solidityFindings({ sources }, opts = {}) {
  return paidCall("/scan/findings", { sources }, opts);
}

// Names used by the 0.1 adapters.
export const contractRiskCheck = contractRiskVerdict;
export const solidityHighlights = solidityFindings;

export const DESCRIPTIONS = {
  riskPreview: "FREE. Slither preview of a deployed EVM contract's verified source (Base, Ethereum, BNB, Arbitrum, "
    + "Optimism, Polygon): severity counts and one example finding. Kestrova; automated analysis, not an audit.",
  riskVerdict: "PAID (0.01 USDC via x402 on Base or Solana, only if payment is configured with a spending cap). "
    + "Call BEFORE buying a token, approving a spender, or calling or paying a contract: low/medium/high risk verdict "
    + "with up to 5 reasons. EVM chains: Slither patterns, upgradeable proxy, owner powers (mint, pause, blacklist, "
    + "fees), unverified source. Solana (token mint or program address): mint/freeze authority, Token-2022 permanent "
    + "delegate, transfer fee or hook, frozen-by-default accounts, program upgrade authority. On 'high', stop and ask "
    + "the user. 'low' does not mean safe: no honeypot, liquidity or rug-pull detection. Failed checks are not charged.",
  solidityPreview: "FREE. Slither preview of Solidity sources you wrote: severity counts and High/Medium detector "
    + "names. Include every imported file. Not an audit.",
  solidityFindings: "PAID (0.25 USDC via x402, only if payment is configured with a spending cap). Every Slither "
    + "finding with detector, severity, file and line for Solidity sources. Not an audit.",
};
