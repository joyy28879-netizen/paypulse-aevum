import fs from 'node:fs';
import path from 'node:path';

/**
 * Verified QDay Aevum Testnet defaults (from official qday.io & DoraHacks documentation).
 * Every parameter can be overridden via environment variables (.env) or UI Settings.
 */
export const DEFAULT_AEVUM_CONFIG = Object.freeze({
  networkName: 'QDay Aevum Testnet',
  chainId: 44005,
  chainIdHex: '0xabe5',
  rpcUrl: 'https://rpc-test.qday.info',
  wsUrl: 'wss://rpc-test.qday.info',
  explorerUrl: 'https://explorer-test.qday.info',
  nativeCurrency: {
    name: 'Test QDay',
    symbol: 'tQDAY',
    decimals: 18,
  },
  tusd8Address: '0x456569838f1d43009A91ebA4263147Afd7233483',
  tusd8Symbol: 'tUSD8',
  tusd8Decimals: 6,
  faucetAddress: '0xE5074CBbd046AFb491EB8692abD6cF7ECCC6dEE5',
  erc8004RegistryAddress: '0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b',
  escrowContractAddress: '',
});

/**
 * Lightweight zero-dependency .env parser.
 * Does not overwrite variables already set in process.env.
 */
export function loadDotEnv(rootDir = process.cwd()) {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;

  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function getRuntimeConfig(env = process.env) {
  const parsedChainId = Number.parseInt(env.AEVUM_CHAIN_ID || String(DEFAULT_AEVUM_CONFIG.chainId), 10);
  const chainId = Number.isFinite(parsedChainId) && parsedChainId > 0
    ? parsedChainId
    : DEFAULT_AEVUM_CONFIG.chainId;

  const parsedDecimals = Number.parseInt(env.TUSD8_DECIMALS || String(DEFAULT_AEVUM_CONFIG.tusd8Decimals), 10);
  const tusd8Decimals = Number.isFinite(parsedDecimals) && parsedDecimals >= 0 && parsedDecimals <= 18
    ? parsedDecimals
    : DEFAULT_AEVUM_CONFIG.tusd8Decimals;

  return {
    port: Number.parseInt(env.PORT || '3000', 10) || 3000,
    host: env.HOST || '0.0.0.0',
    networkName: env.AEVUM_NETWORK_NAME || DEFAULT_AEVUM_CONFIG.networkName,
    chainId,
    chainIdHex: `0x${chainId.toString(16)}`,
    rpcUrl: (env.AEVUM_RPC_URL || DEFAULT_AEVUM_CONFIG.rpcUrl).replace(/\/+$/, ''),
    wsUrl: (env.AEVUM_WS_URL || DEFAULT_AEVUM_CONFIG.wsUrl).replace(/\/+$/, ''),
    explorerUrl: (env.AEVUM_EXPLORER_URL || DEFAULT_AEVUM_CONFIG.explorerUrl).replace(/\/+$/, ''),
    nativeCurrency: DEFAULT_AEVUM_CONFIG.nativeCurrency,
    tusd8Address: env.TUSD8_ADDRESS || DEFAULT_AEVUM_CONFIG.tusd8Address,
    tusd8Symbol: env.TUSD8_SYMBOL || DEFAULT_AEVUM_CONFIG.tusd8Symbol,
    tusd8Decimals,
    faucetAddress: env.FAUCET_ADDRESS || DEFAULT_AEVUM_CONFIG.faucetAddress,
    erc8004RegistryAddress: env.ERC8004_REGISTRY_ADDRESS || DEFAULT_AEVUM_CONFIG.erc8004RegistryAddress,
    escrowContractAddress: env.PAYPULSE_CONTRACT_ADDRESS || DEFAULT_AEVUM_CONFIG.escrowContractAddress,
  };
}
