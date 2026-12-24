// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {CurationRewards} from "../../src/core/CurationRewards.sol";
import {ICurationRewards} from "../../src/interfaces/ICurationRewards.sol";
import {DisputeResolution} from "../../src/core/DisputeResolution.sol";
import {IDisputeResolutionEvents} from "../../src/interfaces/IDisputeResolutionEvents.sol";
import {ContentProtection} from "../../src/core/ContentProtection.sol";
import {MockUSDC} from "../../src/payments/MockUSDC.sol";
import {PaymentAssetRegistry} from "../../src/payments/PaymentAssetRegistry.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {IDisputeResolution} from "../../src/interfaces/IDisputeResolution.sol";
import {AttestationVoucher} from "../utils/AttestationVoucher.sol";

/**
 * @title CurationRewards Unit Tests
 * @notice Tests report → dispute lifecycle, bounty claims, counter-stake slashing
 */
contract CurationRewardsTest is Test, ICurationRewards {
    CurationRewards public cr;
    DisputeResolution public dr;
    ContentProtection public cp;

    address public admin = makeAddr("admin");
    address public treasury = makeAddr("treasury");
    address public creator = makeAddr("creator");
    address public reporter = makeAddr("reporter");

    uint256 constant STAKE_AMOUNT = 0.01 ether;
    uint256 constant COUNTER_STAKE = 0.002 ether; // 20% of stake
    uint256 constant USDC_STAKE_AMOUNT = 10_000000;
    uint256 constant USDC_COUNTER_STAKE = 2_000000;
    bytes32 constant LOCAL_ETH = keccak256("local:eth");
    bytes32 constant LOCAL_USDC = keccak256("local:usdc");

    // Registrar signing attestation authorization vouchers (CP-1, #1271).
    uint256 internal constant REGISTRAR_PK = 0xA11CE;
    uint256 internal constant AUTH_DEADLINE = type(uint256).max;

    function _voucher(address attester, uint256 tokenId) internal view returns (bytes memory) {
        return AttestationVoucher.sign(address(cp), REGISTRAR_PK, attester, tokenId, AUTH_DEADLINE);
    }

    function setUp() public {
        // Deploy ContentProtection (UUPS proxy)
        ContentProtection impl = new ContentProtection();
        bytes memory initData = abi.encodeCall(
            ContentProtection.initializeFresh, (admin, treasury, STAKE_AMOUNT, makeAddr("upgradeAuthority"))
        );
        ERC1967Proxy proxy = new ERC1967Proxy(address(impl), initData);
        cp = ContentProtection(address(proxy));

        // Register the voucher-signing registrar (CP-1, #1271).
        vm.prank(admin);
        cp.setRegistrar(vm.addr(REGISTRAR_PK), true);

        // Deploy DisputeResolution
        dr = new DisputeResolution(admin, 0);

        // Deploy CurationRewards
        cr = new CurationRewards(admin, address(cp), address(dr), treasury);

        // Setup: creator attests + stakes token #1. Build the voucher before pranking:
        // signing reads the domain via cp.eip712Domain(), which would consume the prank.
        bytes memory sig1 = _voucher(creator, 1);
        vm.prank(creator);
        cp.attest(1, keccak256("audio"), keccak256("fp"), "ipfs://meta", AUTH_DEADLINE, sig1);
        vm.deal(creator, 1 ether);
        vm.prank(creator);
        cp.stake{value: STAKE_AMOUNT}(1);
    }

    // ============ Report Content ============

    function test_ReportContent() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        vm.expectEmit(true, true, true, true);
        emit ContentReported(1, 1, reporter, COUNTER_STAKE, "ipfs://evidence");

        uint256 id = cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
        assertEq(id, 1);
        assertEq(cr.counterStakes(1), COUNTER_STAKE);
        assertEq(cr.reporters(1), reporter);
    }

    function test_ReportContentWithAsset_UsesCreatorStakeAsset() public {
        MockUSDC usdc = _setUpUsdcStake(2);
        usdc.mint(reporter, USDC_COUNTER_STAKE);

        vm.startPrank(reporter);
        usdc.approve(address(cr), USDC_COUNTER_STAKE);
        vm.expectEmit(true, true, true, true);
        emit ContentReportedWithAsset(1, 2, reporter, address(usdc), USDC_COUNTER_STAKE, "ipfs://usdc-evidence");
        uint256 id = cr.reportContentWithAsset(2, "ipfs://usdc-evidence", USDC_COUNTER_STAKE);
        vm.stopPrank();

        assertEq(id, 1);
        assertEq(cr.counterStakes(1), USDC_COUNTER_STAKE);
        assertEq(cr.counterStakeTokens(1), address(usdc));
        assertEq(usdc.balanceOf(address(cr)), USDC_COUNTER_STAKE);
    }

    function test_ReportContent_RevertETHForUSDCStake() public {
        _setUpUsdcStake(2);

        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        vm.expectRevert(UnsupportedStakeAsset.selector);
        cr.reportContent{value: COUNTER_STAKE}(2, "ipfs://wrong-asset");
    }

    function test_ReportContent_RevertSelfReport() public {
        vm.deal(creator, 1 ether);
        vm.prank(creator);
        vm.expectRevert(ICurationRewards.SelfReport.selector);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://self-flag");
    }

    function test_ReportContent_RevertInsufficientStake() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        vm.expectRevert(ICurationRewards.InsufficientCounterStake.selector);
        cr.reportContent{value: COUNTER_STAKE - 1}(1, "ipfs://e");
    }

    function test_ReportContent_RequiredStakeCalc() public view {
        uint256 required = cr.getRequiredCounterStake();
        assertEq(required, COUNTER_STAKE); // 20% of 0.01 ether
    }

    function test_ReportContent_TrustedCuratorGetsReducedStake() public {
        bytes memory sig = _voucher(creator, 2);
        vm.prank(creator);
        cp.attest(2, keccak256("audio-2"), keccak256("fp-2"), "ipfs://meta-2", AUTH_DEADLINE, sig);
        vm.deal(creator, 1 ether);
        vm.prank(creator);
        cp.stake{value: STAKE_AMOUNT}(2);

        vm.deal(reporter, 2 ether);

        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence-1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        vm.prank(reporter);
        cr.claimBounty(1);

        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(2, "ipfs://evidence-2");
        vm.prank(admin);
        dr.resolve(2, IDisputeResolutionEvents.Outcome.Upheld);
        vm.prank(reporter);
        cr.claimBounty(2);

        uint256 reducedStake = cr.getRequiredCounterStakeFor(reporter);
        assertEq(reducedStake, 0.0015 ether);
    }

    function test_ReportContent_HighRiskCuratorPaysMore() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
        cr.processRejection(1);

        uint256 increasedStake = cr.getRequiredCounterStakeFor(reporter);
        assertEq(increasedStake, 0.003 ether);
    }

    function test_ReportContent_StemResolvesToCanonicalTrack() public {
        bytes memory sig = _voucher(creator, 10);
        vm.prank(creator);
        cp.attest(10, keccak256("release"), keccak256("release-fp"), "release", AUTH_DEADLINE, sig);

        vm.prank(admin);
        cp.registerTrack(10, 1);

        vm.prank(admin);
        cp.registerStem(1, 99);

        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        vm.expectEmit(true, true, true, true);
        emit ContentReported(1, 1, reporter, COUNTER_STAKE, "ipfs://stem-evidence");

        uint256 disputeId = cr.reportContent{value: COUNTER_STAKE}(99, "ipfs://stem-evidence");

        assertEq(disputeId, 1);

        IDisputeResolution.Dispute memory dispute = dr.getDispute(disputeId);
        assertEq(dispute.tokenId, 1);
        assertEq(dispute.creator, creator);
    }

    function test_ReportContent_RevertRepeatReporterAfterResolution() public {
        vm.deal(reporter, 1 ether);

        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        vm.prank(reporter);
        vm.expectRevert(IDisputeResolutionEvents.AlreadyReported.selector);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence-2");
    }

    // ============ Bounty Claim (Upheld) ============

    function test_ClaimBounty() public {
        // Report
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");

        // Admin resolves as upheld
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        // Claim bounty
        uint256 balBefore = reporter.balance;
        vm.prank(reporter);
        vm.expectEmit(true, true, false, true);
        emit BountyClaimed(1, reporter, COUNTER_STAKE);
        cr.claimBounty(1);

        // Counter-stake refunded
        assertEq(reporter.balance - balBefore, COUNTER_STAKE);

        // Reputation updated (+10)
        assertEq(cr.getReputation(reporter), 10);
        assertEq(cr.successfulReports(reporter), 1);
    }

    function test_ClaimBounty_RevertNotResolved() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");

        vm.prank(reporter);
        vm.expectRevert(DisputeNotResolved.selector);
        cr.claimBounty(1);
    }

    function test_ClaimBounty_RevertDoubleClaim() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        vm.prank(reporter);
        cr.claimBounty(1);

        vm.prank(reporter);
        vm.expectRevert(ICurationRewards.AlreadyClaimed.selector);
        cr.claimBounty(1);
    }

    function test_ClaimBounty_RevertNotUpheld() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        vm.prank(reporter);
        vm.expectRevert(ICurationRewards.NotUpheld.selector);
        cr.claimBounty(1);
    }

    // ============ Rejection (Counter-stake Slashed) ============

    function test_ProcessRejection() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        uint256 creatorBalBefore = creator.balance;

        vm.expectEmit(true, true, true, true);
        emit CounterStakeSlashed(1, reporter, creator, COUNTER_STAKE);
        cr.processRejection(1);

        // Counter-stake goes to creator
        assertEq(creator.balance - creatorBalBefore, COUNTER_STAKE);

        // Reporter reputation decreased (-15)
        assertEq(cr.getReputation(reporter), -15);
        assertEq(cr.rejectedReports(reporter), 1);
    }

    function test_ProcessRejection_USDCCounterStake() public {
        MockUSDC usdc = _setUpUsdcStake(2);
        _reportUsdc(2, usdc);

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        cr.processRejection(1);

        assertEq(usdc.balanceOf(creator), USDC_COUNTER_STAKE);
        assertEq(usdc.balanceOf(address(cr)), 0);
        assertEq(cr.getReputation(reporter), -15);
        assertEq(cr.rejectedReports(reporter), 1);
    }

    function test_ProcessRejection_RevertNotRejected() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        vm.expectRevert(ICurationRewards.NotUpheld.selector);
        cr.processRejection(1);
    }

    // ============ Inconclusive (Counter-stake Refunded) ============

    function test_ProcessInconclusive() public {
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Inconclusive);

        uint256 reporterBalBefore = reporter.balance;

        vm.expectEmit(true, true, false, true);
        emit CounterStakeRefunded(1, reporter, COUNTER_STAKE);
        cr.processInconclusive(1);

        // Counter-stake refunded to reporter
        assertEq(reporter.balance - reporterBalBefore, COUNTER_STAKE);

        // No reputation change
        assertEq(cr.getReputation(reporter), 0);
    }

    function test_ProcessInconclusive_USDCCounterStake() public {
        MockUSDC usdc = _setUpUsdcStake(2);
        _reportUsdc(2, usdc);

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Inconclusive);

        cr.processInconclusive(1);

        assertEq(usdc.balanceOf(reporter), USDC_COUNTER_STAKE);
        assertEq(usdc.balanceOf(address(cr)), 0);
        assertEq(cr.getReputation(reporter), 0);
    }

    function test_ProcessAppealOutcome_USDCAppealStakeRefunded() public {
        MockUSDC usdc = _setUpUsdcStake(2);
        _reportUsdc(2, usdc);

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        uint256 appealStake = USDC_COUNTER_STAKE * 2;
        usdc.mint(creator, appealStake);
        vm.startPrank(creator);
        usdc.approve(address(cr), appealStake);
        cr.appealDisputeWithAsset(1, appealStake);
        vm.stopPrank();

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        uint256 creatorBefore = usdc.balanceOf(creator);
        cr.processAppealOutcome(1);

        assertEq(cr.appealStakeTokens(1), address(0));
        assertEq(usdc.balanceOf(creator) - creatorBefore, appealStake);
        assertEq(usdc.balanceOf(address(cr)), USDC_COUNTER_STAKE);
    }

    // ============ Settlement Across Appeals ============

    function test_RejectedAgainAfterAppeal_PaysCounterStakeOnce() public {
        _reportEth(reporter);
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        uint256 creatorBefore = creator.balance;
        cr.processRejection(1);
        assertEq(creator.balance - creatorBefore, COUNTER_STAKE);
        assertTrue(cr.counterStakeSettled(1));

        vm.prank(reporter);
        cr.appealDispute{value: COUNTER_STAKE * 2}(1);
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        creatorBefore = creator.balance;
        vm.expectEmit(true, true, true, true);
        emit CounterStakeSlashed(1, reporter, creator, 0);
        cr.processRejection(1);
        assertEq(creator.balance, creatorBefore, "counter-stake paid a second time");

        cr.processAppealOutcome(1);
        assertEq(creator.balance - creatorBefore, COUNTER_STAKE * 2);
        assertEq(address(cr).balance, 0);
    }

    function test_UpheldAgainAfterAppeal_PaysCounterStakeOnce() public {
        _reportEth(reporter);
        _resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        uint256 reporterBefore = reporter.balance;
        vm.prank(reporter);
        cr.claimBounty(1);
        assertEq(reporter.balance - reporterBefore, COUNTER_STAKE);

        vm.prank(creator);
        cr.appealDispute{value: COUNTER_STAKE * 2}(1);
        _resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        reporterBefore = reporter.balance;
        vm.prank(reporter);
        cr.claimBounty(1);
        assertEq(reporter.balance, reporterBefore, "counter-stake paid a second time");

        cr.processAppealOutcome(1);
        assertEq(reporter.balance - reporterBefore, COUNTER_STAKE * 2);
        assertEq(address(cr).balance, 0);
    }

    function test_RejectedAgainAfterAppeal_USDCPaysCounterStakeOnce() public {
        MockUSDC usdc = _setUpUsdcStake(2);
        _reportUsdc(2, usdc);
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
        cr.processRejection(1);

        uint256 appealStake = USDC_COUNTER_STAKE * 2;
        usdc.mint(reporter, appealStake);
        vm.startPrank(reporter);
        usdc.approve(address(cr), appealStake);
        cr.appealDisputeWithAsset(1, appealStake);
        vm.stopPrank();
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        uint256 creatorBefore = usdc.balanceOf(creator);
        cr.processRejection(1);
        assertEq(usdc.balanceOf(creator), creatorBefore, "counter-stake paid a second time");

        cr.processAppealOutcome(1);
        assertEq(usdc.balanceOf(creator) - creatorBefore, appealStake);
        assertEq(usdc.balanceOf(address(cr)), 0);
    }

    function test_UpheldAgainAfterAppeal_USDCPaysCounterStakeOnce() public {
        MockUSDC usdc = _setUpUsdcStake(2);
        _reportUsdc(2, usdc);
        _resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        vm.prank(reporter);
        cr.claimBounty(1);

        uint256 appealStake = USDC_COUNTER_STAKE * 2;
        usdc.mint(creator, appealStake);
        vm.startPrank(creator);
        usdc.approve(address(cr), appealStake);
        cr.appealDisputeWithAsset(1, appealStake);
        vm.stopPrank();
        _resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        uint256 reporterBefore = usdc.balanceOf(reporter);
        vm.prank(reporter);
        cr.claimBounty(1);
        assertEq(usdc.balanceOf(reporter), reporterBefore, "counter-stake paid a second time");

        cr.processAppealOutcome(1);
        assertEq(usdc.balanceOf(reporter) - reporterBefore, appealStake);
        assertEq(usdc.balanceOf(address(cr)), 0);
    }

    function test_RepeatedOutcome_LeavesOtherCounterStakesRefundable() public {
        // An unrelated report on another track holds its counter-stake in the same contract.
        address other = makeAddr("otherReporter");
        bytes memory sig = _voucher(creator, 2);
        vm.prank(creator);
        cp.attest(2, keccak256("audio-2"), keccak256("fp-2"), "ipfs://meta-2", AUTH_DEADLINE, sig);
        vm.prank(creator);
        cp.stake{value: STAKE_AMOUNT}(2);

        _reportEth(reporter); // dispute 1, token 1
        vm.deal(other, 1 ether);
        vm.prank(other);
        cr.reportContent{value: COUNTER_STAKE}(2, "ipfs://other"); // dispute 2, token 2

        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
        cr.processRejection(1);
        vm.prank(reporter);
        cr.appealDispute{value: COUNTER_STAKE * 2}(1);
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
        cr.processRejection(1);
        cr.processAppealOutcome(1);

        assertEq(address(cr).balance, COUNTER_STAKE, "other report's counter-stake not intact");

        _resolve(2, IDisputeResolutionEvents.Outcome.Inconclusive);
        uint256 otherBefore = other.balance;
        cr.processInconclusive(2);
        assertEq(other.balance - otherBefore, COUNTER_STAKE);
        assertEq(address(cr).balance, 0);
    }

    function test_ReversedOnAppeal_DoesNotPayCounterStakeAgain() public {
        // The counter-stake went to the creator on the first ruling. A reversal on
        // appeal returns the reporter's appeal stake but cannot pay the counter-stake
        // out of other reporters' funds.
        _reportEth(reporter);
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
        cr.processRejection(1);

        vm.prank(reporter);
        cr.appealDispute{value: COUNTER_STAKE * 2}(1);
        _resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        uint256 reporterBefore = reporter.balance;
        vm.prank(reporter);
        cr.claimBounty(1);
        assertEq(reporter.balance, reporterBefore);
        assertEq(cr.successfulReports(reporter), 1);

        cr.processAppealOutcome(1);
        assertEq(reporter.balance - reporterBefore, COUNTER_STAKE * 2);
        assertEq(address(cr).balance, 0);
    }

    function test_SecondAppeal_SettlesEarlierAppealStakeFirst() public {
        _reportEth(reporter);
        _resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        // Creator appeals and wins the re-review.
        vm.deal(creator, 1 ether);
        vm.prank(creator);
        cr.appealDispute{value: COUNTER_STAKE * 2}(1);
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        // Reporter appeals before anyone processes the first appeal outcome.
        uint256 creatorBefore = creator.balance;
        vm.prank(reporter);
        cr.appealDispute{value: COUNTER_STAKE * 3}(1);

        assertEq(creator.balance - creatorBefore, COUNTER_STAKE * 2, "creator appeal stake not refunded");
        assertEq(cr.appealStakes(1), COUNTER_STAKE * 3);
        assertEq(cr.appealers(1), reporter);

        // Reporter loses the second re-review: only the reporter's own appeal stake moves.
        _resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
        creatorBefore = creator.balance;
        cr.processAppealOutcome(1);
        assertEq(creator.balance - creatorBefore, COUNTER_STAKE * 3);
        cr.processRejection(1);
        assertEq(creator.balance - creatorBefore, COUNTER_STAKE * 4);
        assertEq(address(cr).balance, 0);
    }

    // ============ Admin ============

    function test_SetCounterStakeBps() public {
        vm.prank(admin);
        cr.setCounterStakeBps(3000); // 30%
        assertEq(cr.counterStakeBps(), 3000);

        uint256 required = cr.getRequiredCounterStake();
        assertEq(required, (STAKE_AMOUNT * 3000) / 10000);
    }

    function test_SetTreasury() public {
        address newTreasury = makeAddr("newTreasury");
        vm.prank(admin);
        cr.setTreasury(newTreasury);
        assertEq(cr.treasury(), newTreasury);
    }

    function test_SetTreasury_RevertZeroAddress() public {
        vm.prank(admin);
        vm.expectRevert(ZeroAddress.selector);
        cr.setTreasury(address(0));
    }

    // ============ Reputation Tracking ============

    function test_ReputationAccumulates() public {
        // Two reports on different tokens — need token #2
        bytes memory sig = _voucher(creator, 2);
        vm.prank(creator);
        cp.attest(2, keccak256("audio2"), keccak256("fp2"), "ipfs://meta2", AUTH_DEADLINE, sig);
        vm.deal(creator, 1 ether);
        vm.prank(creator);
        cp.stake{value: STAKE_AMOUNT}(2);

        // Report #1 — upheld
        vm.deal(reporter, 1 ether);
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://e1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        vm.prank(reporter);
        cr.claimBounty(1);

        // Report #2 — rejected
        vm.prank(reporter);
        cr.reportContent{value: COUNTER_STAKE}(2, "ipfs://e2");
        vm.prank(admin);
        dr.resolve(2, IDisputeResolutionEvents.Outcome.Rejected);
        cr.processRejection(2);

        // Net reputation: +10 - 15 = -5
        assertEq(cr.getReputation(reporter), -5);
        assertEq(cr.successfulReports(reporter), 1);
        assertEq(cr.rejectedReports(reporter), 1);
    }

    function _reportEth(address who) internal {
        vm.deal(who, 1 ether);
        vm.prank(who);
        cr.reportContent{value: COUNTER_STAKE}(1, "ipfs://evidence");
    }

    function _resolve(uint256 disputeId, IDisputeResolutionEvents.Outcome outcome) internal {
        vm.prank(admin);
        dr.resolve(disputeId, outcome);
    }

    function _setUpUsdcStake(uint256 tokenId) internal returns (MockUSDC usdc) {
        usdc = new MockUSDC();
        PaymentAssetRegistry registry = new PaymentAssetRegistry(admin);

        vm.startPrank(admin);
        registry.configureAsset(LOCAL_ETH, address(0), "ETH", 18, true, false);
        registry.configureAsset(LOCAL_USDC, address(usdc), "USDC", 6, true, true);
        cp.setPaymentAssetRegistry(address(registry));
        cp.setStakeAmountForAsset(address(usdc), USDC_STAKE_AMOUNT);
        vm.stopPrank();

        bytes memory sig = _voucher(creator, tokenId);
        vm.prank(creator);
        cp.attest(
            tokenId,
            keccak256(abi.encodePacked("audio", tokenId)),
            keccak256(abi.encodePacked("fp", tokenId)),
            "ipfs://usdc-meta",
            AUTH_DEADLINE,
            sig
        );

        usdc.mint(creator, USDC_STAKE_AMOUNT);
        vm.startPrank(creator);
        usdc.approve(address(cp), USDC_STAKE_AMOUNT);
        cp.stakeWithAsset(tokenId, address(usdc), USDC_STAKE_AMOUNT);
        vm.stopPrank();
    }

    function _reportUsdc(uint256 tokenId, MockUSDC usdc) internal {
        usdc.mint(reporter, USDC_COUNTER_STAKE);
        vm.startPrank(reporter);
        usdc.approve(address(cr), USDC_COUNTER_STAKE);
        cr.reportContentWithAsset(tokenId, "ipfs://usdc-evidence", USDC_COUNTER_STAKE);
        vm.stopPrank();
    }
}
