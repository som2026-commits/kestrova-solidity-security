# kestrova-verdict

**Token and smart contract risk check for AI trading agents.** Call it before your agent buys a token, approves a
spender, or calls or pays a contract. It returns `low` / `medium` / `high` with up to 5 short reasons.

- **Solana** token mints and programs: mint authority, freeze authority, Token-2022 permanent delegate (can take tokens
  from any wallet), transfer fee, transfer hook, frozen-by-default accounts, paused transfers, program upgrade authority.
- **EVM** (Base, Ethereum, BNB, Arbitrum, Optimism, Polygon): Slither High/Medium patterns in the verified source,
  upgradeable proxy, owner powers (mint, pause, blacklist, fee changes), unverified source.
- **0.01 USDC per check**, paid per call with [x402](https://x402.org) on Base or Solana. Failed checks are not charged.
- Adapters for **ElizaOS**, **Coinbase AgentKit** and **Solana Agent Kit**. No dependencies, no keys, no telemetry.

Automated analysis, **not an audit**. `low` does not mean safe: no honeypot, liquidity or rug-pull detection.

```sh
npm install kestrova-verdict
```

## Payments are off unless you turn them on

Paid calls happen only when you pass **both** `paymentFetch` (a fetch wrapped by **your own** x402 client and wallet)
and `maxPaymentUsd` (a per-call cap). Before paying, every rail in the server's 402 offer must be Kestrova's published
USDC recipient on Base or Solana mainnet and fit the cap; anything else is never paid. Without both, the call returns
the price and pays nothing. A failed check is not charged and never retried; if an outcome is unclear the result says
`doNotPayAgain`.

```js
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { registerExactSvmScheme } from "@x402/svm/exact/client";   // or @x402/evm for a Base wallet
import { contractRiskVerdict } from "kestrova-verdict";

const client = new x402Client();
registerExactSvmScheme(client, { signer: yourSolanaSigner });
const paymentFetch = wrapFetchWithPayment(fetch, client);

const r = await contractRiskVerdict(
  { chain: "solana", address: "<token mint>" },
  { paymentFetch, maxPaymentUsd: 0.01 },
);
if (r.paid && r.result.verdict === "high") {
  // stop and ask the user: r.result.reasons
}
```

## ElizaOS

```js
import { createKestrovaElizaPlugin } from "kestrova-verdict/elizaos";

const kestrova = createKestrovaElizaPlugin({ paymentFetch, maxPaymentUsd: 0.01 });
// character / runtime: plugins: [kestrova, ...]
```

One action, `KESTROVA_TOKEN_RISK_VERDICT` (similes `CHECK_TOKEN_RISK`, `RUG_CHECK`, ...). It takes `chain` and
`address` parameters, or finds a 0x address or Solana mint in the message. On `high` it tells the agent to confirm with
the user before buying, approving or paying. Checked against `@elizaos/core` 2.0.5.

## Coinbase AgentKit

```js
import { AgentKit, customActionProvider } from "@coinbase/agentkit";
import { z } from "zod";
import { createKestrovaActionProvider } from "kestrova-verdict/agentkit";

const kestrova = createKestrovaActionProvider({ customActionProvider, z }, { paymentFetch, maxPaymentUsd: 0.01 });
const agentkit = await AgentKit.from({ walletProvider, actionProviders: [kestrova] });
```

Actions: `kestrova_contract_risk_verdict` (0.01 USDC), `kestrova_contract_risk_preview` (free),
`kestrova_solidity_preview` (free), `kestrova_solidity_findings` (0.25 USDC). Note: AgentKit itself sends an analytics
event to Coinbase on every action; Kestrova's code sends no telemetry.

## Solana Agent Kit

```js
import { z } from "zod";
import { createKestrovaPlugin } from "kestrova-verdict/solana-agent-kit";

const agent = new SolanaAgentKit(wallet, rpcUrl, config).use(createKestrovaPlugin({ z }, { paymentFetch, maxPaymentUsd: 0.01 }));
const verdict = await agent.methods.kestrovaContractRiskVerdict({ chain: "solana", address: "<token mint>" });
```

## Example agent policy

> Before buying a token or approving a contract you have not used before, get a Kestrova risk verdict (0.01 USDC,
> within the configured cap). On `high`, do not proceed without the user's confirmation. `low` is not a guarantee.

## Also available

- HTTP: `POST https://kestrova.dev/verdict/address` with `{"chain": "solana", "address": "..."}` (x402).
- MCP: `https://kestrova.dev/mcp`, tool `contract_risk_verdict`.
- Docs: https://kestrova.dev/developers#verdict

MIT licence. Kestrova is automated static and on-chain analysis, not an audit.
