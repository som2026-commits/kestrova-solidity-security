// ElizaOS plugin (Plugin / Action interfaces of @elizaos/core 2.x). Usage:
//   import { createKestrovaElizaPlugin } from "./elizaos.mjs";
//   const kestrova = createKestrovaElizaPlugin({
//     paymentFetch,          // optional: x402-wrapped fetch using YOUR wallet (Base or Solana USDC)
//     maxPaymentUsd: 0.01,   // optional per-call cap; without both, the verdict action only reports the price
//   });
//   // character / runtime: plugins: [kestrova, ...]
// The action reads `chain` and `address` from the extracted parameters, or finds an address in the message text.
// Kestrova code holds no keys, never signs and sends no telemetry.
import { ANY_ADDRESS, DESCRIPTIONS, VERDICT_CHAINS, contractRiskVerdict } from "./core.mjs";

const EVM_IN_TEXT = /\b0x[0-9a-fA-F]{40}\b/;
const B58_IN_TEXT = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/;

/** Chain and address from the action parameters, else from the message text (a 0x address defaults to base). */
export function targetFrom(text, params = {}) {
  let address = typeof params.address === "string" ? params.address.trim() : "";
  let chain = typeof params.chain === "string" ? params.chain.trim().toLowerCase() : "";
  if (!address) {
    const t = String(text || "");
    const evm = t.match(EVM_IN_TEXT);
    const sol = evm ? null : t.match(B58_IN_TEXT);
    address = evm ? evm[0] : sol ? sol[0] : "";
    if (!chain) {
      const named = VERDICT_CHAINS.find((c) => new RegExp(`\\b${c}\\b`, "i").test(t));
      chain = named || (sol ? "solana" : "base");
    }
  }
  if (!chain) chain = address.startsWith("0x") ? "base" : "solana";
  if (!ANY_ADDRESS.test(address) || !VERDICT_CHAINS.includes(chain)) return null;
  if ((chain === "solana") === address.startsWith("0x")) return null;
  return { chain, address };
}

function summary(target, r) {
  if (r.paid && r.result?.verdict) {
    const reasons = (r.result.reasons || []).map((x) => `- ${x}`).join("\n");
    const stop = r.result.verdict === "high" ? "\nHigh risk: confirm with the user before buying, approving or paying." : "";
    return `Kestrova risk verdict for ${target.address} on ${target.chain}: ${r.result.verdict.toUpperCase()} `
      + `(${r.priceUsd} USDC).\n${reasons}${stop}\n'low' does not mean safe; not an audit.`;
  }
  return `Kestrova risk verdict not bought: ${r.message || r.error || "unknown reason"}`
    + (r.doNotPayAgain ? " A payment may have been made: do not pay again." : "");
}

export function createKestrovaElizaPlugin(opts = {}) {
  const o = { ...opts, tag: "elizaos" };
  const verdictAction = {
    name: "KESTROVA_TOKEN_RISK_VERDICT",
    similes: ["CHECK_TOKEN_RISK", "CONTRACT_RISK_VERDICT", "IS_TOKEN_SAFE", "CHECK_CONTRACT_BEFORE_BUY", "RUG_CHECK"],
    description: DESCRIPTIONS.riskVerdict,
    parameters: [
      { name: "chain", description: "Chain of the contract or token: base (default for 0x), ethereum, bnb, arbitrum, "
          + "optimism, polygon or solana", required: false,
        schema: { type: "string", enum: VERDICT_CHAINS, default: "base" } },
      { name: "address", description: "0x contract address, or a Solana token mint or program address", required: true,
        schema: { type: "string" } },
    ],
    validate: async () => true,      // the handler explains what is missing; it never pays without a configured cap
    handler: async (_runtime, message, _state, options, callback) => {
      const target = targetFrom(message?.content?.text, options?.parameters || {});
      if (!target) {
        const text = "Kestrova needs a contract or token address (0x... on an EVM chain, or a Solana mint) to check.";
        if (callback) await callback({ text, actions: ["KESTROVA_TOKEN_RISK_VERDICT"] });
        return { success: false, text, error: "missing or invalid address" };
      }
      try {
        const r = await contractRiskVerdict(target, o);
        const text = summary(target, r);
        if (callback) await callback({ text, actions: ["KESTROVA_TOKEN_RISK_VERDICT"] });
        return { success: Boolean(r.paid), text, values: { kestrovaVerdict: r.result?.verdict ?? null },
                 data: { ...r, target } };
      } catch (e) {
        const text = `Kestrova verdict failed (not charged): ${e.message}`;
        if (callback) await callback({ text, actions: ["KESTROVA_TOKEN_RISK_VERDICT"] });
        return { success: false, text, error: e.message };
      }
    },
    examples: [[
      { name: "{{user}}", content: { text: "Before you buy, check token EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v on solana" } },
      { name: "{{agent}}", content: { text: "Checking the token's risk with Kestrova first.", actions: ["KESTROVA_TOKEN_RISK_VERDICT"] } },
    ], [
      { name: "{{user}}", content: { text: "Is 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 on base risky to approve?" } },
      { name: "{{agent}}", content: { text: "Let me get a risk verdict before approving.", actions: ["KESTROVA_TOKEN_RISK_VERDICT"] } },
    ]],
  };
  return {
    name: "kestrova",
    description: "Kestrova contract and token risk verdict (0.01 USDC via x402, Base or Solana) before an agent buys a "
      + "token, approves a spender or pays a contract. Not an audit.",
    actions: [verdictAction],
  };
}
