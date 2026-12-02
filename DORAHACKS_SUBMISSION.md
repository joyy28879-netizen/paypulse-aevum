# DoraHacks BUIDL Submission — PayPulse

## Project Name
**PayPulse — `tUSD8` Stablecoin Invoice & Milestone Escrow dApp**

## Hackathon
**QDay — Aevum Builder Challenge #1: A Stablecoin Payments Hackathon**  
Track: Stablecoin Payments / Merchant Checkout / Escrow / ERC-8004 Agentic Primitives

## One-Line Tagline
End-to-end `tUSD8` stablecoin invoice checkout and buyer-protected milestone escrow with ERC-8004 Confirmation of Payee on QDay Aevum Testnet.

---

## Project Description (Copy-Paste Ready)

**PayPulse** turns raw `tUSD8` ERC-20 transfers on **QDay Aevum Testnet** into complete, merchant-grade payment workflows:

1. **Dual Settlement Smart Contract (`contracts/PayPulseEscrow.sol`)**
   - **Instant Checkout (`payInvoiceInstant`)**: Pulls `tUSD8` (6 decimals) directly from buyer to merchant in a single transaction, enforcing expiry deadlines and emitting structured `InvoicePaid` receipts.
   - **Buyer-Protected Milestone Escrow (`fundEscrow` → `releaseEscrow` / `refundExpired`)**: Locks `tUSD8` inside a `nonReentrant` escrow contract with SafeERC20 transfer verification. Only the buyer can release funds on delivery, and expired escrows refund strictly to the buyer.
   - **ERC-8004 Confirmation of Payee (`createInvoiceWithAgent`)**: Optionally binds an ERC-8004 `agentId` to an invoice and validates `ownerOf(agentId) == msg.sender` against the Aevum ERC-8004 Identity Registry (`0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b`).

2. **Dual-View Checkout Web App & REST API (`server.js` + `public/`)**
   - **Merchant Console**: Create `tUSD8` invoices with expiry windows, Keccak-256 `memoHash`, shareable checkout links, EIP-681 wallet URIs, and ABI calldata previews.
   - **Payer Checkout**: Connects MetaMask / EIP-1193 wallets directly to QDay Aevum Testnet (`Chain ID 44005` / `0xabe5`), verifies ERC-8004 agent ownership via live RPC, supports real on-chain `tUSD8` settlement, and includes an **Instant Sandbox Simulator** so judges can verify every flow immediately without gas.
   - **Ledger & ABI Inspector**: Live volume KPIs, filterable invoice ledger, complete EVM calldata inspector, and downloadable cryptographic JSON receipts.

3. **Zero-Dependency Runtime & Docker Deliverable**
   - Runs natively on Node.js 22 (`node server.js`) or via Docker (`docker build -t paypulse-aevum . && docker run -p 3000:3000 paypulse-aevum`) with zero external npm dependencies and full `.env` / UI configurability.

---

## Verified QDay Aevum Testnet Integration

- **Network**: QDay Aevum Testnet (`Chain ID: 44005` / `0xabe5`)
- **RPC**: `https://rpc-test.qday.info`
- **Block Explorer**: `https://explorer-test.qday.info`
- **Stablecoin (`tUSD8`, 6 decimals)**: `0x456569838f1d43009A91ebA4263147Afd7233483`
- **Faucet (`QDayFaucet`)**: `0xE5074CBbd046AFb491EB8692abD6cF7ECCC6dEE5`
- **ERC-8004 Identity Registry**: `0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b`

---

## Submission Checklist

- [x] **Public GitHub Repo Ready**: Clean git history with `.gitignore`, `README.md`, and zero secrets committed.
- [x] **Aevum Testnet Integration**: `contracts/PayPulseEscrow.sol` targeting `tUSD8` (`0x4565...3483`) and ERC-8004 Identity Registry (`0x4Aa5...Ba6b`), plus live Aevum RPC status & EIP-1193 Chain `44005` wallet integration.
- [x] **Runnable Prototype UI & Docker Image**: Works via `node server.js` and packaged `Dockerfile` (`node:22-alpine` + `/api/health` healthcheck).
- [x] **Complete Documentation**: Problem, Mermaid architecture diagram, workflows, tech stack, and deployment commands in `README.md`.
- [x] **Video Pitch / Demo Script**: Step-by-step 2m30s script in `DEMO_SCRIPT.md`.
- [x] **Automated Test Suite**: `npm test` (`node --test tests/smoke.test.mjs`) passing 100%.
