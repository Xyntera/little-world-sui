// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Vagro Explorer Passport NFT on Elysium (chain id 99901, HYPE gas).
/// Every explorer's passport gets ONE unique NFT, minted by the player, soulbound to their wallet.
/// Non-financial collectible: no sale, no transfers, no fees, no value promise.
/// Minimal self-contained ERC-721 surface (no external deps), transfers disabled by design.
contract ExplorerPassportNFT {
    string public constant name = "Vagro Explorer Passport";
    string public constant symbol = "VXPASS";

    uint256 private _nextId = 1; // token ids start at 1; 0 means "no passport NFT"
    string private _baseURI;

    mapping(address => uint256) private _passportOf; // owner -> token id (one per wallet)
    mapping(uint256 => address) private _ownerOf;    // token id -> owner

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId); // ERC-721 mint event
    event PassportNFTMinted(address indexed player, uint256 indexed tokenId);

    constructor(string memory baseURI_) {
        _baseURI = baseURI_; // e.g. https://www.vagro.xyz/api/passport-nft/ - metadata endpoint on the game server
    }

    /// Mint the caller's unique passport NFT. Once per address, no fee beyond gas. Soulbound.
    function mint() external returns (uint256) {
        require(_passportOf[msg.sender] == 0, "already minted");
        uint256 id = _nextId++;
        _passportOf[msg.sender] = id;
        _ownerOf[id] = msg.sender;
        emit Transfer(address(0), msg.sender, id);
        emit PassportNFTMinted(msg.sender, id);
        return id;
    }

    /* ---------- ERC-721 read surface ---------- */
    function balanceOf(address owner) external view returns (uint256) {
        require(owner != address(0), "zero address");
        return _passportOf[owner] == 0 ? 0 : 1;
    }

    function ownerOf(uint256 tokenId) external view returns (address) {
        address o = _ownerOf[tokenId];
        require(o != address(0), "nonexistent token");
        return o;
    }

    function tokenURI(uint256 tokenId) external view returns (string memory) {
        require(_ownerOf[tokenId] != address(0), "nonexistent token");
        return string.concat(_baseURI, _toString(tokenId), ".json");
    }

    function passportIdOf(address player) external view returns (uint256) {
        return _passportOf[player]; // 0 = none yet
    }

    function totalMinted() external view returns (uint256) {
        return _nextId - 1;
    }

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x80ac58cd /* ERC721 */ || id == 0x01ffc9a7 /* ERC165 */;
    }

    /* ---------- transfers disabled: the passport NFT is unique to the wallet that earned it ---------- */
    function approve(address, uint256) external payable { revert("soulbound"); }
    function setApprovalForAll(address, bool) external { revert("soulbound"); }
    function getApproved(uint256) external pure returns (address) { return address(0); }
    function isApprovedForAll(address, address) external pure returns (bool) { return false; }
    function transferFrom(address, address, uint256) external payable { revert("soulbound"); }
    function safeTransferFrom(address, address, uint256) external payable { revert("soulbound"); }
    function safeTransferFrom(address, address, uint256, bytes calldata) external payable { revert("soulbound"); }

    function _toString(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 d; uint256 t = v;
        while (t != 0) { d++; t /= 10; }
        bytes memory b = new bytes(d);
        while (v != 0) { b[--d] = bytes1(uint8(48 + v % 10)); v /= 10; }
        return string(b);
    }
}
