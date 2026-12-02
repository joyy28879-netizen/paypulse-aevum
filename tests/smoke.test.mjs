import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { keccak256, functionSelector } from '../lib/keccak.mjs';
import {
  SELECTORS,
  encodeApprove,
  encodeCreateInvoice,
  encodePayInvoiceInstant,
  formatUnits,
  parseUnits,
} from '../lib/abi.mjs';
import { createAppServer } from '../server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const MERCHANT = '0x1111111111111111111111111111111111111111';
const BUYER = '0x2222222222222222222222222222222222222222';
const ATTACKER = '0x3333333333333333333333333333333333333333';
const TUSD8 = '0x456569838f1d43009A91ebA4263147Afd7233483';

async function startTestServer() {
  const { server } = createAppServer({ seedDemo: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function httpJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('Keccak-256 matches canonical Ethereum test vectors & ERC-20/ERC-8004 selectors', () => {
  assert.equal(
    keccak256(''),
    '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470'
  );
  assert.equal(functionSelector('transfer(address,uint256)'), '0xa9059cbb');
  assert.equal(functionSelector('approve(address,uint256)'), '0x095ea7b3');
  assert.equal(functionSelector('balanceOf(address)'), '0x70a08231');
  assert.equal(functionSelector('ownerOf(uint256)'), '0x6352211e');
  assert.equal(SELECTORS.transfer, '0xa9059cbb');
  assert.equal(SELECTORS.approve, '0x095ea7b3');
});

test('tUSD8 6-decimal units & ABI calldata encoding produce exact 32-byte words', () => {
  assert.equal(parseUnits('45.50', 6), 45500000n);
  assert.equal(parseUnits('0.000001', 6), 1n);
  assert.equal(formatUnits(45500000n, 6), '45.5');
  assert.throws(() => parseUnits('0', 6));
  assert.throws(() => parseUnits('1.1234567', 6));

  const approveData = encodeApprove(MERCHANT, 45500000n);
  // 0x + 8 selector + 64 addr + 64 uint256 = 138 chars
  assert.equal(approveData.length, 138);
  assert.ok(approveData.startsWith('0x095ea7b3'));

  const createData = encodeCreateInvoice({
    token: TUSD8,
    amountRaw: 1000000n,
    expiry: 1800000000,
    memoHash: keccak256('test-memo'),
    requireBuyerRelease: true,
  });
  // 0x + 8 + 5*64 = 330 chars
  assert.equal(createData.length, 330);

  const payData = encodePayInvoiceInstant(7);
  assert.equal(payData.length, 74);
  assert.ok(payData.endsWith('0000000000000000000000000000000000000000000000000000000000000007'));
});

test('HTTP server serves health, verified QDay Aevum config, contract, and frontend assets', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const health = await httpJson(`${srv.baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.network.chainId, 44005);
  assert.equal(health.body.network.tusd8Address, TUSD8);
  assert.equal(health.body.network.tusd8Decimals, 6);

  const cfg = await httpJson(`${srv.baseUrl}/api/config`);
  assert.equal(cfg.status, 200);
  assert.equal(cfg.body.network.chainIdHex, '0xabe5');
  assert.equal(cfg.body.network.rpcUrl, 'https://rpc-test.qday.info');
  assert.equal(cfg.body.network.explorerUrl, 'https://explorer-test.qday.info');
  assert.equal(cfg.body.network.erc8004RegistryAddress, '0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b');

  for (const asset of ['/', '/styles.css', '/app.js', '/api/contract']) {
    const res = await fetch(`${srv.baseUrl}${asset}`);
    assert.equal(res.status, 200, `Expected 200 for ${asset}`);
    const txt = await res.text();
    assert.ok(txt.length > 100, `Expected non-empty content for ${asset}`);
  }
});

test('Instant settlement API workflow enforces state machine & generates cryptographic receipt', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const created = await httpJson(`${srv.baseUrl}/api/invoices`, {
    method: 'POST',
    body: JSON.stringify({
      merchant: MERCHANT,
      amount: '19.75',
      expirySeconds: 3600,
      memo: 'Instant SaaS Subscription',
      requireBuyerRelease: false,
    }),
  });
  assert.equal(created.status, 201);
  const inv = created.body.invoice;
  assert.equal(inv.status, 'Open');
  assert.equal(inv.amountRaw, '19750000');
  assert.match(inv.memoHash, /^0x[0-9a-f]{64}$/);
  assert.ok(inv.eip681Uri.startsWith(`ethereum:${TUSD8}@44005/transfer`));

  // Cannot fund escrow on an instant-mode invoice
  const wrongMode = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/fund`, {
    method: 'POST',
    body: JSON.stringify({ payer: BUYER }),
  });
  assert.equal(wrongMode.status, 400);

  // Instant payment succeeds
  const paid = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/pay`, {
    method: 'POST',
    body: JSON.stringify({ payer: BUYER, simulated: true }),
  });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.invoice.status, 'Paid');
  assert.equal(paid.body.invoice.payer, BUYER);

  // Double payment is blocked
  const doublePay = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/pay`, {
    method: 'POST',
    body: JSON.stringify({ payer: BUYER }),
  });
  assert.equal(doublePay.status, 409);

  // Receipt endpoint reflects Paid state
  const receipt = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/receipt`);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.status, 'Paid');
  assert.equal(receipt.body.amountRaw, '19750000');
  assert.equal(receipt.body.memoHash, inv.memoHash);
});

test('Buyer-protected milestone escrow workflow (with ERC-8004 agentId) supports fund -> release & blocks unauthorized release', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const created = await httpJson(`${srv.baseUrl}/api/invoices`, {
    method: 'POST',
    body: JSON.stringify({
      merchant: MERCHANT,
      amount: '300.00',
      expirySeconds: 7200,
      memo: 'Audit Milestone Delivery',
      requireBuyerRelease: true,
      agentId: '8004',
    }),
  });
  assert.equal(created.status, 201);
  const inv = created.body.invoice;
  assert.equal(inv.requireBuyerRelease, true);
  assert.equal(inv.agentId, '8004');
  // createInvoiceWithAgent selector used
  assert.ok(inv.calldata.createInvoiceCalldata.startsWith(SELECTORS.createInvoiceWithAgent));

  // Instant pay rejected on escrow invoice
  const wrongInstant = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/pay`, {
    method: 'POST',
    body: JSON.stringify({ payer: BUYER }),
  });
  assert.equal(wrongInstant.status, 400);

  // Fund escrow
  const funded = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/fund`, {
    method: 'POST',
    body: JSON.stringify({ payer: BUYER, simulated: true }),
  });
  assert.equal(funded.status, 200);
  assert.equal(funded.body.invoice.status, 'EscrowFunded');

  // Non-payer cannot release escrow
  const badRelease = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/release`, {
    method: 'POST',
    body: JSON.stringify({ actor: ATTACKER }),
  });
  assert.equal(badRelease.status, 403);

  // Buyer releases escrow
  const released = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/release`, {
    method: 'POST',
    body: JSON.stringify({ actor: BUYER }),
  });
  assert.equal(released.status, 200);
  assert.equal(released.body.invoice.status, 'Paid');
  assert.ok(released.body.invoice.history.some((e) => e.event === 'EscrowReleased'));
  assert.ok(released.body.invoice.history.some((e) => e.event === 'InvoicePaid' && e.viaEscrow === true));
});

test('Escrow refund enforces expiry lock and refunds strictly to payer after expiry; merchant cancel works on Open invoices', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const created = await httpJson(`${srv.baseUrl}/api/invoices`, {
    method: 'POST',
    body: JSON.stringify({
      merchant: MERCHANT,
      amount: '88.25',
      expirySeconds: 3600,
      memo: 'Design Sprint Escrow',
      requireBuyerRelease: true,
    }),
  });
  const inv = created.body.invoice;

  await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/fund`, {
    method: 'POST',
    body: JSON.stringify({ payer: BUYER }),
  });

  // Refund before expiry rejected
  const earlyRefund = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/refund`, {
    method: 'POST',
    body: JSON.stringify({ actor: BUYER }),
  });
  assert.equal(earlyRefund.status, 409);

  // Refund after expiry succeeds
  const refunded = await httpJson(`${srv.baseUrl}/api/invoices/${inv.id}/refund`, {
    method: 'POST',
    body: JSON.stringify({ actor: BUYER, simulateExpired: true }),
  });
  assert.equal(refunded.status, 200);
  assert.equal(refunded.body.invoice.status, 'Refunded');
  const refundEvent = refunded.body.invoice.history.find((e) => e.event === 'EscrowRefunded');
  assert.equal(refundEvent.recipient, BUYER);

  // Cancellation flow
  const openInvRes = await httpJson(`${srv.baseUrl}/api/invoices`, {
    method: 'POST',
    body: JSON.stringify({
      merchant: MERCHANT,
      amount: '10',
      expirySeconds: 1800,
      memo: 'Cancellable Invoice',
      requireBuyerRelease: false,
    }),
  });
  const openId = openInvRes.body.invoice.id;

  const badCancel = await httpJson(`${srv.baseUrl}/api/invoices/${openId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ actor: ATTACKER }),
  });
  assert.equal(badCancel.status, 403);

  const okCancel = await httpJson(`${srv.baseUrl}/api/invoices/${openId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ actor: MERCHANT }),
  });
  assert.equal(okCancel.status, 200);
  assert.equal(okCancel.body.invoice.status, 'Cancelled');
});

test('Solidity contract PayPulseEscrow.sol satisfies static security & interface invariants', () => {
  const solPath = path.join(ROOT_DIR, 'contracts', 'PayPulseEscrow.sol');
  const src = fs.readFileSync(solPath, 'utf8');

  // Pragma & License
  assert.match(src, /SPDX-License-Identifier:\s*MIT/);
  assert.match(src, /pragma solidity \^0\.8\.20;/);

  // Required functions
  const requiredFunctions = [
    'function createInvoice(',
    'function createInvoiceWithAgent(',
    'function payInvoiceInstant(',
    'function fundEscrow(',
    'function releaseEscrow(',
    'function refundExpired(',
    'function cancelInvoice(',
  ];
  for (const sig of requiredFunctions) {
    assert.ok(src.includes(sig), `Missing function signature: ${sig}`);
  }

  // Required events
  const requiredEvents = [
    'event InvoiceCreated(',
    'event InvoicePaid(',
    'event EscrowFunded(',
    'event EscrowReleased(',
    'event EscrowRefunded(',
  ];
  for (const ev of requiredEvents) {
    assert.ok(src.includes(ev), `Missing event: ${ev}`);
  }

  // Reentrancy guard on every fund-moving function
  assert.ok(src.includes('modifier nonReentrant()'), 'Missing nonReentrant modifier');
  assert.match(src, /function payInvoiceInstant\(uint256 invoiceId\) external nonReentrant/);
  assert.match(src, /function fundEscrow\(uint256 invoiceId\) external nonReentrant/);
  assert.match(src, /function releaseEscrow\(uint256 invoiceId\) external nonReentrant/);
  assert.match(src, /function refundExpired\(uint256 invoiceId\) external nonReentrant/);

  // Safe ERC-20 low-level transfer verification & ERC-8004 support
  assert.ok(src.includes('function _safeTransfer('), 'Missing _safeTransfer helper');
  assert.ok(src.includes('function _safeTransferFrom('), 'Missing _safeTransferFrom helper');
  assert.ok(src.includes('interface IERC8004IdentityRegistry'), 'Missing ERC-8004 registry interface');
  assert.ok(src.includes('uint256 agentId;'), 'Missing ERC-8004 agentId field');

  // Unsafe patterns must NOT appear
  assert.ok(!src.includes('tx.origin'), 'Contract must never use tx.origin');
  assert.ok(!src.includes('selfdestruct'), 'Contract must never use selfdestruct');
  assert.ok(!src.includes('delegatecall'), 'Contract must never use delegatecall');
});
