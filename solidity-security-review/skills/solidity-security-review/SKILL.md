---
name: solidity-security-review
description: "Security review for Solidity smart contracts with Kestrova (Slither static analysis). Use whenever you write, generate, modify or refactor a Solidity (.sol) contract, prepare one for deployment (Foundry, Hardhat, Remix, scripts), or the user asks for a security review, audit, vulnerability check or \"is this contract safe\". Also use it before you or your agent approve, call or pay an already deployed contract: check it by address (Base, Ethereum, BNB Chain, Arbitrum, Optimism, Polygon). Runs a free preview first; every finding with file and line costs 0.03 USDC for a deployed contract or 0.25 USDC for source, and the full report with explanations, fixes, PDF and SARIF costs 1 USDC, via x402 (Base or Solana), bought only with the user's approval. Also recovers an already-paid report without paying again."
---

# Solidity Security Review (Kestrova)

Automated static analysis (Slither) that catches known vulnerability patterns before a contract is deployed.
It is a safety net, not an audit.

## When to run it
- You created a Solidity contract or made a non-trivial change (state, transfers, external calls, access control,
  upgrades, signatures, oracles).
- Before any deployment step, including testnet.
- The user asks for a security review, audit, vulnerability scan or "is it safe?".
- Before you approve, call or send funds to a deployed contract you did not write: check it by address (below).

Skip it for comment-only or formatting-only edits.

**Once per change set, not on every edit.**
- Suggest one check after a meaningful batch of Solidity changes, or before a commit or PR.
- Don't re-run when the contracts haven't changed since your last check in this session.
- With a shell available, prefer `kestrova-scan --changed` (or `--staged` before a commit). It previews only the
  changed contracts and their importers, compares them with the base branch (NEW / EXISTING / RESOLVED / UNKNOWN),
  and reuses cached results.
- Never call the paid scan just because a check ran.

## Connect (once)
Kestrova is a remote MCP server: Streamable HTTP, no API key, no account.

- URL: `https://kestrova-api.onrender.com/mcp`
- Tools:
  - `scan_solidity_preview` (free);
  - `scan_contract_address_preview` (free: a deployed contract by chain and address);
  - `scan_contract_address` (paid, 0.03 USDC: every finding of that contract with file and line, JSON);
  - `scan_solidity_findings` (paid, 0.25 USDC: every finding with file and line, JSON);
  - `scan_solidity_full` (paid, 1 USDC: the same plus an explanation and fix per finding, PDF and SARIF);
  - `payment_terms` (free).

If the `kestrova` tools are not available, set the server up. Per-agent commands are in [README](../../README.md). In
Claude Code:

```
claude mcp add --transport http kestrova https://kestrova-api.onrender.com/mcp
```

Without MCP, use plain HTTPS. The free preview needs no setup:

```
POST https://kestrova-api.onrender.com/preview
content-type: application/json

{"sources": {"src/Vault.sol": "<source>"}}
```

The first request after the service has been idle can take up to a minute.

## Check a deployed contract by address
Use this before you approve, call or pay a contract you did not write.

1. Call `scan_contract_address_preview` with `{"chain": "base", "address": "0x..."}`. Chains: `base`, `ethereum`,
   `bnb`, `arbitrum`, `optimism`, `polygon`. Over HTTP: `POST https://kestrova-api.onrender.com/preview/address`.
2. Kestrova reads the verified source (Sourcify or the chain's Etherscan explorer), follows a proxy to its current
   implementation and returns severity counts and a description of each High/Medium issue.
3. Unverified contracts have no source to scan: you get bytecode hints instead (likely mint, pause, blacklist, fee or
   upgrade powers). They are never charged.
4. Every finding with file and line is `scan_contract_address` (0.03 USDC), bought only with the user's approval, as in
   step 4 of the workflow below.
5. It is a code-pattern check, not a scam detector: it does not detect honeypots, hidden taxes or rug pulls. Say so.

## Workflow

1. **Collect sources.**
   - Build `{"sources": {"path/File.sol": "<source>", ...}}`.
   - Include the contract and every file it imports. Package imports stay exactly as written
     (`import "@openzeppelin/contracts/..."`, `"solady/..."`): put the package files under that same path, under
     `node_modules/` (npm layout), or under the Foundry folder (`lib/openzeppelin-contracts/contracts/...`,
     `lib/<name>/src/...`). Package files are reported separately as dependencies.
   - Projects that need `via_ir` ("Stack too deep") are compiled with via-IR automatically (`compiled_with: "via-ir"`).
   - In a Foundry/Hardhat project, `kestrova-scan <File.sol> --bundle out.json` (Kestrova CLI) builds exactly this map
     from local files: only the contract and its imports, with remappings resolved and no `.env` or configs. Use its
     `sources`.
   - Limits: free preview up to 15 KB / 10 files; paid full report up to 60 KB / 20 files. A `pragma solidity`
     line is required.
2. **Free preview.**
   - Call `scan_solidity_preview`, or `POST /preview`.
   - It returns severity counts, the names of High/Medium detectors, and one real example finding
     (`sample_finding`: detector, severity and, when there are several findings, its file, line, code and the
     reviewed fix), preferably from the project's own code; `more_findings` says how many more the full report lists.
   - It is rate-limited per client (a few scans per hour).
3. **Act on the preview.**
   - Use the detector names (`reentrancy-eth`, `tx-origin`, `unchecked-send`, `arbitrary-send-eth`, ...) to find and
     fix clear issues yourself.
   - Re-run the preview to confirm the count drops.
4. **Optional paid results.** Use them when High/Medium findings remain and you need exact lines. Prefer
   `scan_solidity_findings` (0.25 USDC) when you will fix the code yourself; offer `scan_solidity_full` (1.00 USDC)
   when the user wants explanations, fixes and a PDF/SARIF report.
   - **Ask the user first, in one message:**
     - the counts and detector names;
     - the price (0.25 USDC for the findings, 1.00 USDC for the full report) via x402 on Base or Solana mainnet,
       charged only if the scan succeeds;
     - which wallet will pay.
   - Proceed only on an explicit yes, and only within a spending limit the user set.
   - **If you or your user have an x402-capable Base (EVM) or Solana wallet tool,** follow [the payment reference](reference/x402-payment.md).
     The short version: call `scan_solidity_findings` or `scan_solidity_full`. Without payment it returns the x402
     `PaymentRequired` terms. Check
     them, have the wallet sign exactly those terms, and call again with the signed payment in
     `_meta["x402/payment"]`.
   - **If no x402 wallet is configured,** say so and stop at the free preview. Never ask for, read or handle private
     keys or seed phrases.
5. **Fix and verify.** For each finding:
   - show the location;
   - explain the risk in one or two sentences;
   - propose a fix (checks-effects-interactions, `ReentrancyGuard`, `msg.sender` instead of `tx.origin`, checked
     `call` results, access control);
   - apply it if the user agrees;
   - re-run the free preview.

## Paying safely (non-negotiable)
- **Pin the terms. Refuse anything else:**
  - x402 v2, scheme `exact`, asset USDC;
  - amount exactly the price of the tool you called: `30000` (`scan_contract_address`), `250000`
    (`scan_solidity_findings`) or `1000000` (`scan_solidity_full`);
  - Solana: network `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`, asset `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`,
    `payTo` `CWJdBXpfaARqqWA6XrDXsVGVcZMM8rMcQbSfLqFwNeqc`, `extra.feePayer` set by the facilitator (PayAI);
  - Base: network `eip155:8453`, asset `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`,
    `payTo` `0xB40d2B1B0717dA534e4A98463546cA3E58206cA0` (one EIP-3009 `TransferWithAuthorization`, no gas).
- **Wallet permissions:** the signer needs only the price in USDC (no SOL or ETH). It signs one transfer of exactly that
  amount and never broadcasts. Use a dedicated low-balance signer with a per-payment cap equal to the chosen price.
- **Never pay twice:**
  - Save the signed payment before sending it.
  - If the result is `pending`, `already_paid`, a timeout, or anything unclear, do **not** sign a new payment.
    Recover instead (below).
  - A refusal that says "not charged" means nothing was paid. Fix the cause before trying again.

## Recover a report you already paid for (free)
The wallet that signed the payment proves ownership with a message signature. This is never a transaction.

1. Request a challenge:
   `POST https://kestrova-api.onrender.com/scan/recover {"payment": "<signed payment>", "wallet": "<signer>", "action": "challenge"}`.
2. The same wallet signs the returned `message` text (ed25519).
3. Send `{"payment", "wallet", "message", "token", "expires", "signature": "<base64>"}` to the same endpoint.
4. You get the original report.

Details are in [the payment reference](reference/x402-payment.md).

## How to report results (mandatory wording)
- Never say a contract is "safe", "secure", "audited" or "verified" because a scan found nothing. Say: "Slither found
  no issues in the patterns it checks. This is not an audit."
- State the coverage limits below whenever you summarise a clean or nearly clean result.
- For contracts that will hold real value, recommend a professional audit and thorough tests.

## Coverage limits
Kestrova detects known code patterns only. It does not evaluate:
- business logic;
- economic, oracle or MEV attacks;
- whether access control matches the intended design;
- upgrade and admin-key risks;
- code not included in the sources;
- deployment configuration.

Findings can be false positives: verify each one before changing code.
