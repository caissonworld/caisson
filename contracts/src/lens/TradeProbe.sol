// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title TradeProbe
/// @notice Never deployed. The website runs this constructor inside an `eth_call` (no transaction, no gas, no funds):
///         it buys a token through the Universal Router with simulated OKB, sells everything it received and returns
///         what really came out. The difference to the pool's own quote is the token's own transfer tax; a failing
///         second half means the token could be bought but not sold at this moment.
contract TradeProbe {
    /// @dev Word inside `sellInputs` that is replaced by the amount actually bought.
    uint256 private constant SENTINEL = uint256(keccak256("caisson.probe.amount")) >> 130;

    constructor(
        address router,
        address permit2,
        address token,
        bytes memory buyCommands,
        bytes[] memory buyInputs,
        bytes memory sellCommands,
        bytes[] memory sellInputs
    ) payable {
        uint256 bought;
        uint256 back;
        bool sold;
        (bool ok,) = router.call{value: msg.value}(
            abi.encodeWithSignature("execute(bytes,bytes[],uint256)", buyCommands, buyInputs, block.timestamp)
        );
        if (ok) bought = _balance(token);
        if (bought != 0 && sellCommands.length != 0) {
            (bool a,) = token.call(abi.encodeWithSignature("approve(address,uint256)", permit2, type(uint256).max));
            (bool b,) = permit2.call(
                abi.encodeWithSignature(
                    "approve(address,address,uint160,uint48)", token, router, type(uint160).max, type(uint48).max
                )
            );
            if (a && b) {
                for (uint256 i; i < sellInputs.length; ++i) {
                    _patch(sellInputs[i], bought);
                }
                uint256 before = address(this).balance;
                (sold,) = router.call(
                    abi.encodeWithSignature("execute(bytes,bytes[],uint256)", sellCommands, sellInputs, block.timestamp)
                );
                back = address(this).balance - before;
            }
        }
        bytes memory out = abi.encode(ok, bought, sold, back);
        assembly {
            return(add(out, 32), mload(out))
        }
    }

    function _balance(address token) private view returns (uint256 v) {
        (bool ok, bytes memory r) = token.staticcall(abi.encodeWithSignature("balanceOf(address)", address(this)));
        if (ok && r.length >= 32) v = abi.decode(r, (uint256));
    }

    function _patch(bytes memory data, uint256 amount) private pure {
        uint256 s = SENTINEL;
        assembly {
            let end := add(add(data, 32), mload(data))
            for { let p := add(data, 32) } lt(p, end) { p := add(p, 32) } {
                if eq(mload(p), s) { mstore(p, amount) }
            }
        }
    }
}
