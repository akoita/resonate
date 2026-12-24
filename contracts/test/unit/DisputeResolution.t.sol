// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {DisputeResolution} from "../../src/core/DisputeResolution.sol";
import {IDisputeResolution} from "../../src/interfaces/IDisputeResolution.sol";
import {IDisputeResolutionEvents} from "../../src/interfaces/IDisputeResolutionEvents.sol";

/**
 * @title DisputeResolution Unit Tests
 * @notice Tests dispute lifecycle: file → evidence → review → resolve
 */
contract DisputeResolutionTest is Test, IDisputeResolutionEvents {
    DisputeResolution public dr;

    address public admin = makeAddr("admin");
    address public reporter = makeAddr("reporter");
    address public creator = makeAddr("creator");
    address public juror1 = makeAddr("juror1");
    address public juror2 = makeAddr("juror2");
    address public juror3 = makeAddr("juror3");
    address public juror4 = makeAddr("juror4");

    function setUp() public {
        dr = new DisputeResolution(admin, 0);

        vm.startPrank(admin);
        dr.registerJuror(juror1);
        dr.registerJuror(juror2);
        dr.registerJuror(juror3);
        dr.registerJuror(juror4);
        vm.stopPrank();
    }

    // ============ Filing ============

    function test_FileDispute() public {
        vm.expectEmit(true, true, true, true);
        emit DisputeFiled(1, 42, reporter, creator, "ipfs://evidence1", 0);

        uint256 id = dr.fileDispute(42, reporter, creator, "ipfs://evidence1");
        assertEq(id, 1);
        assertEq(dr.disputeCount(), 1);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(d.tokenId, 42);
        assertEq(d.reporter, reporter);
        assertEq(d.creator, creator);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.Filed));
        assertEq(uint256(d.outcome), uint256(IDisputeResolutionEvents.Outcome.Pending));
    }

    function test_FileDispute_RevertActiveExists() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.expectRevert(IDisputeResolutionEvents.ActiveDisputeExists.selector);
        dr.fileDispute(42, reporter, creator, "ipfs://e2");
    }

    function test_FileMultipleTokens() public {
        dr.fileDispute(1, reporter, creator, "ipfs://e1");
        dr.fileDispute(2, reporter, creator, "ipfs://e2");
        assertEq(dr.disputeCount(), 2);
        assertEq(dr.getActiveDispute(1), 1);
        assertEq(dr.getActiveDispute(2), 2);
    }

    function test_FileDispute_RevertRepeatReporterAfterResolution() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        vm.expectRevert(IDisputeResolutionEvents.AlreadyReported.selector);
        dr.fileDispute(42, reporter, creator, "ipfs://e2");
    }

    function test_FileDispute_AfterResolution_AllowsDifferentReporter() public {
        address anotherReporter = makeAddr("anotherReporter");

        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        uint256 id2 = dr.fileDispute(42, anotherReporter, creator, "ipfs://e2");
        assertEq(id2, 2);
        assertEq(dr.getActiveDispute(42), 2);
    }

    // ============ Evidence ============

    function test_SubmitEvidence() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(reporter);
        vm.expectEmit(true, true, false, true);
        emit EvidenceSubmitted(1, reporter, "ipfs://proof", 0);
        dr.submitEvidence(1, "ipfs://proof");

        DisputeResolution.Evidence memory e = dr.getEvidence(1, 0);
        assertEq(e.submitter, reporter);
        assertEq(e.evidenceURI, "ipfs://proof");
    }

    function test_SubmitEvidence_TransitionsToEvidenceStatus() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(creator);
        dr.submitEvidence(1, "ipfs://counter-proof");

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.Evidence));
    }

    function test_SubmitEvidence_RevertNotParty() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        address outsider = makeAddr("outsider");
        vm.prank(outsider);
        vm.expectRevert(NotDisputeParty.selector);
        dr.submitEvidence(1, "ipfs://spam");
    }

    function test_SubmitEvidence_RevertMaxReached() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        for (uint256 i = 0; i < 5; i++) {
            vm.prank(reporter);
            dr.submitEvidence(1, "ipfs://proof");
        }

        vm.prank(reporter);
        vm.expectRevert(IDisputeResolutionEvents.MaxEvidenceReached.selector);
        dr.submitEvidence(1, "ipfs://one-too-many");
    }

    function test_SubmitEvidence_BothPartiesCanSubmit() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(reporter);
        dr.submitEvidence(1, "ipfs://reporter-proof");

        vm.prank(creator);
        dr.submitEvidence(1, "ipfs://creator-defense");

        assertEq(dr.totalEvidenceCounts(1), 2);
    }

    function test_SubmitEvidence_RevertAfterResolved() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        vm.prank(reporter);
        vm.expectRevert(IDisputeResolutionEvents.DisputeAlreadyResolved.selector);
        dr.submitEvidence(1, "ipfs://too-late");
    }

    // ============ Resolution ============

    function test_Resolve_Upheld() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        vm.expectEmit(true, true, false, true);
        emit DisputeResolved(1, 42, IDisputeResolutionEvents.Outcome.Upheld, admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.Resolved));
        assertEq(uint256(d.outcome), uint256(IDisputeResolutionEvents.Outcome.Upheld));
        assertTrue(d.resolvedAt > 0);

        // Active dispute cleared
        assertEq(dr.getActiveDispute(42), 0);
    }

    function test_Resolve_Rejected() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.outcome), uint256(IDisputeResolutionEvents.Outcome.Rejected));
    }

    function test_Resolve_Inconclusive() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Inconclusive);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.outcome), uint256(IDisputeResolutionEvents.Outcome.Inconclusive));
    }

    function test_Resolve_RevertNotOwner() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(reporter);
        vm.expectRevert();
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
    }

    function test_Resolve_RevertPendingOutcome() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        vm.expectRevert(IDisputeResolutionEvents.InvalidOutcome.selector);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Pending);
    }

    function test_Resolve_RevertAlreadyResolved() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        vm.prank(admin);
        vm.expectRevert(IDisputeResolutionEvents.DisputeAlreadyResolved.selector);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
    }

    // ============ Mark Under Review ============

    function test_MarkUnderReview() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.markUnderReview(1);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.UnderReview));
    }

    function test_MarkUnderReview_RevertNotOwner() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(reporter);
        vm.expectRevert();
        dr.markUnderReview(1);
    }

    // ============ Jury Arbitration ============

    function test_EscalateToJury_AssignsJurors() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.markUnderReview(1);

        vm.prank(admin);
        dr.escalateToJury(1);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.Escalated));
        assertEq(d.jurorCount, 3);
        assertTrue(d.escalatedAt > 0);
        assertTrue(d.juryDeadlineAt > d.escalatedAt);

        address[] memory assigned = dr.getAssignedJurors(1);
        assertEq(assigned.length, 3);
    }

    function test_EscalateToJury_RevertWithoutReview() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        vm.expectRevert(IDisputeResolutionEvents.InvalidDisputeStatus.selector);
        dr.escalateToJury(1);
    }

    function test_CastJuryVote_AndFinalizeReporterWin() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.startPrank(admin);
        dr.markUnderReview(1);
        dr.escalateToJury(1);
        vm.stopPrank();

        address[] memory assigned = dr.getAssignedJurors(1);

        vm.prank(assigned[0]);
        dr.castJuryVote(1, IDisputeResolutionEvents.JuryVote.Reporter);
        vm.prank(assigned[1]);
        dr.castJuryVote(1, IDisputeResolutionEvents.JuryVote.Reporter);

        dr.finalizeJuryDecision(1);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.Resolved));
        assertEq(uint256(d.outcome), uint256(IDisputeResolutionEvents.Outcome.Upheld));
        assertEq(d.votesForReporter, 2);
        assertEq(dr.getActiveDispute(42), 0);
    }

    function test_FinalizeJuryDecision_RevertUntilMajorityOrDeadline() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.startPrank(admin);
        dr.markUnderReview(1);
        dr.escalateToJury(1);
        vm.stopPrank();

        address[] memory assigned = dr.getAssignedJurors(1);

        vm.prank(assigned[0]);
        dr.castJuryVote(1, IDisputeResolutionEvents.JuryVote.Reporter);

        vm.expectRevert(IDisputeResolutionEvents.JuryVotePending.selector);
        dr.finalizeJuryDecision(1);
    }

    function test_FinalizeJuryDecision_InconclusiveAfterDeadline() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.startPrank(admin);
        dr.markUnderReview(1);
        dr.escalateToJury(1);
        vm.stopPrank();

        vm.warp(block.timestamp + 8 days);
        dr.finalizeJuryDecision(1);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.outcome), uint256(IDisputeResolutionEvents.Outcome.Inconclusive));
    }

    // ============ Appeals ============

    function test_Appeal_CreatorAppealsUpheld() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        // Creator is the loser when dispute is upheld
        dr.appeal(1, creator);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.Appealed));
        assertEq(uint256(d.outcome), uint256(IDisputeResolutionEvents.Outcome.Pending));
        assertEq(d.appealCount, 1);
        assertEq(d.resolvedAt, 0);
        // Active dispute should be restored
        assertEq(dr.getActiveDispute(42), 1);
    }

    function test_Appeal_ReporterAppealsRejected() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        // Reporter is the loser when dispute is rejected
        dr.appeal(1, reporter);

        IDisputeResolution.Dispute memory d = dr.getDispute(1);
        assertEq(d.appealCount, 1);
        assertEq(uint256(d.status), uint256(IDisputeResolutionEvents.DisputeStatus.Appealed));
    }

    function test_Appeal_MaxTwoAppeals() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        // First resolve + appeal
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        dr.appeal(1, creator);

        // Re-resolve + second appeal
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        dr.appeal(1, creator);

        // Third appeal should revert
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        vm.expectRevert(IDisputeResolutionEvents.MaxAppealsReached.selector);
        dr.appeal(1, creator);
    }

    function test_Appeal_AllowedUntilWindowEnds() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);

        vm.warp(block.timestamp + dr.APPEAL_WINDOW());
        assertFalse(dr.isFinal(1));
        dr.appeal(1, reporter);
        assertEq(dr.getDispute(1).appealCount, 1);
    }

    function test_Appeal_RevertAfterWindow() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        uint256 closesAt = block.timestamp + dr.APPEAL_WINDOW();

        vm.warp(closesAt + 1);
        assertTrue(dr.isFinal(1));
        vm.expectRevert(abi.encodeWithSelector(IDisputeResolutionEvents.AppealWindowClosed.selector, 1, closesAt));
        dr.appeal(1, creator);
    }

    function test_IsFinal_States() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");
        assertFalse(dr.isFinal(1)); // not resolved

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        assertFalse(dr.isFinal(1)); // window open

        dr.appeal(1, creator);
        assertFalse(dr.isFinal(1)); // appealed, pending

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Rejected);
        assertFalse(dr.isFinal(1)); // one appeal left

        dr.appeal(1, reporter);
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);
        assertTrue(dr.isFinal(1)); // appeals used up

        dr.fileDispute(43, reporter, creator, "ipfs://e2");
        vm.prank(admin);
        dr.resolve(2, IDisputeResolutionEvents.Outcome.Inconclusive);
        assertTrue(dr.isFinal(2)); // cannot be appealed
    }

    function test_Appeal_RevertNotLosingParty() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        // Reporter (winner) tries to appeal
        vm.expectRevert(IDisputeResolutionEvents.NotLosingParty.selector);
        dr.appeal(1, reporter);
    }

    function test_Appeal_RevertInconclusive() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");
        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Inconclusive);

        // Inconclusive disputes cannot be appealed
        vm.expectRevert(IDisputeResolutionEvents.InvalidOutcome.selector);
        dr.appeal(1, creator);
    }

    function test_Appeal_RevertNotResolved() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        // Can't appeal a dispute that hasn't been resolved
        vm.expectRevert(DisputeNotResolved.selector);
        dr.appeal(1, creator);
    }

    function test_Appeal_CanSubmitEvidenceAfter() public {
        dr.fileDispute(42, reporter, creator, "ipfs://e1");

        vm.prank(admin);
        dr.resolve(1, IDisputeResolutionEvents.Outcome.Upheld);

        // Appeal
        dr.appeal(1, creator);

        // Both parties can submit new evidence after appeal
        vm.prank(creator);
        dr.submitEvidence(1, "ipfs://new-defense");

        vm.prank(reporter);
        dr.submitEvidence(1, "ipfs://more-proof");
    }
}
