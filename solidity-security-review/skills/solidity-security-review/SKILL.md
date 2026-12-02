---
name: solidity-security-review
description: "Free security review for Solidity smart contracts with Kestrova (Slither static analysis). Use whenever you write, generate, modify or refactor a Solidity (.sol) contract, prepare one for deployment (Foundry, Hardhat, Remix, scripts), or the user asks for a security review, audit, vulnerability check or \"is this contract safe\". Also use it before you or your agent approve or call an already deployed contract: check it by address (Base, Ethereum, BNB Chain, Arbitrum, Optimism, Polygon), and check later whether its code has changed. Free and read-only: no key, no wallet, no payment."
---

# Solidity Security Review (Kestrova)

Automated static analysis (Slither) that catches known vulnerability patterns before a contract is deployed.
It is a safety net, not an audit. Everything in this skill is free and read-only: no key, no account, no wallet.

## When to run it
- You created a Solidity contract or made a non-trivial change (state, transfers, external calls, access control,
  upgrades, signatures, oracles).
- Before any deployment step, including testnet.
- The user asks for a security review, audit, vulnerability scan or "is it safe?".
- Before you approve or call a deployed contract you did not write: check it by address (below).

Skip it for comment-only or formatting-only edits.

**Once per change set, not on every edit.**
- Suggest one check after a meaningful batch of Solidity changes, or before a commit or PR.
- Don't re-run when the contracts haven't changed since your last check in this session.
- With a shell available, `kestrova-scan --changed` (or `--staged` before a commit) previews only the changed
  contracts and their importers, compares them with the base branch (NEW / EXISTING / RESOLVED / UNKNOWN) and reuses
  cached results.

## Tools
This plugin connects the `kestrova` remote MCP server (Streamable HTTP, no API key). Its tools are free and
read-only:
- `scan_solidity_preview`: Solidity source in, severity counts and a description of each High/Medium issue out;
- `scan_contract_address_preview`: the same for a deployed contract, by chain and address;
- `check_contract_code_changed`: has a deployed contract's code changed since an earlier check.

Without MCP, the same free preview is plain HTTPS:

```
POST https://kestrova-api.onrender.com/preview
content-type: application/json

{"sources": {"src/Vault.sol": "<source>"}}
```

The first request after the service has been idle can take up to a minute.

## Check a deployed contract by address
Use this before you approve or call a contract you did not write.

1. Call `scan_contract_address_preview` with `{"chain": "base", "address": "0x..."}`. Chains: `base`, `ethereum`,
   `bnb`, `arbitrum`, `optimism`, `polygon`.
2. Kestrova reads the verified source (Sourcify or the chain's Etherscan explorer), follows a proxy to its current
   implementation and returns severity counts and a description of each High/Medium issue, plus the contract's
   `code_fingerprint`.
3. Unverified contracts have no source to scan: you get bytecode hints instead (likely mint, pause, blacklist, fee or
   upgrade powers). Unverified source is itself a risk signal; say so.
4. Before a later approval or call, run `check_contract_code_changed` with the same chain, address and the earlier
   `fingerprint`. If `changed` is true (for a proxy, usually an upgrade), check the contract again.
5. It is a code-pattern check, not a scam detector: it does not detect honeypots, hidden taxes or rug pulls. Say so.

## Workflow

1. **Collect sources.**
   - Build `{"sources": {"path/File.sol": "<source>", ...}}`.
   - Include the contract and every file it imports. Package imports stay exactly as written
     (`import "@openzeppelin/contracts/..."`, `"solady/..."`): put the package files under that same path, under
     `node_modules/` (npm layout), or under the Foundry folder (`lib/openzeppelin-contracts/contracts/...`,
     `lib/<name>/src/...`). OpenZeppelin Contracts 5 imports are supplied automatically when missing. Package files
     are reported separately as dependencies.
   - Projects that need `via_ir` ("Stack too deep") are compiled with via-IR automatically.
   - In a Foundry/Hardhat project, `kestrova-scan <File.sol> --bundle out.json` (Kestrova CLI) builds exactly this map
     from local files: only the contract and its imports, with remappings resolved and no `.env` or configs.
   - Limit: up to 15 KB / 10 files per preview. A `pragma solidity` line is required.
2. **Free preview.**
   - Call `scan_solidity_preview`.
   - It returns severity counts, the names of High/Medium detectors with a description of each issue (what it is and
     why it matters), and one lower-severity finding in full as an example.
   - It is rate-limited per client (a few scans per hour).
3. **Act on the preview.**
   - Use the detector names (`reentrancy-eth`, `tx-origin`, `unchecked-send`, `arbitrary-send-eth`, ...) to find the
     code in question yourself: read the functions that send value, make external calls, or check authorisation.
   - For each issue you find: explain the risk in one or two sentences, propose a fix (checks-effects-interactions,
     `ReentrancyGuard`, `msg.sender` instead of `tx.origin`, checked `call` results, access control), and apply it if
     the user agrees.
   - Re-run the preview to confirm the count drops.

## How to report results (mandatory wording)
- Never say a contract is "safe", "secure", "audited" or "verified" because a scan found nothing. Say: "Slither found
  no issues in the patterns it checks. This is not an audit."
- State the coverage limits below whenever you summarise a clean or nearly clean result.
- For contracts that will hold real value, recommend a professional audit and thorough tests.
- Never ask for, read or handle private keys or seed phrases.

## Coverage limits
Kestrova detects known code patterns only. It does not evaluate:
- business logic;
- economic, oracle or MEV attacks;
- whether access control matches the intended design;
- upgrade and admin-key risks beyond the proxy and bytecode hints above;
- code not included in the sources;
- deployment configuration.

Findings can be false positives: verify each one before changing code.
