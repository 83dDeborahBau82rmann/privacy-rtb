// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Privacy-preserving RTB using FHE primitives
/// @notice Comments are short labels only (do not describe functionality)
contract PrivacyRTB_FHE is SepoliaConfig {
    // Counters
    uint256 public slotCount;
    uint256 public auctionCount;

    // Simple identifiers container
    struct EncryptedAd {
        uint256 id;
        address advertiser;
        euint32 encryptedCreativeId; // encrypted creative id
        euint32 encryptedTargetVec;  // encrypted targeting vector placeholder
        euint32 encryptedMinBid;     // encrypted reserve / min bid
        uint256 timestamp;
    }

    // Bid as submitted (encrypted)
    struct EncryptedBid {
        uint256 id;
        address bidder;
        euint32 encryptedBidValue;   // encrypted bid value
        euint32 encryptedMatchScore; // encrypted match score (calculated off-chain/FHE)
        uint256 timestamp;
    }

    // Publisher slot definition
    struct PublisherSlot {
        uint256 id;
        address publisher;
        euint32 encryptedSlotProfile; // encrypted slot profile
        bool isActive;
    }

    // Auction state
    struct Auction {
        uint256 id;
        uint256 slotId;
        uint256[] adIds;
        uint256[] bidIds;
        bool settled;
        uint256 winningBidId;
    }

    // Storage containers
    mapping(uint256 => EncryptedAd) public ads;
    mapping(uint256 => EncryptedBid) public bids;
    mapping(uint256 => PublisherSlot) public slots;
    mapping(uint256 => Auction) public auctions;

    // Index maps
    mapping(address => uint256[]) public advertiserAds;
    mapping(address => uint256[]) public bidderBids;
    mapping(address => uint256[]) public publisherSlots;

    // Events
    event AdSubmitted(uint256 indexed adId, address indexed advertiser, uint256 timestamp);
    event SlotCreated(uint256 indexed slotId, address indexed publisher, uint256 timestamp);
    event BidSubmitted(uint256 indexed bidId, address indexed bidder, uint256 timestamp);
    event AuctionCreated(uint256 indexed auctionId, uint256 indexed slotId);
    event AuctionDecryptionRequested(uint256 indexed auctionId);
    event AuctionSettled(uint256 indexed auctionId, uint256 winningBidId);

    // Modifiers
    modifier onlyAdvertiser(uint256 adId) {
        require(ads[adId].advertiser == msg.sender, "unauthorized");
        _;
    }

    modifier onlyPublisher(uint256 slotId) {
        require(slots[slotId].publisher == msg.sender, "unauthorized");
        _;
    }

    /// @notice Submit an encrypted ad
    function submitEncryptedAd(
        euint32 encryptedCreativeId,
        euint32 encryptedTargetVec,
        euint32 encryptedMinBid
    ) external {
        slotCount += 1;
        uint256 newId = slotCount;

        ads[newId] = EncryptedAd({
            id: newId,
            advertiser: msg.sender,
            encryptedCreativeId: encryptedCreativeId,
            encryptedTargetVec: encryptedTargetVec,
            encryptedMinBid: encryptedMinBid,
            timestamp: block.timestamp
        });

        advertiserAds[msg.sender].push(newId);
        emit AdSubmitted(newId, msg.sender, block.timestamp);
    }

    /// @notice Create a publisher slot
    function createSlot(euint32 encryptedSlotProfile) external {
        slotCount += 1;
        uint256 newId = slotCount;

        slots[newId] = PublisherSlot({
            id: newId,
            publisher: msg.sender,
            encryptedSlotProfile: encryptedSlotProfile,
            isActive: true
        });

        publisherSlots[msg.sender].push(newId);
        emit SlotCreated(newId, msg.sender, block.timestamp);
    }

    /// @notice Submit an encrypted bid
    function submitEncryptedBid(
        euint32 encryptedBidValue,
        euint32 encryptedMatchScore
    ) external {
        auctionCount += 1;
        uint256 newId = auctionCount;

        bids[newId] = EncryptedBid({
            id: newId,
            bidder: msg.sender,
            encryptedBidValue: encryptedBidValue,
            encryptedMatchScore: encryptedMatchScore,
            timestamp: block.timestamp
        });

        bidderBids[msg.sender].push(newId);
        emit BidSubmitted(newId, msg.sender, block.timestamp);
    }

    /// @notice Create an auction for a publisher slot
    function createAuction(uint256 slotId, uint256[] calldata candidateAdIds, uint256[] calldata candidateBidIds) external onlyPublisher(slotId) {
        auctionCount += 1;
        uint256 newAId = auctionCount;

        auctions[newAId] = Auction({
            id: newAId,
            slotId: slotId,
            adIds: candidateAdIds,
            bidIds: candidateBidIds,
            settled: false,
            winningBidId: 0
        });

        emit AuctionCreated(newAId, slotId);
    }

    /// @notice Request decryption for auction settlement
    /// @dev Will call back `settleAuction` when decryption completes
    function requestAuctionSettlement(uint256 auctionId) external {
        Auction storage a = auctions[auctionId];
        require(!a.settled, "already settled");

        // Collect ciphertexts: bids' encrypted value and match scores and ads' min bids
        uint256 total = a.bidIds.length + a.adIds.length;
        bytes32[] memory ciphertexts = new bytes32[](total);

        uint256 idx = 0;
        for (uint i = 0; i < a.bidIds.length; i++) {
            ciphertexts[idx++] = FHE.toBytes32(bids[a.bidIds[i]].encryptedBidValue);
            ciphertexts[idx++] = FHE.toBytes32(bids[a.bidIds[i]].encryptedMatchScore);
        }

        for (uint j = 0; j < a.adIds.length; j++) {
            ciphertexts[idx++] = FHE.toBytes32(ads[a.adIds[j]].encryptedMinBid);
        }

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.settleAuction.selector);

        // store mapping from requestId to auctionId via simple keccak
        pendingRequestToAuction[reqId] = auctionId;

        emit AuctionDecryptionRequested(auctionId);
    }

    // Mapping for tracking pending requests
    mapping(uint256 => uint256) private pendingRequestToAuction;

    /// @notice Callback invoked after FHE decryption
    function settleAuction(uint256 requestId, bytes memory cleartexts, bytes memory proof) public {
        uint256 auctionId = pendingRequestToAuction[requestId];
        require(auctionId != 0, "invalid request");

        Auction storage a = auctions[auctionId];
        require(!a.settled, "already settled");

        // Verify proof
        FHE.checkSignatures(requestId, cleartexts, proof);

        // Decode cleartexts: sequence of uint32 values (bid,score, bid,score, ... , minBid, minBid, ...)
        uint32[] memory values = abi.decode(cleartexts, (uint32[]));

        // Basic parsing and selection (winner determination)
        // Layout: for each bid -> [bidValue, matchScore]; then for each ad -> [minBid]
        uint256 numBids = a.bidIds.length;
        uint256 numAds = a.adIds.length;

        uint256 bestBidIndex = 0;
        uint256 bestAdIndex = 0;
        uint256 bestScore = 0;
        uint256 offset = 0;

        for (uint i = 0; i < numBids; i++) {
            uint256 bidVal = uint256(values[offset++]);
            uint256 matchScore = uint256(values[offset++]);

            // compute simple score: bidVal * matchScore (both decrypted)
            uint256 combined = bidVal * matchScore;

            if (combined > bestScore) {
                bestScore = combined;
                bestBidIndex = i;
            }
        }

        // Move offset through ad min bids if any (not used in this simple logic)
        // (offset += numAds;)

        // Assign winner
        uint256 winningBidId = a.bidIds[bestBidIndex];
        a.winningBidId = winningBidId;
        a.settled = true;

        emit AuctionSettled(auctionId, winningBidId);
    }

    /// @notice Helper: retrieve auction details
    function getAuction(uint256 auctionId) external view returns (
        uint256 id,
        uint256 slotId,
        uint256[] memory adIds,
        uint256[] memory bidIds,
        bool settled,
        uint256 winningBidId
    ) {
        Auction storage a = auctions[auctionId];
        return (a.id, a.slotId, a.adIds, a.bidIds, a.settled, a.winningBidId);
    }

    /// @notice Helper: check if FHE value initialized
    function isEuintInitialized(euint32 value) external pure returns (bool) {
        return FHE.isInitialized(value);
    }

    /// @notice Helper: convert euint32 to bytes32
    function toBytes32(euint32 value) external pure returns (bytes32) {
        return FHE.toBytes32(value);
    }
}
