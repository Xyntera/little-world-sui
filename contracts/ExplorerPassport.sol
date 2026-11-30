// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Little World Explorer Passport on Elysium (chain id 99901, HYPE gas).
/// Records in-game landmark stamps only - not real-world travel.
/// Non-financial collectible: no token, no transfers, no fees, no sale, no value promise.
/// Mirrors the Sui passport module: one passport per player, one stamp per city.
contract ExplorerPassport {
    uint8 public constant MAX_CITY_ID = 36; // city ids 0-36 match the frozen in-game city map

    mapping(address => bool) private _hasPassport;
    mapping(address => uint256) private _stamps; // bitmap: bit i set = stamped city i

    event PassportMinted(address indexed player);
    event Stamped(address indexed player, uint8 indexed cityId);

    /// Mint the caller's passport. Once per address, no fee beyond gas.
    function mint() external {
        require(!_hasPassport[msg.sender], "already minted");
        _hasPassport[msg.sender] = true;
        emit PassportMinted(msg.sender);
    }

    /// Record one landmark stamp on the caller's passport.
    function stamp(uint8 cityId) external {
        require(_hasPassport[msg.sender], "no passport");
        require(cityId <= MAX_CITY_ID, "invalid city");
        uint256 bit = uint256(1) << cityId;
        require(_stamps[msg.sender] & bit == 0, "already stamped");
        _stamps[msg.sender] |= bit;
        emit Stamped(msg.sender, cityId);
    }

    function hasPassport(address player) external view returns (bool) {
        return _hasPassport[player];
    }

    function stampsOf(address player) external view returns (uint256) {
        return _stamps[player];
    }
}
