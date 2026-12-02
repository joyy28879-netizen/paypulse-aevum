import { functionSelector, keccak256 } from './keccak.mjs';

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function isValidAddress(addr) {
  return typeof addr === 'string' && /^0x[0-9a-fA-F]{40}$/.test(addr);
}

export function isValidBytes32(hex) {
  return typeof hex === 'string' && /^0x[0-9a-fA-F]{64}$/.test(hex);
}

/**
 * Parse a decimal token amount (e.g. "25.50") into base units BigInt (e.g. 25500000n for 6 decimals).
 */
export function parseUnits(amountStr, decimals = 6) {
  const cleaned = String(amountStr ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error('Amount must be a positive decimal number');
  }
  const [whole, frac = ''] = cleaned.split('.');
  if (frac.length > decimals) {
    throw new Error(`Amount supports at most ${decimals} decimal places`);
  }
  const paddedFrac = frac.padEnd(decimals, '0');
  const raw = BigInt(`${whole}${paddedFrac}`);
  if (raw <= 0n) {
    throw new Error('Amount must be greater than zero');
  }
  return raw;
}

/**
 * Format base units (BigInt or numeric string) into human-readable decimal string.
 */
export function formatUnits(rawValue, decimals = 6) {
  const raw = BigInt(rawValue);
  const factor = 10n ** BigInt(decimals);
  const whole = raw / factor;
  const frac = (raw % factor).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function encodeAddress(address) {
  if (!isValidAddress(address)) {
    throw new Error(`Invalid EVM address: ${address}`);
  }
  return address.slice(2).toLowerCase().padStart(64, '0');
}

export function encodeUint256(value) {
  const bi = BigInt(value);
  if (bi < 0n) {
    throw new Error(`Uint256 cannot be negative: ${value}`);
  }
  const hex = bi.toString(16);
  if (hex.length > 64) {
    throw new Error(`Uint256 overflow: ${value}`);
  }
  return hex.padStart(64, '0');
}

export function encodeBool(flag) {
  return encodeUint256(flag ? 1n : 0n);
}

export function encodeBytes32(hex) {
  if (!isValidBytes32(hex)) {
    throw new Error(`Invalid bytes32 value: ${hex}`);
  }
  return hex.slice(2).toLowerCase();
}

export const SELECTORS = Object.freeze({
  // ERC-20 (tUSD8)
  approve: functionSelector('approve(address,uint256)'),
  transfer: functionSelector('transfer(address,uint256)'),
  balanceOf: functionSelector('balanceOf(address)'),
  allowance: functionSelector('allowance(address,address)'),
  decimals: functionSelector('decimals()'),
  symbol: functionSelector('symbol()'),

  // ERC-8004 Identity Registry
  ownerOf: functionSelector('ownerOf(uint256)'),

  // PayPulseEscrow
  createInvoice: functionSelector('createInvoice(address,uint256,uint64,bytes32,bool)'),
  createInvoiceWithAgent: functionSelector('createInvoiceWithAgent(address,uint256,uint64,bytes32,bool,uint256)'),
  payInvoiceInstant: functionSelector('payInvoiceInstant(uint256)'),
  fundEscrow: functionSelector('fundEscrow(uint256)'),
  releaseEscrow: functionSelector('releaseEscrow(uint256)'),
  refundExpired: functionSelector('refundExpired(uint256)'),
  cancelInvoice: functionSelector('cancelInvoice(uint256)'),
  getInvoice: functionSelector('getInvoice(uint256)'),
});

export function encodeApprove(spender, amountRaw) {
  return `${SELECTORS.approve}${encodeAddress(spender)}${encodeUint256(amountRaw)}`;
}

export function encodeTransfer(to, amountRaw) {
  return `${SELECTORS.transfer}${encodeAddress(to)}${encodeUint256(amountRaw)}`;
}

export function encodeBalanceOf(account) {
  return `${SELECTORS.balanceOf}${encodeAddress(account)}`;
}

export function encodeOwnerOf(agentId) {
  return `${SELECTORS.ownerOf}${encodeUint256(agentId)}`;
}

export function encodeCreateInvoice({ token, amountRaw, expiry, memoHash, requireBuyerRelease }) {
  return [
    SELECTORS.createInvoice,
    encodeAddress(token),
    encodeUint256(amountRaw),
    encodeUint256(expiry),
    encodeBytes32(memoHash),
    encodeBool(requireBuyerRelease),
  ].join('');
}

export function encodeCreateInvoiceWithAgent({ token, amountRaw, expiry, memoHash, requireBuyerRelease, agentId }) {
  return [
    SELECTORS.createInvoiceWithAgent,
    encodeAddress(token),
    encodeUint256(amountRaw),
    encodeUint256(expiry),
    encodeBytes32(memoHash),
    encodeBool(requireBuyerRelease),
    encodeUint256(agentId),
  ].join('');
}

export function encodePayInvoiceInstant(invoiceId) {
  return `${SELECTORS.payInvoiceInstant}${encodeUint256(invoiceId)}`;
}

export function encodeFundEscrow(invoiceId) {
  return `${SELECTORS.fundEscrow}${encodeUint256(invoiceId)}`;
}

export function encodeReleaseEscrow(invoiceId) {
  return `${SELECTORS.releaseEscrow}${encodeUint256(invoiceId)}`;
}

export function encodeRefundExpired(invoiceId) {
  return `${SELECTORS.refundExpired}${encodeUint256(invoiceId)}`;
}

export function encodeCancelInvoice(invoiceId) {
  return `${SELECTORS.cancelInvoice}${encodeUint256(invoiceId)}`;
}

export function computeMemoHash({ memo, merchant, amountRaw, currency = 'tUSD8', agentId = '0' }) {
  const canonicalPayload = JSON.stringify({
    app: 'PayPulse',
    currency,
    merchant: merchant.toLowerCase(),
    amountRaw: String(amountRaw),
    agentId: String(agentId || '0'),
    memo: String(memo || '').trim(),
  });
  return keccak256(canonicalPayload);
}

/**
 * Build a complete bundle of EVM calldata payloads for an invoice, ready for MetaMask eth_sendTransaction
 * or CLI/Foundry/cast inspection.
 */
export function buildInvoiceCalldataBundle(invoice, escrowAddress) {
  const spender = isValidAddress(escrowAddress) ? escrowAddress : ZERO_ADDRESS;
  const hasAgent = BigInt(invoice.agentId || 0) > 0n;

  return {
    tokenAddress: invoice.token,
    escrowAddress: spender,
    directTransferCalldata: encodeTransfer(invoice.merchant, invoice.amountRaw),
    approveCalldata: encodeApprove(spender, invoice.amountRaw),
    createInvoiceCalldata: hasAgent
      ? encodeCreateInvoiceWithAgent({
          token: invoice.token,
          amountRaw: invoice.amountRaw,
          expiry: invoice.expiry,
          memoHash: invoice.memoHash,
          requireBuyerRelease: invoice.requireBuyerRelease,
          agentId: invoice.agentId,
        })
      : encodeCreateInvoice({
          token: invoice.token,
          amountRaw: invoice.amountRaw,
          expiry: invoice.expiry,
          memoHash: invoice.memoHash,
          requireBuyerRelease: invoice.requireBuyerRelease,
        }),
    payInvoiceInstantCalldata: encodePayInvoiceInstant(invoice.onchainId),
    fundEscrowCalldata: encodeFundEscrow(invoice.onchainId),
    releaseEscrowCalldata: encodeReleaseEscrow(invoice.onchainId),
    refundExpiredCalldata: encodeRefundExpired(invoice.onchainId),
    cancelInvoiceCalldata: encodeCancelInvoice(invoice.onchainId),
  };
}

export const ERC20_ABI = [
  'function approve(address spender, uint256 value) external returns (bool)',
  'function transfer(address to, uint256 value) external returns (bool)',
  'function transferFrom(address from, address to, uint256 value) external returns (bool)',
  'function balanceOf(address account) external view returns (uint256)',
  'function allowance(address owner, address spender) external view returns (uint256)',
  'function decimals() external view returns (uint8)',
  'function symbol() external view returns (string)',
];

export const ERC8004_REGISTRY_ABI = [
  'function ownerOf(uint256 agentId) external view returns (address)',
];

export const PAYPULSE_ESCROW_ABI = [
  'constructor(address _defaultToken, address _identityRegistry)',
  'function createInvoice(address token, uint256 amount, uint64 expiry, bytes32 memoHash, bool requireBuyerRelease) external returns (uint256)',
  'function createInvoiceWithAgent(address token, uint256 amount, uint64 expiry, bytes32 memoHash, bool requireBuyerRelease, uint256 agentId) external returns (uint256)',
  'function payInvoiceInstant(uint256 invoiceId) external',
  'function fundEscrow(uint256 invoiceId) external',
  'function releaseEscrow(uint256 invoiceId) external',
  'function refundExpired(uint256 invoiceId) external',
  'function cancelInvoice(uint256 invoiceId) external',
  'function getInvoice(uint256 invoiceId) external view returns (tuple(uint256 id, address merchant, address payer, address token, uint256 amount, uint64 createdAt, uint64 expiry, bytes32 memoHash, uint256 agentId, bool requireBuyerRelease, uint8 status))',
  'function isExpired(uint256 invoiceId) external view returns (bool)',
  'event InvoiceCreated(uint256 indexed invoiceId, address indexed merchant, address indexed token, uint256 amount, uint64 expiry, bytes32 memoHash, bool requireBuyerRelease, uint256 agentId)',
  'event InvoicePaid(uint256 indexed invoiceId, address indexed merchant, address indexed payer, address token, uint256 amount, uint256 agentId, bool viaEscrow)',
  'event EscrowFunded(uint256 indexed invoiceId, address indexed merchant, address indexed payer, address token, uint256 amount, uint64 expiry)',
  'event EscrowReleased(uint256 indexed invoiceId, address indexed merchant, address indexed payer, address token, uint256 amount)',
  'event EscrowRefunded(uint256 indexed invoiceId, address indexed payer, address token, uint256 amount)',
  'event InvoiceCancelled(uint256 indexed invoiceId, address indexed merchant)',
];
