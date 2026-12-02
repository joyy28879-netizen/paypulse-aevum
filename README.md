# PayPulse — `tUSD8` Stablecoin Invoice & Milestone Escrow dApp

> **DoraHacks Submission — QDay Aevum Builder Challenge #1**  
> End-to-end `tUSD8` stablecoin merchant checkout, buyer-protected milestone escrow, cryptographic receipts, and ERC-8004 Confirmation of Payee on **QDay Aevum Testnet**.

---

## 1. Problem

Stablecoins are the fastest-growing settlement rail on EVM networks, yet everyday B2B, freelancer, SaaS, and agent-to-agent commerce still breaks down at checkout:

1. **Raw wallet transfers lack invoice context** — Sending ERC-20 `tUSD8` directly to an address provides no expiry enforcement, no machine-readable memo commitment (`memoHash`), and no structured settlement receipt.
2. **Zero buyer protection for milestone deliverables** — Paying upfront exposes buyers to non-delivery, while delivering upfront exposes merchants to non-payment.
3. **Payee impersonation risk** — Buyers and autonomous agents have no standardized on-chain Confirmation of Payee linking a payment address to a verified identity (**ERC-8004**).

---

## 2. Solution: PayPulse

**PayPulse** delivers a complete, zero-friction `tUSD8` stablecoin payment rail on **QDay Aevum Testnet** supporting two settlement modes from a single audited-style contract (`contracts/PayPulseEscrow.sol`):

- **⚡ Instant Merchant Checkout (`payInvoiceInstant`)**: Single-transaction `tUSD8` settlement directly to the merchant with expiry enforcement, Keccak-256 `memoHash` commitment, and structured `InvoicePaid` receipts.
- **🛡 Buyer-Protected Milestone Escrow (`fundEscrow` → `releaseEscrow` / `refundExpired`)**: Buyers lock `tUSD8` in non-reentrant contract escrow, release funds upon deliverable sign-off, or reclaim funds automatically if the milestone deadline expires.
- **🆔 ERC-8004 Confirmation of Payee (`createInvoiceWithAgent`)**: Merchants and AI agents optionally bind an ERC-8004 `agentId`; the contract verifies `IERC8004IdentityRegistry.ownerOf(agentId) == msg.sender` on-chain, and the Payer Checkout UI performs live RPC verification against the Aevum ERC-8004 Identity Registry.
- **📦 Instant Sandbox + Live Aevum Wallet**: Judges can test every state transition in seconds via `node server.js` or Docker, or connect MetaMask to QDay Aevum Testnet (`Chain ID 44005`) to sign real `tUSD8` transactions.

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph UI["PayPulse Web App (public/)"]
    M["Merchant Console\nCreate Invoice / Link / EIP-681"]
    P["Payer Checkout\nMetaMask EIP-1193 + Sandbox"]
    L["Ledger & ABI Inspector\nCalldata + Receipt JSON"]
  end

  subgraph API["Zero-Dep Node.js Server (server.js)"]
    REST["/api/invoices & /api/health"]
    ABI["Pure-JS Keccak-256 & ABI Encoder\n(lib/keccak.mjs, lib/abi.mjs)"]
    RPC["/api/rpc/status\nJSON-RPC Proxy & CoP Verifier"]
  end

  subgraph AEVUM["QDay Aevum Testnet (Chain ID 44005)"]
    ESC["PayPulseEscrow.sol\nInstant + Milestone Escrow"]
    TUSD["tUSD8 ERC-20 (6 dec)\n0x4565...3483"]
    REG["ERC-8004 Identity Registry\n0x4Aa5...Ba6b"]
  end

  M --> REST
  P --> REST
  P -->|"eth_sendTransaction"| ESC
  P -->|"Direct tUSD8 transfer / approve"| TUSD
  REST --> ABI
  L --> REST
  RPC -->|"eth_chainId / eth_blockNumber / eth_call"| TUSD
  RPC -->|"ownerOf(agentId)"| REG
  ESC -->|"SafeERC20 transferFrom / transfer"| TUSD
  ESC -->|"ownerOf(agentId)"| REG
```

---

## 4. Payment Workflows

### Workflow A — Instant `tUSD8` Merchant Checkout
1. Merchant enters amount (`tUSD8`, 6 decimals), expiry, memo, and optional ERC-8004 `agentId`.
2. PayPulse computes `memoHash = keccak256(canonicalInvoicePayload)`, builds the shareable payment link (`/?invoice=INV-XXXX&view=payer`), EIP-681 URI, and EVM calldata.
3. Buyer opens the checkout link, verifies merchant address / ERC-8004 Confirmation of Payee, approves `tUSD8`, and calls `payInvoiceInstant(invoiceId)` (or direct `tUSD8.transfer`).
4. Contract emits `InvoicePaid` and PayPulse exports a downloadable cryptographic JSON receipt.

### Workflow B — Buyer-Protected Milestone Escrow
1. Merchant creates an invoice with `requireBuyerRelease = true` and milestone expiry.
2. Buyer approves `tUSD8` and calls `fundEscrow(invoiceId)` — `tUSD8` is locked safely inside `PayPulseEscrow` (`status = EscrowFunded`).
3. **Happy path**: Once the deliverable is accepted, only the buyer (`inv.payer`) calls `releaseEscrow(invoiceId)` → `tUSD8` settles to the merchant (`EscrowReleased` + `InvoicePaid`).
4. **Expiry protection**: If the deadline passes without release (`block.timestamp > inv.expiry`), `refundExpired(invoiceId)` returns `tUSD8` strictly to `inv.payer` (`EscrowRefunded`).

---

## 5. Verified QDay Aevum Testnet Parameters

All network parameters are pre-configured with verified defaults and can be overridden at runtime via `.env` or the in-app **⚙ Settings** modal:

| Parameter | Verified Value | Env Var |
|---|---|---|
| Network Name | `QDay Aevum Testnet` | `AEVUM_NETWORK_NAME` |
| Chain ID | `44005` (`0xabe5`) | `AEVUM_CHAIN_ID` |
| RPC URL | `https://rpc-test.qday.info` | `AEVUM_RPC_URL` |
| Block Explorer | `https://explorer-test.qday.info` | `AEVUM_EXPLORER_URL` |
| Native Gas Token | `tQDAY` (18 decimals) | — |
| `tUSD8` Stablecoin | `0x456569838f1d43009A91ebA4263147Afd7233483` (6 dec) | `TUSD8_ADDRESS` |
| `QDayFaucet` | `0xE5074CBbd046AFb491EB8692abD6cF7ECCC6dEE5` | `FAUCET_ADDRESS` |
| ERC-8004 Identity Registry | `0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b` | `ERC8004_REGISTRY_ADDRESS` |
| `PayPulseEscrow` Contract | *(Set after deploying `contracts/PayPulseEscrow.sol`)* | `PAYPULSE_CONTRACT_ADDRESS` |

---

## 6. Tech Stack

- **Smart Contract**: Solidity `^0.8.20` (`contracts/PayPulseEscrow.sol`) — Checks-Effects-Interactions, custom errors, gas-efficient `nonReentrant` guard, low-level SafeERC20 transfer checks, and `IERC8004IdentityRegistry` interface.
- **Backend & EVM Encoding**: Node.js `v22` (ESM, **zero external npm dependencies**), built-in pure-JS Keccak-256 (`lib/keccak.mjs`) and ABI encoder (`lib/abi.mjs`), REST API + Aevum JSON-RPC proxy (`server.js`).
- **Frontend**: Vanilla HTML5 / CSS3 / ES2022 (`public/`), MetaMask / EIP-1193 wallet integration with automatic `wallet_addEthereumChain` for Chain ID `44005`, live ABI inspector, and zero-gas Judge Sandbox Simulator.
- **Container & Testing**: `Dockerfile` (`node:22-alpine`, non-root user, `/api/health` healthcheck) and `node --test` smoke & security-invariant suite (`tests/smoke.test.mjs`).

---

## 7. Quickstart

### Run Locally (Node.js 20+ / 22)
```bash
cp .env.example .env
node server.js
# Open http://localhost:3000
```

### Run with Docker
```bash
docker build -t paypulse-aevum .
docker run --rm -p 3000:3000 paypulse-aevum
# Open http://localhost:3000
```

### Run Verification & Tests
```bash
npm run check
npm test
```

### Deploy `PayPulseEscrow.sol` to QDay Aevum Testnet (Foundry)
```bash
forge create contracts/PayPulseEscrow.sol:PayPulseEscrow \
  --rpc-url https://rpc-test.qday.info \
  --private-key $DEPLOYER_PRIVATE_KEY \
  --constructor-args \
    0x456569838f1d43009A91ebA4263147Afd7233483 \
    0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b
```
Paste the deployed contract address into `.env` (`PAYPULSE_CONTRACT_ADDRESS`) or the **⚙ Settings** modal in the UI.

---

## 8. Project Structure

```text
├── contracts/
│   └── PayPulseEscrow.sol   # Solidity ^0.8.20 instant checkout + milestone escrow + ERC-8004
├── lib/
│   ├── keccak.mjs           # Pure-JS Ethereum Keccak-256 (zero external deps)
│   ├── abi.mjs              # EVM ABI definitions & calldata encoder
│   └── config.mjs           # Verified QDay Aevum Testnet config & .env loader
├── public/
│   ├── index.html           # Merchant Console, Payer Checkout, Ledger & ABI Inspector
│   ├── styles.css           # Fintech dark-mode checkout theme
│   └── app.js               # EIP-1193 wallet flow, RPC checker & sandbox simulator
├── tests/
│   └── smoke.test.mjs       # Automated API, ABI, Keccak-256 & Solidity security tests
├── server.js                # Zero-dependency Node.js HTTP server & RPC proxy
├── Dockerfile               # Production container image (node:22-alpine)
├── DEMO_SCRIPT.md           # 2.5-minute hackathon video pitch & demo walkthrough
└── DORAHACKS_SUBMISSION.md  # Ready-to-submit DoraHacks BUIDL details
```
