// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

// Trial for resonate #2878: can ZeroDev's TimelockPolicy give a second sign-in
// key a 48-hour wait, with a notice window and a cancel from the main key?
// Stand-ins: the root ECDSA validator plays the person's current passkey, the
// permission's ECDSA signer plays the key that wants to take over (an email
// key, or a new passkey after a device is lost).

import {Test} from "forge-std/Test.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {IPaymaster} from "account-abstraction/interfaces/IPaymaster.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {Kernel} from "kernel/Kernel.sol";
import {KernelUUPS} from "kernel/KernelUUPS.sol";
import {KernelImmutableECDSA} from "kernel/KernelImmutableECDSA.sol";
import {KernelFactory} from "kernel/KernelFactory.sol";
import {Install} from "kernel/types/Structs.sol";
import {ECDSAValidator} from "src/validators/ECDSAValidator.sol";
import {ECDSASigner} from "src/signers/ECDSASigner.sol";
import {TimelockPolicy} from "src/policies/TimelockPolicy.sol";
import {EntryPointLib} from "./EntryPointLib.sol";

contract AcceptAllPaymaster is IPaymaster {
    function validatePaymasterUserOp(PackedUserOperation calldata, bytes32, uint256)
        external
        pure
        returns (bytes memory, uint256)
    {
        return ("", 0);
    }

    function postOp(PostOpMode, bytes calldata, uint256, uint256) external pure {}
}

contract TimelockTrialTest is Test {
    uint48 constant DELAY = 48 hours;
    uint48 constant WINDOW = 7 days;
    bytes4 constant PID = 0x00000001;
    bytes32 constant POLICY_ID = bytes32(PID);

    IEntryPoint ep;
    KernelFactory factory;
    Kernel kernel;
    ECDSAValidator rootValidator;
    ECDSAValidator replacementValidator;
    ECDSASigner signer;
    TimelockPolicy timelock;
    AcceptAllPaymaster paymaster;
    address payable bundler;

    uint256 passkeyPk;
    uint256 recoveryPk;
    uint256 newPasskeyPk;

    event ProposalCreated(
        address indexed wallet, bytes32 indexed id, bytes32 indexed proposalHash, uint256 validAfter, uint256 validUntil
    );

    function setUp() public {
        vm.warp(1_766_000_000);
        ep = EntryPointLib.deploy();
        factory = new KernelFactory(new KernelUUPS(ep), new KernelImmutableECDSA(ep));
        rootValidator = new ECDSAValidator();
        replacementValidator = new ECDSAValidator();
        signer = new ECDSASigner();
        timelock = new TimelockPolicy();
        paymaster = new AcceptAllPaymaster();
        vm.deal(address(this), 100 ether);
        ep.depositTo{value: 10 ether}(address(paymaster));
        bundler = payable(makeAddr("bundler"));
        passkeyPk = 0xA11CE;
        recoveryPk = 0xB0B;
        newPasskeyPk = 0xC0FFEE;

        // Account: root = current "passkey"; permission = recovery key behind a 48-hour timelock.
        Install[] memory pkgs = new Install[](3);
        pkgs[0] = Install({
            moduleType: 1,
            module: address(rootValidator),
            moduleData: abi.encodePacked(vm.addr(passkeyPk)),
            internalData: hex""
        });
        pkgs[1] = Install({
            moduleType: 5,
            module: address(timelock),
            moduleData: abi.encodePacked(POLICY_ID, abi.encode(DELAY, WINDOW, address(0), address(ep))),
            internalData: abi.encodePacked(PID)
        });
        pkgs[2] = Install({
            moduleType: 6,
            module: address(signer),
            moduleData: abi.encodePacked(POLICY_ID, vm.addr(recoveryPk)),
            internalData: abi.encodePacked(PID, Kernel.execute.selector)
        });
        kernel = factory.deploy(pkgs, 0);
        vm.deal(address(kernel), 1 ether);
    }

    // ---------------------------------------------------------------- helpers

    function _permissionNonce(uint16 lane) internal view returns (uint256) {
        uint192 key = uint192(bytes24(abi.encodePacked(bytes1(0), bytes1(0x02), bytes20(PID), bytes2(lane))));
        return ep.getNonce(address(kernel), key);
    }

    function _rootNonce() internal view returns (uint256) {
        return ep.getNonce(address(kernel), 0);
    }

    function _execSelf(bytes memory data) internal view returns (bytes memory) {
        return abi.encodeWithSelector(Kernel.execute.selector, bytes32(0), abi.encodePacked(address(kernel), uint256(0), data));
    }

    function _exec(address target, bytes memory data) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(Kernel.execute.selector, bytes32(0), abi.encodePacked(target, uint256(0), data));
    }

    function _op(uint256 nonce, bytes memory callData, bool sponsored) internal view returns (PackedUserOperation memory op) {
        op = PackedUserOperation({
            sender: address(kernel),
            nonce: nonce,
            initCode: hex"",
            callData: callData,
            accountGasLimits: bytes32(abi.encodePacked(uint128(2_000_000), uint128(2_000_000))),
            preVerificationGas: 100_000,
            gasFees: bytes32(abi.encodePacked(uint128(1), uint128(1))),
            paymasterAndData: sponsored
                ? abi.encodePacked(address(paymaster), uint128(500_000), uint128(100_000))
                : bytes(""),
            signature: hex""
        });
    }

    function _signRoot(PackedUserOperation memory op) internal view {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(passkeyPk, ep.getUserOpHash(op));
        op.signature = abi.encodePacked(r, s, v);
    }

    function _signPermission(PackedUserOperation memory op, uint256 pk) internal view {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, ep.getUserOpHash(op));
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = hex""; // TimelockPolicy reads no signature
        sigs[1] = abi.encodePacked(r, s, v);
        op.signature = abi.encode(sigs);
    }

    function _send(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.prank(bundler, bundler);
        ep.handleOps(ops, bundler);
    }

    function _trySend(PackedUserOperation memory op) internal returns (bool ok, bytes memory err) {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.prank(bundler, bundler);
        try ep.handleOps(ops, bundler) {
            ok = true;
        } catch (bytes memory reason) {
            err = reason;
        }
    }

    /// The change the recovery key asks for: add a new "passkey" validator to the account.
    function _replacementCall() internal view returns (bytes memory) {
        Install[] memory pkgs = new Install[](1);
        pkgs[0] = Install({
            moduleType: 1,
            module: address(replacementValidator),
            moduleData: abi.encodePacked(vm.addr(newPasskeyPk)),
            internalData: abi.encodePacked(Kernel.execute.selector)
        });
        return _execSelf(abi.encodeWithSignature("installModule((uint256,address,bytes,bytes)[])", pkgs));
    }

    function _propose(bytes memory proposalCallData, uint256 proposalNonce) internal {
        bytes memory creation = timelock.getProposalCreationCallData(POLICY_ID, proposalCallData, proposalNonce);
        PackedUserOperation memory op = _op(_permissionNonce(0), creation, true);
        _signPermission(op, recoveryPk);
        _send(op);
    }

    function _replaced() internal view returns (bool) {
        return kernel.isModuleInstalled(1, address(replacementValidator), hex"");
    }

    // ------------------------------------------------------------------ trial

    /// 1. The recovery key cannot change anything at once.
    function test_recoveryKeyCannotActImmediately() public {
        PackedUserOperation memory op = _op(_permissionNonce(1), _replacementCall(), false);
        _signPermission(op, recoveryPk);
        (bool ok,) = _trySend(op);
        assertFalse(ok, "unproposed call must be refused");
        assertFalse(_replaced());
    }

    /// 2. Propose, wait 48 hours, then the change goes through.
    function test_proposeWaitExecute() public {
        bytes memory call = _replacementCall();
        uint256 execNonce = _permissionNonce(1);
        _propose(call, execNonce);
        (TimelockPolicy.ProposalStatus status, uint256 validAfter, uint256 validUntil) =
            timelock.getProposal(address(kernel), call, execNonce, POLICY_ID, address(kernel));
        assertEq(uint8(status), uint8(TimelockPolicy.ProposalStatus.Pending));
        assertEq(validAfter, block.timestamp + DELAY);
        assertEq(validUntil, block.timestamp + DELAY + WINDOW);

        PackedUserOperation memory op = _op(execNonce, call, false);
        _signPermission(op, recoveryPk);

        vm.warp(block.timestamp + DELAY - 60);
        (bool early,) = _trySend(op);
        assertFalse(early, "refused one minute before the 48 hours");
        assertFalse(_replaced());

        vm.warp(block.timestamp + 61);
        _send(op);
        assertTrue(_replaced(), "replacement installed after 48 hours");
    }

    /// 3. The current passkey (root) cancels the pending change at any time.
    function test_rootCancels() public {
        bytes memory call = _replacementCall();
        uint256 execNonce = _permissionNonce(1);
        _propose(call, execNonce);

        vm.warp(block.timestamp + 1 hours);
        bytes memory cancel = _exec(
            address(timelock), abi.encodeCall(TimelockPolicy.cancelProposal, (POLICY_ID, address(kernel), call, execNonce))
        );
        PackedUserOperation memory rootOp = _op(_rootNonce(), cancel, false);
        _signRoot(rootOp);
        _send(rootOp);

        vm.warp(block.timestamp + DELAY);
        PackedUserOperation memory op = _op(execNonce, call, false);
        _signPermission(op, recoveryPk);
        (bool ok,) = _trySend(op);
        assertFalse(ok, "cancelled proposal must never run");
        assertFalse(_replaced());
    }

    /// 4. A proposal not run within its window expires.
    function test_expires() public {
        bytes memory call = _replacementCall();
        uint256 execNonce = _permissionNonce(1);
        _propose(call, execNonce);
        PackedUserOperation memory op = _op(execNonce, call, false);
        _signPermission(op, recoveryPk);
        vm.warp(block.timestamp + DELAY + WINDOW + 1);
        (bool ok,) = _trySend(op);
        assertFalse(ok, "expired proposal refused");
        assertFalse(_replaced());
    }

    /// 5. Creating a proposal needs a paymaster (a sponsored user operation).
    function test_creationNeedsPaymaster() public {
        bytes memory creation = timelock.getProposalCreationCallData(POLICY_ID, _replacementCall(), _permissionNonce(1));
        PackedUserOperation memory op = _op(_permissionNonce(0), creation, false);
        _signPermission(op, recoveryPk);
        (bool ok,) = _trySend(op);
        assertFalse(ok, "unsponsored proposal creation refused");
    }

    /// 6. A proposal is bound to its exact calldata and nonce. Two can wait on
    ///    one nonce; once one runs, the other can never run.
    function test_executionNonceMustStillBeFree() public {
        bytes memory call = _replacementCall();
        uint256 execNonce = _permissionNonce(1);
        _propose(call, execNonce);
        // A second, different proposal on the same nonce cannot be queued.
        bytes memory other = _execSelf(abi.encodeWithSignature("uninstallModule(uint256,address,bytes)", 1, address(rootValidator), hex""));
        bytes memory creation = timelock.getProposalCreationCallData(POLICY_ID, other, execNonce);
        PackedUserOperation memory op = _op(_permissionNonce(0), creation, true);
        _signPermission(op, recoveryPk);
        _send(op); // allowed: proposals are keyed by calldata + nonce, so two can wait on one nonce
        vm.warp(block.timestamp + DELAY + 1); // the EntryPoint wants strictly after validAfter
        PackedUserOperation memory exec = _op(execNonce, call, false);
        _signPermission(exec, recoveryPk);
        _send(exec);
        assertTrue(_replaced());
        // The other proposal shares the now-used nonce and can never run.
        PackedUserOperation memory exec2 = _op(execNonce, other, false);
        _signPermission(exec2, recoveryPk);
        (bool ok,) = _trySend(exec2);
        assertFalse(ok);
    }

    /// 7. The root key is not delayed: Kernel treats root as the unconditional
    ///    path, so whoever holds it changes the sign-in keys at once.
    function test_rootChangesAreImmediate() public {
        PackedUserOperation memory op = _op(_rootNonce(), _replacementCall(), false);
        _signRoot(op);
        _send(op);
        assertTrue(_replaced(), "root installed a new key with no wait");
    }
}
