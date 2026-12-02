# PayPulse — Video Pitch & Live Demo Script (2m 30s)

**Target Audience:** DoraHacks Judges — *QDay Aevum Builder Challenge #1*  
**Recording Setup:** Browser at `http://localhost:3000` (1440×900 dark mode), terminal running `node server.js`, optional MetaMask configured for QDay Aevum Testnet (`Chain ID 44005`).

---

## [0:00 – 0:25] Hook & Problem Statement
- **Visual:** Show PayPulse top bar with live green **QDay Aevum RPC** badge (`Chain 44005`, live block height) and the KPI cards.
- **Narration:**
  > "Hi judges! Stablecoins like `tUSD8` on QDay Aevum settle in seconds—but real commerce isn't just sending raw token transfers. Merchants need structured invoices, expiration windows, and verifiable receipts. Buyers need milestone escrow protection before releasing funds. And in an agentic economy, payers need Confirmation of Payee via **ERC-8004**. That's why we built **PayPulse**."

## [0:25 – 0:55] Merchant Console — Creating a Milestone Escrow Invoice
- **Visual:** Stay on **Merchant Console**. Enter `180.00 tUSD8`, select **🛡 Milestone Escrow**, add memo `"Milestone #1: Aevum Webhook & SDK Integration"`, enter ERC-8004 Agent ID `1042`, and click **Generate Invoice & Payment Link**.
- **Narration:**
  > "From the Merchant Console, any merchant or AI agent creates a `tUSD8` invoice in one click. PayPulse computes a deterministic Keccak-256 `memoHash` over the invoice terms, generates a shareable checkout URL, an EIP-681 wallet URI for `tUSD8` on Chain `44005`, and exact ABI-encoded `createInvoiceWithAgent` calldata ready to register on-chain."

## [0:55 – 1:40] Payer Checkout — Confirmation of Payee, Escrow Lock & Buyer Release
- **Visual:** Click **Open Payer View →**. Point to the `tUSD8` amount (`180000000` raw 6-decimal units), `memoHash`, and click **Verify on Aevum RPC** next to ERC-8004 Agent `#1042`.
- **Narration:**
  > "When the buyer opens the checkout link, PayPulse checks the Aevum ERC-8004 Identity Registry live via RPC for Confirmation of Payee. Next, the buyer can either sign real `approve` and `fundEscrow` transactions with MetaMask on Aevum Testnet—or, as we'll show right now, run the built-in Sandbox Simulator mirroring every invariant of `PayPulseEscrow.sol`."
- **Visual:** Click **🔒 Simulate Fund Escrow** → status flips to `EscrowFunded` and the **Locked in Escrow** KPI updates. Then click **✓ Simulate Buyer Release** → status flips to `Paid`, timeline shows `EscrowReleased` + `InvoicePaid`, and click **⬇ Download Receipt JSON**.
- **Narration:**
  > "Funds lock safely in escrow—only the buyer can release them on delivery, or reclaim them via `refundExpired` if the merchant misses the deadline. Once released, both parties get a verifiable JSON receipt with the `memoHash` and transaction hashes."

## [1:40 – 2:10] Instant Checkout & Expiry Refund + Smart Contract Architecture
- **Visual:** Switch to **Ledger & ABI Inspector**. Show the live ledger table, click **ABI** on an invoice to display all 7 encoded EVM calldata payloads, and scroll briefly through `contracts/PayPulseEscrow.sol`.
- **Narration:**
  > "For everyday SaaS or POS sales, PayPulse also supports single-transaction **Instant Checkout** (`payInvoiceInstant`). Under the hood, `PayPulseEscrow.sol` is written in clean Solidity `0.8.20` with a strict `nonReentrant` guard, Checks-Effects-Interactions, low-level SafeERC20 transfer verification, and optional ERC-8004 `ownerOf` validation."

## [2:10 – 2:30] Packaging, Tests & Close
- **Visual:** Flash terminal running `npm test` (all tests green) and show `Dockerfile` / `Settings` modal.
- **Narration:**
  > "PayPulse ships with zero external npm dependencies, a ready-to-run `Dockerfile`, configurable Aevum RPC & contract settings, and an automated test suite verifying Keccak-256 selectors, invoice state transitions, and contract invariants. Thank you—let's bring real stablecoin checkout to QDay Aevum!"
