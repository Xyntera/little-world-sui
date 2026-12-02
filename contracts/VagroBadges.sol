// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Vagro Badges on Elysium (chain id 99901, HYPE gas).
/// Soulbound in-game badges (Season 1 founder, points tiers). Non-financial collectibles:
/// no sale, no transfers, no fees, no payments of any kind, no value promise.
///
/// A player claims a badge with a short-lived EIP-712 attestation signed by the game server
/// (the "attestor"). The server only signs for facts it can verify (verified wallet link, founder
/// number, season points). One claim per wallet per badge. The contract never holds or moves funds.
///
/// Safety notes:
///  - Not payable and has no receive/fallback, so it cannot hold HYPE.
///  - Signature: EIP-712 domain binds chain id and this contract; low-s and v checked; zero-address
///    signer rejected. Attestations expire (deadline) and are bound to the claiming wallet (msg.sender).
///  - Owner can only: rotate the attestor, enable/disable badge ids, set the metadata base URI, and hand over
///    ownership in two steps. Owner cannot mint, burn, or move any badge.
///  - Claims are EOA-signed attestations for EOA claimers; contract wallets are not supported (no EIP-1271).
contract VagroBadges {
    string public constant name = "Vagro Badges";
    string public constant symbol = "VXBADGE";

    bytes32 private constant _EIP712_DOMAIN =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant _CLAIM_TYPEHASH =
        keccak256("Claim(address player,uint256 badgeId,uint256 deadline)");
    uint256 private constant _HALF_N = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;
    /// Attestations may not be valid for longer than this (limits the damage window of a leaked signature).
    uint256 public constant MAX_ATTESTATION_TTL = 1 hours;

    address public owner;
    address public pendingOwner;
    address public attestor;
    string private _baseURI;
    uint256 private _nextId = 1;

    mapping(uint256 => bool) public badgeEnabled;                  // badge id -> claimable
    mapping(address => mapping(uint256 => uint256)) public tokenOfBadge; // owner -> badge id -> token id (0 none)
    mapping(uint256 => address) private _ownerOf;                  // token id -> owner
    mapping(uint256 => uint256) public badgeOfToken;               // token id -> badge id
    mapping(address => uint256) private _balance;

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event BadgeClaimed(address indexed player, uint256 indexed badgeId, uint256 indexed tokenId);
    event AttestorChanged(address indexed previous, address indexed current);
    event BadgeEnabled(uint256 indexed badgeId, bool enabled);
    event BaseURIChanged(string baseURI);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }

    constructor(address owner_, address attestor_, string memory baseURI_) {
        require(owner_ != address(0) && attestor_ != address(0), "zero address");
        owner = owner_;
        attestor = attestor_;
        _baseURI = baseURI_;
        emit OwnershipTransferred(address(0), owner_);
        emit AttestorChanged(address(0), attestor_);
    }

    /* ---------- claim ---------- */
    function claim(uint256 badgeId, uint256 deadline, bytes calldata signature) external returns (uint256 tokenId) {
        require(badgeEnabled[badgeId], "badge not enabled");
        require(block.timestamp <= deadline, "attestation expired");
        require(deadline <= block.timestamp + MAX_ATTESTATION_TTL, "deadline too far");
        require(tokenOfBadge[msg.sender][badgeId] == 0, "already claimed");

        bytes32 digest = keccak256(abi.encodePacked(
            "\x19\x01", _domainSeparator(),
            keccak256(abi.encode(_CLAIM_TYPEHASH, msg.sender, badgeId, deadline))
        ));
        require(_recover(digest, signature) == attestor, "bad attestation");

        tokenId = _nextId++;
        tokenOfBadge[msg.sender][badgeId] = tokenId;
        badgeOfToken[tokenId] = badgeId;
        _ownerOf[tokenId] = msg.sender;
        _balance[msg.sender] += 1;
        emit Transfer(address(0), msg.sender, tokenId);
        emit BadgeClaimed(msg.sender, badgeId, tokenId);
    }

    /* ---------- owner controls (cannot mint or move badges) ---------- */
    function setAttestor(address a) external onlyOwner {
        require(a != address(0), "zero address");
        emit AttestorChanged(attestor, a);
        attestor = a;
    }

    function setBadgeEnabled(uint256 badgeId, bool enabled) external onlyOwner {
        badgeEnabled[badgeId] = enabled;
        emit BadgeEnabled(badgeId, enabled);
    }

    function setBaseURI(string calldata uri) external onlyOwner {
        _baseURI = uri;
        emit BaseURIChanged(uri);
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

    /* ---------- views ---------- */
    function domainSeparator() external view returns (bytes32) { return _domainSeparator(); }
    function totalMinted() external view returns (uint256) { return _nextId - 1; }

    function balanceOf(address who) external view returns (uint256) {
        require(who != address(0), "zero address");
        return _balance[who];
    }

    function ownerOf(uint256 tokenId) external view returns (address) {
        address o = _ownerOf[tokenId];
        require(o != address(0), "nonexistent token");
        return o;
    }

    function tokenURI(uint256 tokenId) external view returns (string memory) {
        require(_ownerOf[tokenId] != address(0), "nonexistent token");
        return string.concat(_baseURI, _toString(badgeOfToken[tokenId]), ".json");
    }

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x80ac58cd /* ERC721 */ || id == 0x5b5e139f /* ERC721Metadata */ || id == 0x01ffc9a7 /* ERC165 */;
    }

    /* ---------- soulbound: all transfer and approval paths revert ---------- */
    function approve(address, uint256) external pure { revert("soulbound"); }
    function setApprovalForAll(address, bool) external pure { revert("soulbound"); }
    function getApproved(uint256) external pure returns (address) { return address(0); }
    function isApprovedForAll(address, address) external pure returns (bool) { return false; }
    function transferFrom(address, address, uint256) external pure { revert("soulbound"); }
    function safeTransferFrom(address, address, uint256) external pure { revert("soulbound"); }
    function safeTransferFrom(address, address, uint256, bytes calldata) external pure { revert("soulbound"); }

    /* ---------- internals ---------- */
    function _domainSeparator() internal view returns (bytes32) {
        return keccak256(abi.encode(_EIP712_DOMAIN, keccak256(bytes(name)), keccak256(bytes("1")), block.chainid, address(this)));
    }

    function _recover(bytes32 digest, bytes calldata sig) internal pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r; bytes32 s; uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        if (uint256(s) > _HALF_N) return address(0); // reject malleable signatures
        return ecrecover(digest, v, r, s);
    }

    function _toString(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 d; uint256 t = v;
        while (t != 0) { d++; t /= 10; }
        bytes memory b = new bytes(d);
        while (v != 0) { b[--d] = bytes1(uint8(48 + v % 10)); v /= 10; }
        return string(b);
    }
}
