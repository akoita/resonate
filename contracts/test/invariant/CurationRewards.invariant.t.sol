// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {ContentProtection} from "../../src/core/ContentProtection.sol";
import {DisputeResolution} from "../../src/core/DisputeResolution.sol";
import {CurationRewards} from "../../src/core/CurationRewards.sol";
import {IDisputeResolution} from "../../src/interfaces/IDisputeResolution.sol";
import {IDisputeResolutionEvents} from "../../src/interfaces/IDisputeResolutionEvents.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {AttestationVoucher} from "../utils/AttestationVoucher.sol";

/**
 * @title CurationRewards custody handler
 * @notice Drives reports, resolutions, settlements and appeals (including repeated
 *         settlement after an appeal) across several tracks and reporters, all of
 *         whose deposits sit in the same CurationRewards balance.
 */
contract CurationRewardsHandler is Test {
    ContentProtection public cp;
    DisputeResolution public dr;
    CurationRewards public cr;

    address internal admin = makeAddr("cr_inv_admin");
    address internal treasury = makeAddr("cr_inv_treasury");

    uint256 internal constant STAKE_AMOUNT = 0.01 ether;
    uint256 internal constant REGISTRAR_PK = 0xA11CE;
    uint256 internal constant AUTH_DEADLINE = type(uint256).max;

    uint256[3] internal tokens = [uint256(21), 22, 23];
    address[3] internal creators;
    uint256 internal reporterNonce;

    // Coverage counters: show the interesting paths are reached.
    uint256 public settlements;
    uint256 public settlementsAfterAppeal;
    uint256 public appeals;

    constructor() {
        ContentProtection impl = new ContentProtection();
        bytes memory initData = abi.encodeCall(
            ContentProtection.initializeFresh, (admin, treasury, STAKE_AMOUNT, makeAddr("cr_inv_upgrade"))
        );
        cp = ContentProtection(address(new ERC1967Proxy(address(impl), initData)));
        dr = new DisputeResolution(admin, 0);
        cr = new CurationRewards(admin, address(cp), address(dr), treasury);

        vm.prank(admin);
        cp.setRegistrar(vm.addr(REGISTRAR_PK), true);

        for (uint256 i; i < tokens.length; ++i) {
            creators[i] = makeAddr(string(abi.encodePacked("cr_inv_creator_", vm.toString(i))));
            bytes memory sig = AttestationVoucher.sign(address(cp), REGISTRAR_PK, creators[i], tokens[i], AUTH_DEADLINE);
            vm.prank(creators[i]);
            cp.attest(
                tokens[i],
                keccak256(abi.encodePacked("a", i)),
                keccak256(abi.encodePacked("f", i)),
                "ipfs://m",
                AUTH_DEADLINE,
                sig
            );
            vm.deal(creators[i], STAKE_AMOUNT);
            vm.prank(creators[i]);
            cp.stake{value: STAKE_AMOUNT}(tokens[i]);
        }
    }

    function report(uint256 seed) external {
        uint256 tokenId = tokens[seed % tokens.length];
        address reporter = makeAddr(string(abi.encodePacked("cr_inv_reporter_", vm.toString(reporterNonce++))));
        uint256 amount = cr.getRequiredCounterStakeFor(reporter);
        vm.deal(reporter, amount);
        vm.prank(reporter);
        try cr.reportContent{value: amount}(tokenId, "ipfs://e") {} catch {}
    }

    function resolve(uint256 seed, uint8 outcomeSeed) external {
        (uint256 id, bool ok) = _dispute(seed);
        if (!ok) return;
        IDisputeResolutionEvents.Outcome outcome = IDisputeResolutionEvents.Outcome(1 + (outcomeSeed % 3));
        vm.prank(admin);
        try dr.resolve(id, outcome) {} catch {}
    }

    function settle(uint256 seed) external {
        (uint256 id, bool ok) = _dispute(seed);
        if (!ok) return;
        IDisputeResolution.Dispute memory d = dr.getDispute(id);
        bool success;
        if (d.outcome == IDisputeResolutionEvents.Outcome.Upheld) {
            vm.prank(d.reporter);
            try cr.claimBounty(id) {
                success = true;
            } catch {}
        } else if (d.outcome == IDisputeResolutionEvents.Outcome.Rejected) {
            try cr.processRejection(id) {
                success = true;
            } catch {}
        } else if (d.outcome == IDisputeResolutionEvents.Outcome.Inconclusive) {
            try cr.processInconclusive(id) {
                success = true;
            } catch {}
        }
        if (success) {
            settlements++;
            if (d.appealCount > 0) settlementsAfterAppeal++;
        }
    }

    function appeal(uint256 seed, uint8 extraSeed) external {
        (uint256 id, bool ok) = _dispute(seed);
        if (!ok) return;
        IDisputeResolution.Dispute memory d = dr.getDispute(id);
        address loser = d.outcome == IDisputeResolutionEvents.Outcome.Upheld ? d.creator : d.reporter;
        uint256 amount = cr.counterStakes(id) * 2 + (cr.counterStakes(id) * (extraSeed % 3)) / 2;
        vm.deal(loser, amount);
        vm.prank(loser);
        try cr.appealDispute{value: amount}(id) {
            appeals++;
        } catch {}
    }

    function processAppeal(uint256 seed) external {
        (uint256 id, bool ok) = _dispute(seed);
        if (!ok) return;
        try cr.processAppealOutcome(id) {} catch {}
    }

    function warp(uint256 secondsForward) external {
        vm.warp(block.timestamp + bound(secondsForward, 1 hours, 20 days));
    }

    function _dispute(uint256 seed) internal view returns (uint256 id, bool ok) {
        uint256 count = dr.disputeCount();
        if (count == 0) return (0, false);
        return (1 + (seed % count), true);
    }
}

contract CurationRewardsInvariantTest is Test {
    CurationRewardsHandler internal handler;
    CurationRewards internal cr;
    DisputeResolution internal dr;

    function setUp() public {
        handler = new CurationRewardsHandler();
        cr = handler.cr();
        dr = handler.dr();
        targetContract(address(handler));
    }

    /// @notice The contract holds exactly the deposits it still owes: every unpaid
    ///         counter-stake plus every pending appeal stake. A deposit paid twice
    ///         would draw on other disputes' funds and break this equality.
    function invariant_holdsEveryOutstandingDeposit() public view {
        uint256 owed;
        uint256 count = dr.disputeCount();
        for (uint256 id = 1; id <= count; ++id) {
            if (!cr.counterStakeSettled(id)) owed += cr.counterStakes(id);
            owed += cr.appealStakes(id);
        }
        assertEq(address(cr).balance, owed);
    }
}
