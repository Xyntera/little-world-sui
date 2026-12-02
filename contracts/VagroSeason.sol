// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Vagro Season record on Elysium (chain id 99901, HYPE gas).
/// A public, player-owned checkpoint of in-game season points and achievements.
/// Non-financial: points and achievements are game stats, not tokens. No sale, no transfers, no fees,
/// no payouts, no value promise. The contract is not payable and cannot hold HYPE.
///
/// A player publishes a checkpoint with a short-lived EIP-712 attestation signed by the game server (attestor),
/// which only signs numbers it can verify from the game. Checkpoints only move forward: points never go down
/// and achievement bits are only ever added. One wallet, one record per season.
/// Owner can only rotate the attestor and hand over ownership in two steps. Owner cannot edit any record.
contract VagroSeason {
    string public constant name = "Vagro Season";
    bytes32 private constant _EIP712_DOMAIN = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant _CP_TYPEHASH = keccak256("Checkpoint(address player,uint256 season,uint256 points,uint256 achievements,uint256 deadline)");
    uint256 private constant _HALF_N = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;
    uint256 public constant MAX_ATTESTATION_TTL = 1 hours;
    uint256 public constant MAX_POINTS = 1e9;          // sanity cap on a single season's points
    uint256 public constant ACHIEVEMENT_BITS = 64;     // bit i = achievement i, defined by the game

    address public owner;
    address public pendingOwner;
    address public attestor;

    mapping(uint256 => mapping(address => uint256)) public pointsOf;   // season -> player -> points
    mapping(uint256 => mapping(address => uint256)) public achievementsOf; // season -> player -> bitmask
    mapping(uint256 => uint256) public playersIn;                      // season -> wallets with a record
    mapping(uint256 => mapping(address => bool)) public hasRecord;

    event Checkpoint(address indexed player, uint256 indexed season, uint256 points, uint256 achievements);
    event AttestorChanged(address indexed previous, address indexed current);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }

    constructor(address owner_, address attestor_) {
        require(owner_ != address(0) && attestor_ != address(0), "zero address");
        owner = owner_; attestor = attestor_;
        emit OwnershipTransferred(address(0), owner_);
        emit AttestorChanged(address(0), attestor_);
    }

    function checkpoint(uint256 season, uint256 points, uint256 achievements, uint256 deadline, bytes calldata signature) external {
        require(block.timestamp <= deadline, "attestation expired");
        require(deadline <= block.timestamp + MAX_ATTESTATION_TTL, "deadline too far");
        require(points <= MAX_POINTS, "points too high");
        require(achievements >> ACHIEVEMENT_BITS == 0, "unknown achievement bit");
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", _domainSeparator(), keccak256(abi.encode(_CP_TYPEHASH, msg.sender, season, points, achievements, deadline))));
        require(_recover(digest, signature) == attestor, "bad attestation");
        uint256 oldPts = pointsOf[season][msg.sender];
        uint256 oldAch = achievementsOf[season][msg.sender];
        require(points >= oldPts, "points cannot go down");
        uint256 newAch = oldAch | achievements;
        require(points > oldPts || newAch != oldAch || !hasRecord[season][msg.sender], "nothing new");
        if (!hasRecord[season][msg.sender]) { hasRecord[season][msg.sender] = true; playersIn[season] += 1; }
        pointsOf[season][msg.sender] = points;
        achievementsOf[season][msg.sender] = newAch;
        emit Checkpoint(msg.sender, season, points, newAch);
    }

    function setAttestor(address a) external onlyOwner { require(a != address(0), "zero address"); emit AttestorChanged(attestor, a); attestor = a; }
    function transferOwnership(address next) external onlyOwner { require(next != address(0), "zero address"); pendingOwner = next; emit OwnershipTransferStarted(owner, next); }
    function acceptOwnership() external { require(msg.sender == pendingOwner, "not pending owner"); emit OwnershipTransferred(owner, msg.sender); owner = msg.sender; pendingOwner = address(0); }
    function domainSeparator() external view returns (bytes32) { return _domainSeparator(); }

    function _domainSeparator() internal view returns (bytes32) { return keccak256(abi.encode(_EIP712_DOMAIN, keccak256(bytes(name)), keccak256(bytes("1")), block.chainid, address(this))); }
    function _recover(bytes32 digest, bytes calldata sig) internal pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r; bytes32 s; uint8 v;
        assembly { r := calldataload(sig.offset) s := calldataload(add(sig.offset, 32)) v := byte(0, calldataload(add(sig.offset, 64))) }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        if (uint256(s) > _HALF_N) return address(0);
        return ecrecover(digest, v, r, s);
    }
}
