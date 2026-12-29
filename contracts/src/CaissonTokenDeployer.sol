// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {CaissonToken} from "./CaissonToken.sol";
import {CaissonDividendToken} from "./CaissonDividendToken.sol";

/// @title CaissonTokenDeployer
/// @notice Holds the creation code of both CAISSON token types so the launcher itself stays under the contract
///         size limit. Created by the launcher in its constructor; only that launcher can deploy tokens.
contract CaissonTokenDeployer {
    address public immutable launcher;

    error NotLauncher();

    constructor() {
        launcher = msg.sender;
    }

    function deployStandard(string calldata name, string calldata symbol, string calldata uri)
        external
        returns (address)
    {
        if (msg.sender != launcher) revert NotLauncher();
        return address(new CaissonToken(name, symbol, uri, launcher));
    }

    function deployDividend(
        string calldata name,
        string calldata symbol,
        string calldata uri,
        address hook,
        address[] calldata excluded
    ) external returns (address) {
        if (msg.sender != launcher) revert NotLauncher();
        return address(new CaissonDividendToken(name, symbol, uri, launcher, hook, excluded));
    }
}
