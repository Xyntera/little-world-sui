// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Plain fixed-supply ERC-20 created by VagroTokenFactory.
/// No owner, no mint after creation, no pause, no blacklist, no fees or taxes on transfer, no hooks, no upgrade path.
/// The whole supply is minted once to the creator in the constructor. Holders may burn their own tokens.
contract VagroToken {
    string public name;
    string public symbol;
    uint8 public constant decimals = 18;
    uint256 public immutable totalSupplyAtCreation;
    uint256 public totalSupply;
    address public immutable creator;
    address public immutable factory;
    string public metadataURI; // optional link to an image/description, fixed at creation

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory name_, string memory symbol_, uint256 supply_, address creator_, string memory uri_) {
        name = name_;
        symbol = symbol_;
        metadataURI = uri_;
        creator = creator_;
        factory = msg.sender;
        totalSupplyAtCreation = supply_;
        totalSupply = supply_;
        balanceOf[creator_] = supply_;
        emit Transfer(address(0), creator_, supply_);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) {
            require(a >= value, "allowance");
            unchecked { allowance[from][msg.sender] = a - value; }
            emit Approval(from, msg.sender, a - value);
        }
        _transfer(from, to, value);
        return true;
    }

    function burn(uint256 value) external {
        uint256 b = balanceOf[msg.sender];
        require(b >= value, "balance");
        unchecked { balanceOf[msg.sender] = b - value; totalSupply -= value; }
        emit Transfer(msg.sender, address(0), value);
    }

    function _transfer(address from, address to, uint256 value) internal {
        require(to != address(0), "zero address");
        uint256 b = balanceOf[from];
        require(b >= value, "balance");
        unchecked { balanceOf[from] = b - value; }
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}

/// Permissionless launcher for the Vagro game stage. Anyone can create a plain token; the game lists them.
/// Tokens are user-created and NOT endorsed by Vagro. The factory has no power over any token after creation.
///
/// Safety notes:
///  - Created tokens are fully independent: the factory/owner cannot mint, freeze, burn or move them.
///  - Optional creation fee (default 0, hard cap MAX_FEE) is forwarded to feeRecipient inside the same call;
///    the factory never holds a balance. Exact-fee only (no overpay). Reentrancy-guarded.
///  - Names and symbols are printable ASCII only (blocks control characters and look-alike unicode),
///    length-limited; supply bounded; metadata URI length-limited. Nothing stops two tokens sharing a name:
///    the game shows the contract address, creator and creation time next to every listing.
///  - Owner can only change the fee (within the cap), the fee recipient, and hand over ownership in two steps.
contract VagroTokenFactory {
    uint256 public constant MAX_FEE = 1 ether;          // hard cap on the creation fee (in HYPE)
    uint256 public constant MIN_SUPPLY = 1_000;         // whole tokens
    uint256 public constant MAX_SUPPLY = 1_000_000_000_000_000; // 1e15 whole tokens
    uint256 public constant MAX_NAME = 32;
    uint256 public constant MAX_SYMBOL = 10;
    uint256 public constant MAX_URI = 200;

    address public owner;
    address public pendingOwner;
    address public feeRecipient;
    uint256 public creationFee;

    address[] private _tokens;
    mapping(address => bool) public isVagroToken;
    mapping(address => uint64) public createdAt;
    uint256 private _lock = 1;

    event TokenCreated(address indexed token, address indexed creator, string name, string symbol, uint256 supply, string metadataURI);
    event FeeChanged(uint256 fee);
    event FeeRecipientChanged(address indexed recipient);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }
    modifier nonReentrant() { require(_lock == 1, "reentrancy"); _lock = 2; _; _lock = 1; }

    constructor(address owner_, address feeRecipient_, uint256 fee_) {
        require(owner_ != address(0) && feeRecipient_ != address(0), "zero address");
        require(fee_ <= MAX_FEE, "fee too high");
        owner = owner_;
        feeRecipient = feeRecipient_;
        creationFee = fee_;
        emit OwnershipTransferred(address(0), owner_);
    }

    /// Create a token. `supplyWhole` is in whole tokens (18 decimals are added). All supply goes to the caller.
    function createToken(string calldata name, string calldata symbol, uint256 supplyWhole, string calldata metadataURI)
        external payable nonReentrant returns (address token)
    {
        require(msg.value == creationFee, "wrong fee");
        require(supplyWhole >= MIN_SUPPLY && supplyWhole <= MAX_SUPPLY, "bad supply");
        require(_printable(bytes(name), MAX_NAME), "bad name");
        require(_printable(bytes(symbol), MAX_SYMBOL), "bad symbol");
        require(bytes(metadataURI).length <= MAX_URI, "uri too long");

        token = address(new VagroToken(name, symbol, supplyWhole * 1e18, msg.sender, metadataURI));
        _tokens.push(token);
        isVagroToken[token] = true;
        createdAt[token] = uint64(block.timestamp);
        emit TokenCreated(token, msg.sender, name, symbol, supplyWhole * 1e18, metadataURI);

        if (msg.value > 0) {
            (bool ok, ) = feeRecipient.call{value: msg.value}("");
            require(ok, "fee transfer failed");
        }
    }

    function tokenCount() external view returns (uint256) { return _tokens.length; }

    /// Newest-first page of token addresses.
    function latest(uint256 offset, uint256 limit) external view returns (address[] memory page) {
        uint256 n = _tokens.length;
        if (offset >= n) return new address[](0);
        uint256 count = n - offset;
        if (count > limit) count = limit;
        page = new address[](count);
        for (uint256 i = 0; i < count; i++) page[i] = _tokens[n - 1 - offset - i];
    }

    function setFee(uint256 fee) external onlyOwner {
        require(fee <= MAX_FEE, "fee too high");
        creationFee = fee;
        emit FeeChanged(fee);
    }

    function setFeeRecipient(address r) external onlyOwner {
        require(r != address(0), "zero address");
        feeRecipient = r;
        emit FeeRecipientChanged(r);
    }

    function transferOwnership(address next) external onlyOwner {
        require(next != address(0), "zero address");
        pendingOwner = next;
        emit OwnershipTransferStarted(owner, next);
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "not pending owner");
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    function _printable(bytes memory s, uint256 max) internal pure returns (bool) {
        if (s.length == 0 || s.length > max) return false;
        if (s[0] == 0x20 || s[s.length - 1] == 0x20) return false; // no leading/trailing space
        for (uint256 i = 0; i < s.length; i++) {
            if (s[i] < 0x20 || s[i] > 0x7E) return false;
        }
        return true;
    }
}
