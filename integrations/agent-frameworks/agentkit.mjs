// Coinbase AgentKit adapter (custom action provider). Usage:
//   import { customActionProvider } from "@coinbase/agentkit";
//   import { z } from "zod";
//   import { createKestrovaActionProvider } from "./agentkit.mjs";
//   const kestrova = createKestrovaActionProvider({ customActionProvider, z },
//       { paymentFetch /* optional: x402-wrapped fetch using YOUR wallet */, maxPaymentUsd: 0.01 /* optional cap */ });
//   const agentkit = await AgentKit.from({ walletProvider, actionProviders: [kestrova, ...] });
// Without paymentFetch + maxPaymentUsd the paid actions only report the price; nothing is ever paid.
import { ANY_ADDRESS, CHAINS, DESCRIPTIONS, EVM_ADDRESS, VERDICT_CHAINS, contractRiskPreview, contractRiskVerdict,
  solidityFindings, solidityPreview } from "./core.mjs";

export function createKestrovaActionProvider({ customActionProvider, z }, opts = {}) {
  const o = { ...opts, tag: "agentkit" };
  const evmTarget = z.object({
    chain: z.enum(CHAINS).default("base").describe("chain the contract is deployed on"),
    address: z.string().regex(EVM_ADDRESS).describe("contract address"),
  });
  const verdictTarget = z.object({
    chain: z.enum(VERDICT_CHAINS).default("base").describe("chain of the contract or token (solana for Solana tokens)"),
    address: z.string().regex(ANY_ADDRESS).describe("0x contract address, or a Solana token mint or program address"),
  });
  const sources = z.object({ sources: z.record(z.string(), z.string()).describe("map of file name (*.sol) to Solidity source, including imports") });
  const asText = (v) => JSON.stringify(v);
  return customActionProvider([
    { name: "kestrova_contract_risk_preview", description: DESCRIPTIONS.riskPreview, schema: evmTarget,
      invoke: async (args) => asText(await contractRiskPreview(args, o)) },
    { name: "kestrova_contract_risk_verdict", description: DESCRIPTIONS.riskVerdict, schema: verdictTarget,
      invoke: async (args) => asText(await contractRiskVerdict(args, o)) },
    { name: "kestrova_solidity_preview", description: DESCRIPTIONS.solidityPreview, schema: sources,
      invoke: async (args) => asText(await solidityPreview(args, o)) },
    { name: "kestrova_solidity_findings", description: DESCRIPTIONS.solidityFindings, schema: sources,
      invoke: async (args) => asText(await solidityFindings(args, o)) },
  ]);
}
