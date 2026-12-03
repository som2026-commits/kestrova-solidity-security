# Kestrova for autonomous agents: Coinbase AgentKit, ElizaOS and Solana Agent Kit

These are drop-in actions for agents that buy tokens, approve spenders or call contracts. They use each framework's
public extension API and are **not official integrations** of Coinbase, elizaOS or SendAI. Automated analysis,
**not an audit**. Service: `https://kestrova.dev` (all actions below are live).

The code lives in the [`kestrova-verdict`](../../verdict/README.md) package (`verdict/`); the files here re-export it.

| Action | Cost | Use it |
|---|---|---|
| `kestrova_contract_risk_verdict` | **0.01 USDC** (x402, Base or Solana) | Before buying a token, approving a spender, or calling or paying a contract: `low` / `medium` / `high` with up to 5 reasons. EVM chains: Slither patterns in the verified source, upgradeable proxy, owner powers (mint, pause, blacklist, fees), unverified source. **Solana** token mints and programs: mint/freeze authority, Token-2022 permanent delegate, transfer fee or hook, frozen-by-default accounts, program upgrade authority. Failed checks are not charged |
| `kestrova_contract_risk_preview` | Free (rate-limited) | Slither preview of a deployed EVM contract's verified source: severity counts and one example finding |
| `kestrova_solidity_preview` | Free | Severity counts and High/Medium detector names for Solidity the agent wrote |
| `kestrova_solidity_findings` | **0.25 USDC** (x402) | Every finding with file and line for Solidity the agent wrote |

Chains: base, ethereum, bnb, arbitrum, optimism, polygon; the verdict also takes `solana`. `low` does not mean safe:
no honeypot, liquidity or rug-pull detection.

## Payments are off unless you turn them on

- Paid actions only pay when you pass **both** of these:
  - `paymentFetch`: a `fetch` wrapped by **your own** x402 client and wallet;
  - `maxPaymentUsd`: a spending cap.
- Before paying, the server's 402 offer is checked: **every** offered rail must be Kestrova's published USDC recipient
  on Base or Solana mainnet and fit the cap. Anything else is never paid.
- Without both, the action returns the price and how to enable payment. **Nothing is paid.**
- A failed paid call (for example an unverified contract or the service being unavailable) isn't charged and is never
  retried automatically. If an outcome is unclear, it returns the recovery endpoint instead.
- These modules never hold keys and never sign.

## Coinbase AgentKit

```js
import { AgentKit, customActionProvider } from "@coinbase/agentkit";
import { z } from "zod";
import { createKestrovaActionProvider } from "./integrations/agent-frameworks/agentkit.mjs";

const kestrova = createKestrovaActionProvider({ customActionProvider, z }, {
  // optional, to allow the paid actions:
  // paymentFetch: wrapFetchWithPayment(fetch, yourWalletAccount),   // your x402 client
  // maxPaymentUsd: 0.01,
});
const agentkit = await AgentKit.from({ walletProvider, actionProviders: [kestrova /*, ...*/] });
```

This was tested with `@coinbase/agentkit` 0.10.4 and zod 3: four actions register, the schemas validate, and the
actions run.

**Note:** AgentKit itself sends an analytics event to Coinbase on every action invocation. That is AgentKit's
behaviour; Kestrova's code sends no telemetry.

## Solana Agent Kit

```js
import { SolanaAgentKit } from "solana-agent-kit";
import { z } from "zod";
import { createKestrovaPlugin } from "./integrations/agent-frameworks/solana-agent-kit.mjs";

const agent = new SolanaAgentKit(wallet, rpcUrl, config).use(createKestrovaPlugin({ z }, {
  // paymentFetch, maxPaymentUsd: 0.01   // optional; pays in USDC through your own x402 client
}));
const verdict = await agent.methods.kestrovaContractRiskVerdict({ chain: "solana", address: "<token mint>" });
```

The plugin follows the `Plugin` and `Action` interfaces of `solana-agent-kit` 2.0.10 (`name`, `methods`, `actions`
with `similes`/`examples`/`schema`/`handler`, `initialize`).

## ElizaOS

```js
import { createKestrovaElizaPlugin } from "./integrations/agent-frameworks/elizaos.mjs";

const kestrova = createKestrovaElizaPlugin({
  // optional, to allow the paid verdict:
  // paymentFetch: wrapFetchWithPayment(fetch, yourX402Client),   // your wallet, Base or Solana USDC
  // maxPaymentUsd: 0.01,
});
// character / runtime: plugins: [kestrova, ...]
```

One action, `KESTROVA_TOKEN_RISK_VERDICT` (similes `CHECK_TOKEN_RISK`, `RUG_CHECK`, ...). It takes `chain` and
`address` parameters, or finds a 0x address or Solana mint in the message. On `high` it tells the agent to confirm with
the user before buying, approving or paying. Type-checked against `@elizaos/core` 2.0.5 (`Plugin` / `Action`).

## Example agent policy

> Before buying a token or approving a contract you have not used before, call `kestrova_contract_risk_verdict`
> (0.01 USDC, within the configured cap). On `high`, do not proceed without the user's confirmation. `low` is not a
> guarantee.
