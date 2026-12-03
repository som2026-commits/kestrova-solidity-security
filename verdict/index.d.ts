// Types for kestrova-verdict (hand-written; the package is plain ESM JavaScript).

export type VerdictLevel = "low" | "medium" | "high";
export type EvmChain = "base" | "ethereum" | "bnb" | "arbitrum" | "optimism" | "polygon";
export type VerdictChain = EvmChain | "solana";

/** An x402-capable fetch built from YOUR wallet (for example wrapFetchWithPayment(fetch, client) from @x402/fetch). */
export type PaymentFetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface KestrovaOptions {
  /** Service base URL (default https://kestrova.dev). */
  url?: string;
  /** Plain fetch used for free calls and for reading the 402 offer (default globalThis.fetch). */
  fetchImpl?: typeof fetch;
  /** Paid calls happen only when this AND maxPaymentUsd are set. */
  paymentFetch?: PaymentFetch;
  /** Hard cap per call in USD (USDC). Default 0 = never pay. */
  maxPaymentUsd?: number;
  /** Source tag sent as ?src= (default "agent"). */
  tag?: string;
}

export interface Verdict {
  verdict: VerdictLevel;
  reasons: string[];
  contract: Record<string, unknown> & { chain: string; address: string };
  checked_at?: string;
  tier: "verdict";
  note: string;
  [key: string]: unknown;
}

export interface PaymentTerm { network: string; amount: string; payTo: string; asset: string }

export interface PaidResult<T> {
  paid: boolean;
  priceUsd?: number;
  result?: T;
  terms?: PaymentTerm[];
  message?: string;
  status?: number;
  error?: string;
  /** A payment may have been made but the outcome is unclear: recover, never pay again. */
  doNotPayAgain?: boolean;
  recovery?: string;
}

export const DEFAULT_URL: string;
export const VERSION: string;
export const PUBLISHED_TERMS: Record<string, { asset: string; payTo: string }>;
export const CHAINS: EvmChain[];
export const VERDICT_CHAINS: VerdictChain[];
export const EVM_ADDRESS: RegExp;
export const ANY_ADDRESS: RegExp;
export const DESCRIPTIONS: Record<"riskPreview" | "riskVerdict" | "solidityPreview" | "solidityFindings", string>;

export class KestrovaError extends Error {
  status: number;
  body: unknown;
}

export function isPublishedTerm(term: Record<string, unknown>): boolean;
export function paidCall<T = unknown>(path: string, body: unknown, opts?: KestrovaOptions): Promise<PaidResult<T>>;

/** Paid (0.01 USDC): risk verdict for an EVM contract or a Solana token mint / program. */
export function contractRiskVerdict(target: { chain?: VerdictChain; address: string }, opts?: KestrovaOptions): Promise<PaidResult<Verdict>>;
export const contractRiskCheck: typeof contractRiskVerdict;
/** Free: Slither preview of a deployed EVM contract's verified source. */
export function contractRiskPreview(target: { chain?: EvmChain; address: string }, opts?: KestrovaOptions): Promise<Record<string, unknown>>;
/** Free: Slither preview of Solidity sources. */
export function solidityPreview(input: { sources: Record<string, string> }, opts?: KestrovaOptions): Promise<Record<string, unknown>>;
/** Paid (0.25 USDC): every Slither finding with file and line. */
export function solidityFindings(input: { sources: Record<string, string> }, opts?: KestrovaOptions): Promise<PaidResult<Record<string, unknown>>>;
export const solidityHighlights: typeof solidityFindings;

/** Coinbase AgentKit: pass customActionProvider and zod's z from your own installs. */
export function createKestrovaActionProvider(
  deps: { customActionProvider: (actions: unknown[]) => any; z: any },
  opts?: KestrovaOptions,
): any;

/** ElizaOS plugin with one action, KESTROVA_TOKEN_RISK_VERDICT (structurally an @elizaos/core Plugin). */
export function createKestrovaElizaPlugin(opts?: KestrovaOptions): {
  name: string;
  description: string;
  actions: Array<{
    name: string;
    similes: string[];
    description: string;
    parameters: Array<{ name: string; description: string; required: boolean; schema: Record<string, unknown> }>;
    validate: (...args: any[]) => Promise<boolean>;
    handler: (runtime: any, message: any, state?: any, options?: any, callback?: any) => Promise<{
      success: boolean; text: string; error?: string; values?: Record<string, any>; data?: Record<string, any>;
    }>;
    examples: Array<Array<{ name: string; content: { text: string; actions?: string[] } }>>;
  }>;
};
export function targetFrom(text: string, params?: { chain?: string; address?: string }): { chain: VerdictChain; address: string } | null;

/** Solana Agent Kit plugin (methods + actions). */
export function createKestrovaPlugin(deps: { z: any }, opts?: KestrovaOptions): any;
