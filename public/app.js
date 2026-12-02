(() => {
  'use strict';

  const STORAGE_KEY = 'paypulse_aevum_settings_v1';

  const state = {
    serverDefaults: null,
    settings: null,
    demoAddresses: {
      merchant: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      payer: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
    },
    walletAccount: null,
    walletChainId: null,
    invoices: [],
    selectedInvoiceId: null,
    contractSource: '',
  };

  const $ = (id) => document.getElementById(id);

  function shortAddr(addr) {
    if (!addr || addr.length < 12) return addr || '—';
    return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  }

  function formatTimestamp(sec) {
    if (!sec) return '—';
    return new Date(sec * 1000).toLocaleString();
  }

  function formatRemaining(expirySec) {
    const diff = expirySec - Math.floor(Date.now() / 1000);
    if (diff <= 0) return 'Expired';
    const hours = Math.floor(diff / 3600);
    const mins = Math.floor((diff % 3600) / 60);
    if (hours >= 24) {
      const days = Math.floor(hours / 24);
      return `${days}d ${hours % 24}h left`;
    }
    return hours > 0 ? `${hours}h ${mins}m left` : `${Math.max(mins, 1)}m left`;
  }

  function showToast(message, type = 'ok') {
    const el = $('toast');
    el.textContent = message;
    el.className = `toast toast-${type}`;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.classList.add('hidden');
    }, 5200);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    if (!res.ok) {
      throw new Error(json.error || `Request failed (${res.status})`);
    }
    return json;
  }

  function loadSettings(defaults) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        return { ...defaults, ...saved };
      }
    } catch {
      // ignore corrupted storage
    }
    return { ...defaults };
  }

  function saveSettings(next) {
    state.settings = { ...state.serverDefaults, ...next };
    state.settings.chainId = Number(state.settings.chainId) || 44005;
    state.settings.chainIdHex = `0x${state.settings.chainId.toString(16)}`;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
    updateNetworkLabels();
  }

  function updateNetworkLabels() {
    const cfg = state.settings;
    if (!cfg) return;
    $('statWalletNetwork').textContent = `Chain ${cfg.chainId} (${cfg.networkName})`;
    $('footerContracts').textContent = `${cfg.tusd8Symbol}: ${shortAddr(cfg.tusd8Address)} · Chain ID: ${cfg.chainId}`;
    $('faucetExplorerLink').href = `${cfg.explorerUrl}/address/${cfg.faucetAddress}`;
  }

  function renderMemoFingerprintSvg(memoHash) {
    const hex = (memoHash || '0x0').replace(/^0x/, '').padEnd(64, '0');
    const cells = [];
    const size = 7;
    const cellPx = 10;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < 4; x++) {
        const idx = (y * 4 + x) % 64;
        const val = parseInt(hex[idx], 16);
        if (val % 2 === 1) {
          const fill = val > 9 ? '#34d399' : '#38bdf8';
          cells.push(`<rect x="${x * cellPx}" y="${y * cellPx}" width="${cellPx - 1}" height="${cellPx - 1}" rx="2" fill="${fill}"/>`);
          const mirrorX = size - 1 - x;
          if (mirrorX !== x) {
            cells.push(`<rect x="${mirrorX * cellPx}" y="${y * cellPx}" width="${cellPx - 1}" height="${cellPx - 1}" rx="2" fill="${fill}"/>`);
          }
        }
      }
    }
    return `<svg viewBox="0 0 ${size * cellPx} ${size * cellPx}" width="76" height="76" aria-label="Payment fingerprint">${cells.join('')}</svg>`;
  }

  function switchTab(tabName) {
    document.querySelectorAll('.tab').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
  }

  async function checkRpcStatus() {
    const cfg = state.settings;
    const dot = $('rpcDot');
    const label = $('rpcStatusText');
    dot.className = 'dot dot-warn';
    label.textContent = 'Pinging Aevum RPC…';

    try {
      const payload = {
        rpcUrl: cfg.rpcUrl,
        expectedChainId: cfg.chainId,
        tusd8Address: cfg.tusd8Address,
        erc8004RegistryAddress: cfg.erc8004RegistryAddress,
      };
      if (state.walletAccount) {
        payload.account = state.walletAccount;
      }

      const data = await api('/api/rpc/status', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (data.reachable) {
        dot.className = 'dot dot-ok';
        label.textContent = `Aevum #${data.blockNumber.toLocaleString()} · Chain ${data.chainId} (${data.latencyMs}ms)`;
        if (data.tusd8Balance !== undefined) {
          $('statWalletBalance').textContent = `${data.tusd8Balance} ${cfg.tusd8Symbol}`;
        }
      } else {
        dot.className = 'dot dot-err';
        label.textContent = 'Aevum RPC Unreachable (Sandbox Ready)';
      }
    } catch {
      dot.className = 'dot dot-err';
      label.textContent = 'RPC Offline (Sandbox Ready)';
    }
  }

  async function ensureAevumNetwork() {
    if (!window.ethereum) throw new Error('No EIP-1193 wallet detected (install MetaMask)');
    const cfg = state.settings;
    try {
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: cfg.chainIdHex }],
      });
    } catch (err) {
      if (err && err.code === 4902) {
        await window.ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: cfg.chainIdHex,
              chainName: cfg.networkName,
              nativeCurrency: cfg.nativeCurrency,
              rpcUrls: [cfg.rpcUrl],
              blockExplorerUrls: [cfg.explorerUrl],
            },
          ],
        });
      } else {
        throw err;
      }
    }
  }

  async function connectWallet() {
    if (!window.ethereum) {
      showToast('No browser wallet found. You can test every flow immediately using the Sandbox Simulator.', 'err');
      return;
    }
    try {
      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
      if (!accounts || accounts.length === 0) return;
      state.walletAccount = accounts[0];
      await ensureAevumNetwork();
      state.walletChainId = await window.ethereum.request({ method: 'eth_chainId' });

      $('walletBtn').textContent = `● ${shortAddr(state.walletAccount)}`;
      if (!$('invMerchant').value || $('invMerchant').value === state.demoAddresses.merchant) {
        $('invMerchant').value = state.walletAccount;
      }
      showToast(`Connected ${shortAddr(state.walletAccount)} on ${state.settings.networkName}`);
      await checkRpcStatus();
    } catch (err) {
      showToast(err.message || 'Wallet connection cancelled', 'err');
    }
  }

  async function loadInvoices(selectId = null) {
    const status = $('ledgerFilter').value;
    const qs = new URLSearchParams();
    if (status && status !== 'all') qs.set('status', status);
    if (state.settings && state.settings.escrowContractAddress) {
      qs.set('escrow', state.settings.escrowContractAddress);
    }
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const data = await api(`/api/invoices${query}`);
    state.invoices = data.invoices || [];

    // Update KPI cards
    const s = data.stats;
    const sym = state.settings.tusd8Symbol;
    $('statSettled').textContent = `${s.settledVolume} ${sym}`;
    $('statPaidCount').textContent = `${s.counts.Paid || 0} paid invoices`;
    $('statEscrowed').textContent = `${s.escrowedVolume} ${sym}`;
    $('statEscrowCount').textContent = `${s.counts.EscrowFunded || 0} active escrows`;
    $('statOpenCount').textContent = String(s.counts.Open || 0);
    $('statTotalCount').textContent = `${s.counts.total || 0} total created`;

    if (selectId) {
      state.selectedInvoiceId = selectId;
    } else if (!state.selectedInvoiceId || !state.invoices.some((i) => i.id === state.selectedInvoiceId)) {
      state.selectedInvoiceId = state.invoices[0]?.id || null;
    }

    renderPayerSelect();
    renderLedger();
    renderSelectedInvoiceViews();
  }

  function getSelectedInvoice() {
    return state.invoices.find((i) => i.id === state.selectedInvoiceId) || null;
  }

  function renderPayerSelect() {
    const sel = $('payerInvoiceSelect');
    sel.innerHTML = '';
    for (const inv of state.invoices) {
      const opt = document.createElement('option');
      opt.value = inv.id;
      const mode = inv.requireBuyerRelease ? 'Escrow' : 'Instant';
      opt.textContent = `${inv.id} · ${inv.amount} ${inv.tokenSymbol} · ${mode} · [${inv.status}]`;
      if (inv.id === state.selectedInvoiceId) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function renderSelectedInvoiceViews() {
    const inv = getSelectedInvoice();
    renderMerchantPreview(inv);
    renderPayerCheckout(inv);
    renderAbiInspector(inv);
  }

  function renderMerchantPreview(inv) {
    if (!inv) {
      $('merchantPreviewEmpty').classList.remove('hidden');
      $('merchantPreviewBody').classList.add('hidden');
      $('merchantPreviewId').textContent = '—';
      return;
    }

    $('merchantPreviewEmpty').classList.add('hidden');
    $('merchantPreviewBody').classList.remove('hidden');
    $('merchantPreviewId').textContent = `${inv.id} (#${inv.onchainId})`;
    $('merchantFingerprintSvg').innerHTML = renderMemoFingerprintSvg(inv.memoHash);
    $('merchantPreviewAmount').textContent = `${inv.amount} ${inv.tokenSymbol}`;
    $('merchantPreviewMemo').textContent = inv.memo;

    const modeBadge = $('merchantPreviewMode');
    modeBadge.textContent = inv.requireBuyerRelease ? '🛡 Milestone Escrow' : '⚡ Instant Checkout';
    modeBadge.className = `badge ${inv.requireBuyerRelease ? 'status-EscrowFunded' : 'status-Open'}`;

    const statusBadge = $('merchantPreviewStatus');
    statusBadge.textContent = inv.status;
    statusBadge.className = `badge status-${inv.status}`;

    const agentBadge = $('merchantPreviewAgent');
    if (inv.agentId && inv.agentId !== '0') {
      agentBadge.textContent = `ERC-8004 Agent #${inv.agentId}`;
      agentBadge.classList.remove('hidden');
    } else {
      agentBadge.classList.add('hidden');
    }

    $('merchantPaymentLink').value = inv.paymentLink;
    $('merchantEip681').value = inv.eip681Uri;
    $('merchantCreateCalldata').textContent = inv.calldata.createInvoiceCalldata;
    $('cancelInvoiceBtn').disabled = inv.status !== 'Open';
  }

  function renderPayerCheckout(inv) {
    if (!inv) return;
    $('payerInvoiceTitle').textContent = `${inv.id} · ${inv.requireBuyerRelease ? 'Escrow Checkout' : 'Instant Checkout'}`;
    const badge = $('payerStatusBadge');
    badge.textContent = inv.status;
    badge.className = `badge status-${inv.status}`;

    $('payerAmount').textContent = `${inv.amount} ${inv.tokenSymbol}`;
    $('payerAmountRaw').textContent = `${inv.amountRaw} raw units (${inv.decimals} decimals) · ${inv.token}`;
    $('payerMode').textContent = inv.requireBuyerRelease
      ? 'Buyer-Protected Milestone Escrow (requireBuyerRelease = true)'
      : 'Instant Direct Merchant Settlement (requireBuyerRelease = false)';
    $('payerMerchant').textContent = inv.merchant;
    $('payerBuyer').textContent = inv.payer || 'Unassigned (awaiting payer)';
    $('payerExpiry').textContent = `${formatTimestamp(inv.expiry)} (${formatRemaining(inv.expiry)})`;
    $('payerMemo').textContent = inv.memo;
    $('payerMemoHash').textContent = inv.memoHash;

    const agentBtn = $('verifyAgentBtn');
    if (inv.agentId && inv.agentId !== '0') {
      $('payerAgentStatus').textContent = `Bound to Agent #${inv.agentId}`;
      agentBtn.classList.remove('hidden');
    } else {
      $('payerAgentStatus').textContent = 'Standard Merchant (no ERC-8004 ID)';
      agentBtn.classList.add('hidden');
    }

    // Sandbox buttons enablement
    const isOpen = inv.status === 'Open';
    const isFunded = inv.status === 'EscrowFunded';
    $('simPayBtn').classList.toggle('hidden', inv.requireBuyerRelease);
    $('simFundBtn').classList.toggle('hidden', !inv.requireBuyerRelease);
    $('simReleaseBtn').classList.toggle('hidden', !inv.requireBuyerRelease);
    $('simRefundBtn').classList.toggle('hidden', !inv.requireBuyerRelease);

    $('simPayBtn').disabled = !isOpen || inv.expired;
    $('simFundBtn').disabled = !isOpen || inv.expired;
    $('simReleaseBtn').disabled = !isFunded;
    $('simRefundBtn').disabled = !isFunded;

    // Wallet buttons
    $('walletDirectPayBtn').classList.toggle('hidden', inv.requireBuyerRelease);
    $('walletDirectPayBtn').disabled = !isOpen || inv.expired;
    const escrowActionBtn = $('walletEscrowActionBtn');
    if (!inv.requireBuyerRelease) {
      escrowActionBtn.textContent = 'Step 2: payInvoiceInstant()';
      escrowActionBtn.disabled = !isOpen || inv.expired;
      $('payerActiveCalldata').textContent = inv.calldata.payInvoiceInstantCalldata;
      $('payerCalldataLabel').textContent = 'payInvoiceInstant(uint256)';
    } else if (isOpen) {
      escrowActionBtn.textContent = 'Step 2: fundEscrow()';
      escrowActionBtn.disabled = inv.expired;
      $('payerActiveCalldata').textContent = inv.calldata.fundEscrowCalldata;
      $('payerCalldataLabel').textContent = 'fundEscrow(uint256)';
    } else if (isFunded) {
      escrowActionBtn.textContent = 'Step 2: releaseEscrow()';
      escrowActionBtn.disabled = false;
      $('payerActiveCalldata').textContent = inv.calldata.releaseEscrowCalldata;
      $('payerCalldataLabel').textContent = 'releaseEscrow(uint256)';
    } else {
      escrowActionBtn.textContent = `Settled (${inv.status})`;
      escrowActionBtn.disabled = true;
      $('payerActiveCalldata').textContent = inv.calldata.directTransferCalldata;
      $('payerCalldataLabel').textContent = 'Finalized';
    }
    $('walletApproveBtn').disabled = !isOpen || inv.expired;

    // Timeline
    const timeline = $('payerTimeline');
    timeline.innerHTML = '';
    for (const item of inv.history || []) {
      const div = document.createElement('div');
      div.className = 'timeline-item';
      const txHtml = item.txHash
        ? item.simulated
          ? `Sandbox Tx: <span class="mono">${shortAddr(item.txHash)}</span>`
          : `On-chain Tx: <a class="link mono" target="_blank" rel="noopener" href="${state.settings.explorerUrl}/tx/${item.txHash}">${shortAddr(item.txHash)} ↗</a>`
        : 'Off-chain invoice prepared';

      div.innerHTML = `
        <div class="timeline-top">
          <span>${item.event}</span>
          <span class="muted small">${formatTimestamp(item.timestamp)}</span>
        </div>
        <div class="timeline-meta">Actor: <span class="mono">${shortAddr(item.actor)}</span> · ${txHtml}</div>
      `;
      timeline.appendChild(div);
    }
  }

  function renderLedger() {
    const tbody = $('ledgerBody');
    tbody.innerHTML = '';
    if (state.invoices.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td colspan="7" class="muted">No invoices match the current filter.</td>`;
      tbody.appendChild(tr);
      return;
    }

    for (const inv of state.invoices) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="mono"><strong>${inv.id}</strong></td>
        <td>${inv.requireBuyerRelease ? '🛡 Escrow' : '⚡ Instant'}</td>
        <td class="mono">${inv.amount} ${inv.tokenSymbol}</td>
        <td class="mono">${shortAddr(inv.merchant)}</td>
        <td class="mono">${inv.agentId !== '0' ? `#${inv.agentId}` : '—'}</td>
        <td><span class="badge status-${inv.status}">${inv.status}</span></td>
        <td>
          <button class="btn btn-xs btn-secondary" data-open-checkout="${inv.id}">Checkout</button>
          <button class="btn btn-xs btn-ghost" data-inspect-abi="${inv.id}">ABI</button>
        </td>
      `;
      tbody.appendChild(tr);
    }
  }

  function renderAbiInspector(inv) {
    const list = $('abiInspectorList');
    if (!inv) {
      $('abiInvoiceLabel').textContent = '—';
      list.innerHTML = '<div class="muted small">Select an invoice to inspect its ABI-encoded EVM calldata.</div>';
      return;
    }
    $('abiInvoiceLabel').textContent = `${inv.id} · On-Chain #${inv.onchainId}`;
    const entries = [
      ['ERC20.approve(spender, amount)', inv.calldata.approveCalldata],
      ['ERC20.transfer(merchant, amount)', inv.calldata.directTransferCalldata],
      [inv.agentId !== '0' ? 'PayPulseEscrow.createInvoiceWithAgent(...)' : 'PayPulseEscrow.createInvoice(...)', inv.calldata.createInvoiceCalldata],
      ['PayPulseEscrow.payInvoiceInstant(id)', inv.calldata.payInvoiceInstantCalldata],
      ['PayPulseEscrow.fundEscrow(id)', inv.calldata.fundEscrowCalldata],
      ['PayPulseEscrow.releaseEscrow(id)', inv.calldata.releaseEscrowCalldata],
      ['PayPulseEscrow.refundExpired(id)', inv.calldata.refundExpiredCalldata],
    ];
    list.innerHTML = entries
      .map(
        ([name, data]) => `
        <div>
          <div class="abi-entry-head">
            <strong class="mono">${name}</strong>
            <button type="button" class="btn btn-xs btn-ghost" data-copy-raw="${data}">Copy</button>
          </div>
          <div class="code-box mono">${data}</div>
        </div>
      `
      )
      .join('');
  }

  async function sendWalletTx({ to, data }) {
    if (!window.ethereum) throw new Error('Install MetaMask or an EIP-1193 wallet first');
    if (!state.walletAccount) await connectWallet();
    await ensureAevumNetwork();
    return window.ethereum.request({
      method: 'eth_sendTransaction',
      params: [{ from: state.walletAccount, to, data }],
    });
  }

  function requireEscrowContractConfigured() {
    const addr = state.settings.escrowContractAddress;
    if (!addr || !/^0x[0-9a-fA-F]{40}$/.test(addr)) {
      throw new Error('Set your deployed PayPulseEscrow contract address in ⚙ Settings first (or use Direct tUSD8 Transfer / Sandbox Simulator).');
    }
    return addr;
  }

  async function runInvoiceTransition(action, payload = {}) {
    const inv = getSelectedInvoice();
    if (!inv) return;
    const res = await api(`/api/invoices/${encodeURIComponent(inv.id)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        escrowContractAddress: state.settings.escrowContractAddress || undefined,
      }),
    });
    await loadInvoices(res.invoice.id);
    return res.invoice;
  }

  function openSettingsModal() {
    const cfg = state.settings;
    $('cfgNetworkName').value = cfg.networkName;
    $('cfgChainId').value = cfg.chainId;
    $('cfgRpcUrl').value = cfg.rpcUrl;
    $('cfgExplorerUrl').value = cfg.explorerUrl;
    $('cfgTusd8').value = cfg.tusd8Address;
    $('cfgRegistry').value = cfg.erc8004RegistryAddress;
    $('cfgEscrow').value = cfg.escrowContractAddress || '';
    $('settingsModal').classList.remove('hidden');
  }

  function closeSettingsModal() {
    $('settingsModal').classList.add('hidden');
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('rpcStatusBtn').addEventListener('click', checkRpcStatus);
    $('walletBtn').addEventListener('click', connectWallet);
    $('settingsBtn').addEventListener('click', openSettingsModal);
    $('closeSettingsBtn').addEventListener('click', closeSettingsModal);
    $('settingsBackdrop').addEventListener('click', closeSettingsModal);

    $('resetSettingsBtn').addEventListener('click', () => {
      localStorage.removeItem(STORAGE_KEY);
      saveSettings(state.serverDefaults);
      openSettingsModal();
      showToast('Restored verified QDay Aevum Testnet defaults');
    });

    $('settingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      saveSettings({
        networkName: $('cfgNetworkName').value.trim(),
        chainId: Number($('cfgChainId').value),
        rpcUrl: $('cfgRpcUrl').value.trim(),
        explorerUrl: $('cfgExplorerUrl').value.trim(),
        tusd8Address: $('cfgTusd8').value.trim(),
        erc8004RegistryAddress: $('cfgRegistry').value.trim(),
        escrowContractAddress: $('cfgEscrow').value.trim(),
      });
      closeSettingsModal();
      showToast('Settings saved');
      await Promise.all([checkRpcStatus(), loadInvoices(state.selectedInvoiceId)]);
    });

    $('useWalletMerchantBtn').addEventListener('click', () => {
      if (state.walletAccount) {
        $('invMerchant').value = state.walletAccount;
      } else {
        $('invMerchant').value = state.demoAddresses.merchant;
        showToast('Wallet not connected — filled demo merchant address');
      }
    });

    // Create Invoice
    $('createInvoiceForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const mode = document.querySelector('input[name="settlementMode"]:checked').value;
        const expirySeconds = Number($('invExpiryPreset').value) || 86400;
        const res = await api('/api/invoices', {
          method: 'POST',
          body: JSON.stringify({
            merchant: $('invMerchant').value.trim(),
            amount: $('invAmount').value.trim(),
            expirySeconds,
            memo: $('invMemo').value.trim(),
            requireBuyerRelease: mode === 'escrow',
            agentId: $('invAgentId').value.trim() || '0',
            token: state.settings.tusd8Address,
            escrowContractAddress: state.settings.escrowContractAddress || undefined,
          }),
        });
        await loadInvoices(res.invoice.id);
        showToast(`Created ${res.invoice.id} (${res.invoice.amount} ${res.invoice.tokenSymbol})`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('openPayerViewBtn').addEventListener('click', () => {
      switchTab('payer');
    });

    $('cancelInvoiceBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        await runInvoiceTransition('cancel', { actor: inv.merchant, simulated: true });
        showToast(`Cancelled ${inv.id}`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('submitCreateOnchainBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        const escrow = requireEscrowContractConfigured();
        const txHash = await sendWalletTx({ to: escrow, data: inv.calldata.createInvoiceCalldata });
        showToast(`Submitted createInvoice tx: ${shortAddr(txHash)}`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    // Payer select & refresh
    $('payerInvoiceSelect').addEventListener('change', (e) => {
      state.selectedInvoiceId = e.target.value;
      renderSelectedInvoiceViews();
    });

    $('refreshInvoiceBtn').addEventListener('click', () => loadInvoices(state.selectedInvoiceId));
    $('refreshLedgerBtn').addEventListener('click', () => loadInvoices(state.selectedInvoiceId));
    $('ledgerFilter').addEventListener('change', () => loadInvoices(state.selectedInvoiceId));

    // Verify ERC-8004 Agent ID via Aevum RPC
    $('verifyAgentBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        const res = await api('/api/rpc/status', {
          method: 'POST',
          body: JSON.stringify({
            rpcUrl: state.settings.rpcUrl,
            erc8004RegistryAddress: state.settings.erc8004RegistryAddress,
            agentId: inv.agentId,
          }),
        });
        if (!res.reachable) {
          showToast('Aevum RPC unreachable right now — could not verify ERC-8004 registry live.', 'err');
          return;
        }
        const owner = res.erc8004?.owner;
        if (owner && owner.toLowerCase() === inv.merchant.toLowerCase()) {
          $('payerAgentStatus').textContent = `✓ Verified Agent #${inv.agentId} matches merchant`;
          showToast(`ERC-8004 Confirmation of Payee verified for Agent #${inv.agentId}`);
        } else if (owner) {
          $('payerAgentStatus').textContent = `⚠ Agent #${inv.agentId} owner is ${shortAddr(owner)} (mismatch)`;
          showToast(`Agent #${inv.agentId} owner (${shortAddr(owner)}) does not match merchant`, 'err');
        } else {
          $('payerAgentStatus').textContent = `Agent #${inv.agentId} not yet minted on Aevum testnet registry`;
          showToast(`Agent #${inv.agentId} has no registered owner on Aevum ERC-8004 registry`, 'err');
        }
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    // Wallet Execution Buttons
    $('walletDirectPayBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        const txHash = await sendWalletTx({
          to: inv.token,
          data: inv.calldata.directTransferCalldata,
        });
        await runInvoiceTransition('pay', {
          payer: state.walletAccount,
          txHash,
          simulated: false,
        });
        showToast(`On-chain tUSD8 transfer sent: ${shortAddr(txHash)}`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('walletApproveBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        requireEscrowContractConfigured();
        const txHash = await sendWalletTx({
          to: inv.token,
          data: inv.calldata.approveCalldata,
        });
        showToast(`Approved tUSD8 allowance tx: ${shortAddr(txHash)}`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('walletEscrowActionBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        const escrow = requireEscrowContractConfigured();
        let action = 'pay';
        let data = inv.calldata.payInvoiceInstantCalldata;
        if (inv.requireBuyerRelease && inv.status === 'Open') {
          action = 'fund';
          data = inv.calldata.fundEscrowCalldata;
        } else if (inv.requireBuyerRelease && inv.status === 'EscrowFunded') {
          action = 'release';
          data = inv.calldata.releaseEscrowCalldata;
        }
        const txHash = await sendWalletTx({ to: escrow, data });
        await runInvoiceTransition(action, {
          payer: state.walletAccount,
          actor: state.walletAccount,
          txHash,
          simulated: false,
        });
        showToast(`Submitted ${action} transaction: ${shortAddr(txHash)}`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    // Sandbox Simulator Buttons
    $('simPayBtn').addEventListener('click', async () => {
      try {
        const updated = await runInvoiceTransition('pay', {
          payer: state.walletAccount || state.demoAddresses.payer,
          simulated: true,
        });
        showToast(`Instant checkout settled for ${updated.id} (${updated.amount} ${updated.tokenSymbol})`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('simFundBtn').addEventListener('click', async () => {
      try {
        const updated = await runInvoiceTransition('fund', {
          payer: state.walletAccount || state.demoAddresses.payer,
          simulated: true,
        });
        showToast(`Escrow funded for ${updated.id} — awaiting buyer release`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('simReleaseBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        const updated = await runInvoiceTransition('release', {
          actor: inv.payer,
          simulated: true,
        });
        showToast(`Escrow released to merchant for ${updated.id}!`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('simRefundBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        const updated = await runInvoiceTransition('refund', {
          actor: inv.payer,
          simulated: true,
          simulateExpired: true,
        });
        showToast(`Simulated expiry reached — refunded ${updated.amount} ${updated.tokenSymbol} to buyer`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    // Receipt Download
    $('downloadReceiptBtn').addEventListener('click', async () => {
      const inv = getSelectedInvoice();
      if (!inv) return;
      try {
        const receipt = await api(`/api/invoices/${encodeURIComponent(inv.id)}/receipt`);
        const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${inv.id}-paypulse-receipt.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`Downloaded cryptographic receipt for ${inv.id}`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    // Copy buttons (delegated)
    document.addEventListener('click', async (e) => {
      const copyTarget = e.target.closest('[data-copy]');
      if (copyTarget) {
        const input = $(copyTarget.dataset.copy);
        if (input) {
          await navigator.clipboard.writeText(input.value);
          showToast('Copied to clipboard');
        }
        return;
      }

      const copyRaw = e.target.closest('[data-copy-raw]');
      if (copyRaw) {
        await navigator.clipboard.writeText(copyRaw.dataset.copyRaw);
        showToast('Copied calldata to clipboard');
        return;
      }

      const openCheckout = e.target.closest('[data-open-checkout]');
      if (openCheckout) {
        state.selectedInvoiceId = openCheckout.dataset.openCheckout;
        renderPayerSelect();
        renderSelectedInvoiceViews();
        switchTab('payer');
        return;
      }

      const inspectAbi = e.target.closest('[data-inspect-abi]');
      if (inspectAbi) {
        state.selectedInvoiceId = inspectAbi.dataset.inspectAbi;
        renderSelectedInvoiceViews();
        showToast(`Loaded ABI calldata for ${state.selectedInvoiceId}`);
      }
    });

    $('copyContractBtn').addEventListener('click', async () => {
      if (!state.contractSource) return;
      await navigator.clipboard.writeText(state.contractSource);
      showToast('Copied PayPulseEscrow.sol to clipboard');
    });
  }

  async function init() {
    bindEvents();

    const cfgRes = await api('/api/config');
    state.serverDefaults = cfgRes.network;
    state.demoAddresses = cfgRes.demoAddresses || state.demoAddresses;
    state.settings = loadSettings(cfgRes.network);

    $('invMerchant').value = state.demoAddresses.merchant;
    updateNetworkLabels();

    // Load Solidity source for ABI/Contract inspector
    fetch('/api/contract')
      .then((r) => r.text())
      .then((src) => {
        state.contractSource = src;
        $('contractSourceBox').textContent = src;
      })
      .catch(() => {
        $('contractSourceBox').textContent = '// Unable to load PayPulseEscrow.sol';
      });

    // Check URL deep-link params (?invoice=INV-0001&view=payer)
    const params = new URLSearchParams(window.location.search);
    const linkedInvoice = params.get('invoice');
    const linkedView = params.get('view');

    await loadInvoices(linkedInvoice);
    if (linkedView === 'payer' || linkedInvoice) {
      switchTab('payer');
    }

    checkRpcStatus();
  }

  init().catch((err) => {
    showToast(`Failed to initialize PayPulse: ${err.message}`, 'err');
  });
})();
