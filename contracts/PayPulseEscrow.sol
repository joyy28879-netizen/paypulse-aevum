// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title Minimal ERC-20 interface for tUSD8 and compatible stablecoins
interface IERC20 {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function decimals() external view returns (uint8);
}

/// @title Minimal ERC-8004 Identity Registry interface (Confirmation of Payee)
interface IERC8004IdentityRegistry {
    function ownerOf(uint256 agentId) external view returns (address);
}

/// @title PayPulseEscrow
/// @notice Stablecoin (tUSD8) invoice checkout & buyer-protected milestone escrow for QDay Aevum Testnet.
/// @dev Supports instant merchant settlement, buyer-released milestone escrow with expiry refunds,
///      safe ERC-20 transfers, strict non-reentrancy protection, and optional ERC-8004 agentId binding.
contract PayPulseEscrow {
    enum InvoiceStatus {
        Open,
        EscrowFunded,
        Paid,
        Refunded,
        Cancelled
    }

    struct Invoice {
        uint256 id;
        address merchant;
        address payer;
        address token;
        uint256 amount;
        uint64 createdAt;
        uint64 expiry;
        bytes32 memoHash;
        uint256 agentId;
        bool requireBuyerRelease;
        InvoiceStatus status;
    }

    // -------------------------------------------------------------------------
    // Storage
    // -------------------------------------------------------------------------

    /// @notice Default stablecoin token (e.g., Aevum Testnet tUSD8)
    address public immutable defaultToken;

    /// @notice Optional ERC-8004 Identity Registry for Confirmation of Payee checks
    address public immutable identityRegistry;

    /// @notice Monotonic invoice counter (1-indexed so 0 denotes non-existent)
    uint256 public nextInvoiceId = 1;

    /// @notice Mapping from invoice ID to Invoice metadata & settlement state
    mapping(uint256 => Invoice) private _invoices;

    /// @dev Simple, gas-efficient reentrancy guard (1 = unlocked, 2 = locked)
    uint256 private _reentrancyStatus = 1;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event InvoiceCreated(
        uint256 indexed invoiceId,
        address indexed merchant,
        address indexed token,
        uint256 amount,
        uint64 expiry,
        bytes32 memoHash,
        bool requireBuyerRelease,
        uint256 agentId
    );

    event InvoicePaid(
        uint256 indexed invoiceId,
        address indexed merchant,
        address indexed payer,
        address token,
        uint256 amount,
        uint256 agentId,
        bool viaEscrow
    );

    event EscrowFunded(
        uint256 indexed invoiceId,
        address indexed merchant,
        address indexed payer,
        address token,
        uint256 amount,
        uint64 expiry
    );

    event EscrowReleased(
        uint256 indexed invoiceId,
        address indexed merchant,
        address indexed payer,
        address token,
        uint256 amount
    );

    event EscrowRefunded(
        uint256 indexed invoiceId,
        address indexed payer,
        address token,
        uint256 amount
    );

    event InvoiceCancelled(
        uint256 indexed invoiceId,
        address indexed merchant
    );

    // -------------------------------------------------------------------------
    // Custom Errors
    // -------------------------------------------------------------------------

    error InvalidToken();
    error InvalidAmount();
    error InvalidExpiry();
    error InvoiceNotFound();
    error InvalidStatus(InvoiceStatus expected, InvoiceStatus actual);
    error WrongPaymentMode();
    error InvoiceExpired();
    error InvoiceNotExpired();
    error Unauthorized();
    error ReentrancyBlocked();
    error SafeTransferFailed();
    error AgentIdentityMismatch();

    // -------------------------------------------------------------------------
    // Modifiers
    // -------------------------------------------------------------------------

    modifier nonReentrant() {
        if (_reentrancyStatus == 2) revert ReentrancyBlocked();
        _reentrancyStatus = 2;
        _;
        _reentrancyStatus = 1;
    }

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    /// @param _defaultToken Default ERC-20 stablecoin address (Aevum tUSD8: 0x456569838f1d43009A91ebA4263147Afd7233483)
    /// @param _identityRegistry Optional ERC-8004 Identity Registry (Aevum: 0x4Aa5cb072f836ed0Bc7fb69E2861F13862B7Ba6b; address(0) to disable on-chain check)
    constructor(address _defaultToken, address _identityRegistry) {
        if (_defaultToken == address(0)) revert InvalidToken();
        defaultToken = _defaultToken;
        identityRegistry = _identityRegistry;
    }

    // -------------------------------------------------------------------------
    // Invoice Creation
    // -------------------------------------------------------------------------

    /// @notice Creates a new stablecoin invoice without an ERC-8004 agent ID.
    /// @param token ERC-20 token address (pass address(0) to use `defaultToken`, e.g., tUSD8).
    /// @param amount Invoice amount in token base units (6 decimals for tUSD8).
    /// @param expiry Unix timestamp after which unpaid invoices cannot be paid and funded escrows can be refunded.
    /// @param memoHash Keccak-256 hash of off-chain invoice / milestone metadata.
    /// @param requireBuyerRelease False for instant settlement, true for buyer-protected escrow.
    /// @return invoiceId Newly minted invoice ID.
    function createInvoice(
        address token,
        uint256 amount,
        uint64 expiry,
        bytes32 memoHash,
        bool requireBuyerRelease
    ) external returns (uint256 invoiceId) {
        return _createInvoice(token, amount, expiry, memoHash, requireBuyerRelease, 0);
    }

    /// @notice Creates a new stablecoin invoice bound to an optional ERC-8004 agent ID (Confirmation of Payee).
    /// @dev If `identityRegistry != address(0)` and `agentId != 0`, verifies `ownerOf(agentId) == msg.sender`.
    function createInvoiceWithAgent(
        address token,
        uint256 amount,
        uint64 expiry,
        bytes32 memoHash,
        bool requireBuyerRelease,
        uint256 agentId
    ) external returns (uint256 invoiceId) {
        return _createInvoice(token, amount, expiry, memoHash, requireBuyerRelease, agentId);
    }

    function _createInvoice(
        address token,
        uint256 amount,
        uint64 expiry,
        bytes32 memoHash,
        bool requireBuyerRelease,
        uint256 agentId
    ) internal returns (uint256 invoiceId) {
        address resolvedToken = token == address(0) ? defaultToken : token;
        if (resolvedToken == address(0)) revert InvalidToken();
        if (amount == 0) revert InvalidAmount();
        if (expiry <= block.timestamp) revert InvalidExpiry();

        if (agentId != 0 && identityRegistry != address(0)) {
            address registeredOwner = IERC8004IdentityRegistry(identityRegistry).ownerOf(agentId);
            if (registeredOwner != msg.sender) revert AgentIdentityMismatch();
        }

        invoiceId = nextInvoiceId++;

        _invoices[invoiceId] = Invoice({
            id: invoiceId,
            merchant: msg.sender,
            payer: address(0),
            token: resolvedToken,
            amount: amount,
            createdAt: uint64(block.timestamp),
            expiry: expiry,
            memoHash: memoHash,
            agentId: agentId,
            requireBuyerRelease: requireBuyerRelease,
            status: InvoiceStatus.Open
        });

        emit InvoiceCreated(
            invoiceId,
            msg.sender,
            resolvedToken,
            amount,
            expiry,
            memoHash,
            requireBuyerRelease,
            agentId
        );
    }

    // -------------------------------------------------------------------------
    // Instant Merchant Checkout
    // -------------------------------------------------------------------------

    /// @notice Pays an instant-mode invoice directly to the merchant in a single ERC-20 transferFrom.
    /// @param invoiceId Target invoice ID.
    function payInvoiceInstant(uint256 invoiceId) external nonReentrant {
        Invoice storage inv = _getExistingInvoice(invoiceId);
        if (inv.status != InvoiceStatus.Open) {
            revert InvalidStatus(InvoiceStatus.Open, inv.status);
        }
        if (inv.requireBuyerRelease) revert WrongPaymentMode();
        if (block.timestamp > inv.expiry) revert InvoiceExpired();

        // Checks-Effects-Interactions
        inv.payer = msg.sender;
        inv.status = InvoiceStatus.Paid;

        _safeTransferFrom(inv.token, msg.sender, inv.merchant, inv.amount);

        emit InvoicePaid(
            invoiceId,
            inv.merchant,
            msg.sender,
            inv.token,
            inv.amount,
            inv.agentId,
            false
        );
    }

    // -------------------------------------------------------------------------
    // Buyer-Protected Milestone Escrow
    // -------------------------------------------------------------------------

    /// @notice Locks stablecoins in contract escrow for a buyer-protected invoice.
    /// @param invoiceId Target invoice ID.
    function fundEscrow(uint256 invoiceId) external nonReentrant {
        Invoice storage inv = _getExistingInvoice(invoiceId);
        if (inv.status != InvoiceStatus.Open) {
            revert InvalidStatus(InvoiceStatus.Open, inv.status);
        }
        if (!inv.requireBuyerRelease) revert WrongPaymentMode();
        if (block.timestamp > inv.expiry) revert InvoiceExpired();

        // Checks-Effects-Interactions
        inv.payer = msg.sender;
        inv.status = InvoiceStatus.EscrowFunded;

        _safeTransferFrom(inv.token, msg.sender, address(this), inv.amount);

        emit EscrowFunded(
            invoiceId,
            inv.merchant,
            msg.sender,
            inv.token,
            inv.amount,
            inv.expiry
        );
    }

    /// @notice Releases escrowed funds to the merchant once the buyer approves delivery/milestone completion.
    /// @param invoiceId Target invoice ID.
    function releaseEscrow(uint256 invoiceId) external nonReentrant {
        Invoice storage inv = _getExistingInvoice(invoiceId);
        if (inv.status != InvoiceStatus.EscrowFunded) {
            revert InvalidStatus(InvoiceStatus.EscrowFunded, inv.status);
        }
        if (msg.sender != inv.payer) revert Unauthorized();

        // Checks-Effects-Interactions
        inv.status = InvoiceStatus.Paid;

        _safeTransfer(inv.token, inv.merchant, inv.amount);

        emit EscrowReleased(
            invoiceId,
            inv.merchant,
            inv.payer,
            inv.token,
            inv.amount
        );

        emit InvoicePaid(
            invoiceId,
            inv.merchant,
            inv.payer,
            inv.token,
            inv.amount,
            inv.agentId,
            true
        );
    }

    /// @notice Refunds escrowed funds back to the buyer after the invoice expiry has passed.
    /// @dev Funds are always returned strictly to `inv.payer`. Callable by the payer or merchant.
    /// @param invoiceId Target invoice ID.
    function refundExpired(uint256 invoiceId) external nonReentrant {
        Invoice storage inv = _getExistingInvoice(invoiceId);
        if (inv.status != InvoiceStatus.EscrowFunded) {
            revert InvalidStatus(InvoiceStatus.EscrowFunded, inv.status);
        }
        if (msg.sender != inv.payer && msg.sender != inv.merchant) {
            revert Unauthorized();
        }
        if (block.timestamp <= inv.expiry) revert InvoiceNotExpired();

        // Checks-Effects-Interactions
        inv.status = InvoiceStatus.Refunded;

        _safeTransfer(inv.token, inv.payer, inv.amount);

        emit EscrowRefunded(
            invoiceId,
            inv.payer,
            inv.token,
            inv.amount
        );
    }

    /// @notice Allows the merchant to cancel an unpaid open invoice.
    /// @param invoiceId Target invoice ID.
    function cancelInvoice(uint256 invoiceId) external {
        Invoice storage inv = _getExistingInvoice(invoiceId);
        if (inv.status != InvoiceStatus.Open) {
            revert InvalidStatus(InvoiceStatus.Open, inv.status);
        }
        if (msg.sender != inv.merchant) revert Unauthorized();

        inv.status = InvoiceStatus.Cancelled;

        emit InvoiceCancelled(invoiceId, msg.sender);
    }

    // -------------------------------------------------------------------------
    // View Helpers
    // -------------------------------------------------------------------------

    function getInvoice(uint256 invoiceId) external view returns (Invoice memory) {
        Invoice storage inv = _getExistingInvoice(invoiceId);
        return inv;
    }

    function isExpired(uint256 invoiceId) external view returns (bool) {
        Invoice storage inv = _getExistingInvoice(invoiceId);
        return block.timestamp > inv.expiry;
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _getExistingInvoice(uint256 invoiceId) internal view returns (Invoice storage inv) {
        inv = _invoices[invoiceId];
        if (inv.id == 0) revert InvoiceNotFound();
    }

    /// @dev Safe ERC-20 transfer compatible with both bool-returning and void-returning tokens.
    function _safeTransfer(address token, address to, uint256 value) internal {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSelector(IERC20.transfer.selector, to, value)
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert SafeTransferFailed();
        }
    }

    /// @dev Safe ERC-20 transferFrom compatible with both bool-returning and void-returning tokens.
    function _safeTransferFrom(address token, address from, address to, uint256 value) internal {
        (bool success, bytes memory data) = token.call(
            abi.encodeWithSelector(IERC20.transferFrom.selector, from, to, value)
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert SafeTransferFailed();
        }
    }
}
