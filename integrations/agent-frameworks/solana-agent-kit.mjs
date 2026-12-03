// Solana Agent Kit plugin. Usage:
//   import { z } from "zod";
//   import { createKestrovaPlugin } from "./solana-agent-kit.mjs";
//   const agent = new SolanaAgentKit(wallet, rpcUrl, config).use(createKestrovaPlugin({ z },
//       { paymentFetch /* optional: x402-wrapped fetch using YOUR Solana wallet */, maxPaymentUsd: 0.01 }));
//   await agent.methods.kestrovaContractRiskVerdict({ chain: "solana", address: "<token mint>" });
// Without paymentFetch + maxPaymentUsd the paid actions only report the price; nothing is ever paid.
import { ANY_ADDRESS, CHAINS, DESCRIPTIONS, EVM_ADDRESS, VERDICT_CHAINS, contractRiskPreview, contractRiskVerdict,
  solidityFindings, solidityPreview } from "./core.mjs";

export function createKestrovaPlugin({ z }, opts = {}) {
  const o = { ...opts, tag: "solana-agent-kit" };
  const evmTarget = z.object({ chain: z.enum(CHAINS), address: z.string().regex(EVM_ADDRESS) });
  const verdictTarget = z.object({ chain: z.enum(VERDICT_CHAINS), address: z.string().regex(ANY_ADDRESS) });
  const sources = z.object({ sources: z.record(z.string(), z.string()) });
  const methods = {
    kestrovaContractRiskPreview: (input) => contractRiskPreview(evmTarget.parse(input), o),
    kestrovaContractRiskVerdict: (input) => contractRiskVerdict(verdictTarget.parse(input), o),
    kestrovaSolidityPreview: (input) => solidityPreview(sources.parse(input), o),
    kestrovaSolidityFindings: (input) => solidityFindings(sources.parse(input), o),
  };
  const evmExample = { chain: "base", address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" };
  const solExample = { chain: "solana", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" };
  const action = (name, description, schema, method, similes, input, output) => ({
    name, similes, description, schema,
    examples: [[{ input, output, explanation: description.split(".")[0] }]],
    handler: async (_agent, inp) => {
      try { return { status: "success", result: await methods[method](inp) }; }
      catch (e) { return { status: "error", message: e.message }; }
    },
  });
  return {
    name: "kestrova",
    methods,
    actions: [
      action("KESTROVA_CONTRACT_RISK_PREVIEW", DESCRIPTIONS.riskPreview, evmTarget, "kestrovaContractRiskPreview",
             ["scan deployed contract", "contract vulnerabilities"], evmExample, { counts: { Low: 9 } }),
      action("KESTROVA_CONTRACT_RISK_VERDICT", DESCRIPTIONS.riskVerdict, verdictTarget, "kestrovaContractRiskVerdict",
             ["check token before buying", "is this token risky", "token risk", "contract risk verdict",
              "can the dev mint or freeze"], solExample,
             { paid: true, result: { verdict: "medium", reasons: ["Mint authority is still set: the issuer can create more tokens."] } }),
      action("KESTROVA_SOLIDITY_PREVIEW", DESCRIPTIONS.solidityPreview, sources, "kestrovaSolidityPreview",
             ["scan my solidity", "check contract source"], { sources: { "A.sol": "pragma solidity ^0.8.20; contract A {}" } },
             { counts: { Informational: 1 }, detectors: [] }),
      action("KESTROVA_SOLIDITY_FINDINGS", DESCRIPTIONS.solidityFindings, sources, "kestrovaSolidityFindings",
             ["solidity findings with lines"], { sources: { "A.sol": "pragma solidity ^0.8.20; contract A {}" } },
             { paid: true, result: { findings: [] } }),
    ],
    initialize() { /* no state, no keys */ },
  };
}
