const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { expect } = require("chai");
const { ethers } = require("hardhat");
const zeroAddress = "0x0000000000000000000000000000000000000000"; 

describe("Trust System - Full Suite", function () {

  async function deployFixture() {
    const [owner, addr1, addr2, addr3, addr4] = await ethers.getSigners();
    const TrustToken = await ethers.getContractFactory("TrustToken");
    const trustToken = await TrustToken.deploy();
    const Trust = await ethers.getContractFactory("Trust");
    const trust = await Trust.deploy(await trustToken.getAddress());
    return { trustToken, trust, owner, addr1, addr2, addr3, addr4 };
  }

  // ==========================================
  // 1. TRUSTTOKEN.SOL TESTS
  // ==========================================
  describe("TrustToken (ERC20)", function () {
    it("Should have the correct name and symbol", async function () {
      const { trustToken } = await loadFixture(deployFixture);
      expect(await trustToken.name()).to.equal("Trust Token");
      expect(await trustToken.symbol()).to.equal("TRST");
    });

    describe("mint()", function () {
      it("Success: Should emit the implicit Transfer event (from address 0)", async function () {
        const { trustToken, addr1 } = await loadFixture(deployFixture);
        const value = ethers.parseEther("1");
        await expect(trustToken.connect(addr1).mint({ value: value }))
          .to.emit(trustToken, "Transfer")
          .withArgs(ethers.ZeroAddress, addr1.address, value * 1000n);
      });

      it("Require: Fails if msg.value is 0", async function () {
        const { trustToken, addr1 } = await loadFixture(deployFixture);
        await expect(trustToken.connect(addr1).mint({ value: 0 }))
          .to.be.revertedWith("You should send some Ethers to buy tokens");
      });
    });

    it("Logic: Should mint tokens at the rate of 1000 TRST per 1 ETH", async function () {
      const { trustToken, addr1 } = await loadFixture(deployFixture);
      const ethSent = ethers.parseEther("1"); // 1 ETH
      const expectedTokens = ethSent * 1000n; // 1000 TRST

      await trustToken.connect(addr1).mint({ value: ethSent });

      const balance = await trustToken.balanceOf(addr1.address);
      expect(balance).to.equal(expectedTokens);
    });
  });

  // ==========================================
  // 2. TRUST.SOL TESTS
  // ==========================================
  describe("Trust (Logic)", function () {

    describe("Deployment", function () {
      it("Success: Correctly sets the token address", async function () {
        const { trust, trustToken } = await loadFixture(deployFixture);
        expect(await trust.trustToken()).to.equal(await trustToken.getAddress());
      });
    });

    describe("createGroup()", function () {
      it("Success: Creates group and emits GroupCreated", async function () {
        // We extract additional signers (addr1, addr2) to test the new functionality
        const { trust, owner, addr1, addr2 } = await loadFixture(deployFixture);

        // Pass the array of addresses as the second argument
        await expect(trust.createGroup("Vacation", [addr1.address, addr2.address]))
          .to.emit(trust, "GroupCreated")
          .withArgs(1, "Vacation", owner.address);
      });

      it("Logic: The creator must be a member", async function () {
        const { trust, owner } = await loadFixture(deployFixture);

        // Passing an empty array since we only care about the creator here
        await trust.createGroup("Vacation", []);
        expect(await trust.isMember(1, owner.address)).to.be.true;
      });

      it("Logic: Other members must be added and emit MemberJoined", async function () {
        const { trust, addr1, addr2 } = await loadFixture(deployFixture);

        // Create the group with two additional members
        const tx = await trust.createGroup("Vacation", [addr1.address, addr2.address]);

        // Check that the MemberJoined events were emitted for both added members
        await expect(tx)
          .to.emit(trust, "MemberJoined")
          .withArgs(1, addr1.address);
        await expect(tx)
          .to.emit(trust, "MemberJoined")
          .withArgs(1, addr2.address);

        // Verify that the mapping successfully registered them
        expect(await trust.isMember(1, addr1.address)).to.be.true;
        expect(await trust.isMember(1, addr2.address)).to.be.true;
      });

      it("Safety: Ignores the zero address if passed in the array", async function () {
        const { trust } = await loadFixture(deployFixture);
        
        
        
        await trust.createGroup("Vacation", [zeroAddress]);
        
        // The transaction succeeds, but the zero address should NOT be registered as a member
        expect(await trust.isMember(1, zeroAddress)).to.be.false;
      });

      it("Safety: Ignores the creator if they are accidentally included in the array", async function () {
        const { trust, owner } = await loadFixture(deployFixture);
        
        const tx = await trust.createGroup("Vacation", [owner.address]);
        
        // Because the creator is added before the loop, the loop should skip them.
        // Therefore, the MemberJoined event should not be emitted from inside the loop.
        await expect(tx).to.not.emit(trust, "MemberJoined");
        
        // But they must still be a member from the initial setup
        expect(await trust.isMember(1, owner.address)).to.be.true;
      });

      it("Safety: Handles duplicate addresses gracefully", async function () {
        const { trust, addr1 } = await loadFixture(deployFixture);
        
        // Pass addr1 twice in the array
        const tx = await trust.createGroup("Vacation", [addr1.address, addr1.address]);
        
        // The transaction shouldn't revert, and the member should be added successfully
        expect(await trust.isMember(1, addr1.address)).to.be.true;
        
      });

    });

    describe("joinGroup()", function () {
      it("Success: New member joins and emits MemberJoined", async function () {
        const { trust, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await expect(trust.connect(addr1).joinGroup(1))
          .to.emit(trust, "MemberJoined")
          .withArgs(1, addr1.address);
      });

      it("Require: Fails if the group does not exist", async function () {
        const { trust, addr1 } = await loadFixture(deployFixture);
        await expect(trust.connect(addr1).joinGroup(999))
          .to.be.revertedWith("The group does not exist");
      });

      it("Require: Fails if already a member", async function () {
        const { trust, owner } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await expect(trust.joinGroup(1))
          .to.be.revertedWith("You're already member of this group");
      });
    });

    describe("addDebt()", function () {
      it("Require: Fails if the group does not exist", async function () {
        const { trust, owner } = await loadFixture(deployFixture);
        await expect(trust.addDebt(999, owner.address, 100))
          .to.be.revertedWith("The group does not exist");
      });

      it("Require: The debtor must be in the group", async function () {
        const { trust, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await expect(trust.connect(addr1).addDebt(1, ethers.ZeroAddress, 100))
          .to.be.revertedWith("You're not member of the group, you cannot add debts");
      });

      it("Require: The creditor must be in the group", async function () {
        const { trust, owner, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await expect(trust.addDebt(1, addr1.address, 100))
          .to.be.revertedWith("The creditor is not inside the group");
      });

      it("Require: Amount must be > 0", async function () {
        const { trust, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await trust.connect(addr1).joinGroup(1);
        await expect(trust.addDebt(1, addr1.address, 0))
          .to.be.revertedWith("The amount should be greater than 0");
      });

      it("Require: Cannot have a debt with oneself", async function () {
        const { trust, owner } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await expect(trust.addDebt(1, owner.address, 100))
          .to.be.revertedWith("You cannot have a debt with yourself");
      });

      it("Success: Registers debt and emits DebtAdded", async function () {
        const { trust, owner, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await trust.connect(addr1).joinGroup(1);
        await expect(trust.connect(addr1).addDebt(1, owner.address, 50))
          .to.emit(trust, "DebtAdded")
          .withArgs(1, addr1.address, owner.address, 50);
      });
    });

describe("submitSimplifiedDebts()", function () {
      
      async function generateSignature(signer, groupId, debtors, creditors, amounts) {
        const messageHash = ethers.solidityPackedKeccak256(
          ["uint256", "address[]", "address[]", "uint256[]"],
          [groupId, debtors, creditors, amounts]
        );
        
        return await signer.signMessage(ethers.getBytes(messageHash));
      }

      it("Require: Fails if the group does not exist", async function () {
        const { trust, owner } = await loadFixture(deployFixture);
        
        await expect(
          trust.submitSimplifiedDebts(999, [], [], [], "0x")
        ).to.be.revertedWith("The group does not exist");
      });

      it("Require: Fails if arrays have different lengths", async function () {
        const { trust, addr1, addr2 } = await loadFixture(deployFixture);
        await trust.createGroup("TestGroup", [addr1.address, addr2.address]);

        await expect(
          trust.submitSimplifiedDebts(1, [addr1.address], [], [], "0x")
        ).to.be.revertedWith("Invalid array lenght");
      });

      it("Require: Fails with invalid signature or if signer is not the creator", async function () {
        const { trust, owner, addr1, addr2 } = await loadFixture(deployFixture);
        await trust.createGroup("TestGroup", [addr1.address, addr2.address]);

        const debtors = [addr1.address];
        const creditors = [addr2.address];
        const amounts = [100];

        const invalidSignature = await generateSignature(addr1, 1, debtors, creditors, amounts);

        await expect(
          trust.submitSimplifiedDebts(1, debtors, creditors, amounts, invalidSignature)
        ).to.be.revertedWith("Invalid signature or you're not the creator");
      });

      it("Success: Submits simplified debts and emits DebtsSimplified", async function () {
        const { trust, owner, addr1, addr2 } = await loadFixture(deployFixture);
        
        await trust.createGroup("TestGroup", [addr1.address, addr2.address]);

        const debtors = [addr1.address];
        const creditors = [addr2.address];
        const amounts = [50];

        // The owner signs the data
        const signature = await generateSignature(owner, 1, debtors, creditors, amounts);

        await expect(
          trust.submitSimplifiedDebts(1, debtors, creditors, amounts, signature)
        )
          .to.emit(trust, "DebtsSimplified")
          .withArgs(1);
      });

      it("Logic: Successfully overwrites old debts with the new ones off-chain", async function () {
        const { trust, owner, addr1, addr2 } = await loadFixture(deployFixture);
        
        // createGroup adds addr1 e addr2 to the group
        await trust.createGroup("TestGroup", [addr1.address, addr2.address]);

        // Old debt: addr1 owes 100 to owner
        await trust.connect(addr1).addDebt(1, owner.address, 100);

        // New debts computed off-chain: addr1 owes 50 to addr2
        const debtors = [addr1.address];
        const creditors = [addr2.address];
        const amounts = [50];

        const signature = await generateSignature(owner, 1, debtors, creditors, amounts);
        await trust.submitSimplifiedDebts(1, debtors, creditors, amounts, signature);

        // Verify the old debt was correctly deleted
        await expect(
          trust.connect(addr1).settleDebt(1, owner.address, 100)
        ).to.be.revertedWith("You don't owe so much to this person.");
      });

    });

    describe("settleDebt()", function () {
      it("Require: Fails if the group does not exist", async function () {
        const { trust, owner } = await loadFixture(deployFixture);
        await expect(trust.settleDebt(999, owner.address, 100))
          .to.be.revertedWith("The group does not exist");
      });

      it("Require: Fails if the recorded debt is insufficient", async function () {
        const { trust, owner, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await trust.connect(addr1).joinGroup(1);
        await expect(trust.connect(addr1).settleDebt(1, owner.address, 100))
          .to.be.revertedWith("You don't owe so much to this person.");
      });

      it("Success: Updates balances after settlement", async function () {
        const { trust, trustToken, owner, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await trust.connect(addr1).joinGroup(1);
        await trust.connect(addr1).addDebt(1, owner.address, 100);

        await trustToken.connect(addr1).mint({ value: ethers.parseEther("1") });
        await trustToken.connect(addr1).approve(await trust.getAddress(), 100);

        // Check balances before and after
        await expect(() => trust.connect(addr1).settleDebt(1, owner.address, 100))
          .to.changeTokenBalances(trustToken, [addr1, owner], [-100, 100]);
      });

      it("Require: Fails if debtor has not approved the Trust contract", async function () {
        const { trust, trustToken, owner, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await trust.connect(addr1).joinGroup(1);
        await trust.connect(addr1).addDebt(1, owner.address, 100);
        await trustToken.connect(addr1).mint({ value: ethers.parseEther("1") });

        await expect(trust.connect(addr1).settleDebt(1, owner.address, 100)).to.be.reverted;
      });

      it("Require: Fails if debtor has insufficient token balance", async function () {
        const { trust, trustToken, owner, addr1 } = await loadFixture(deployFixture);
        await trust.createGroup("Test", [zeroAddress]);
        await trust.connect(addr1).joinGroup(1);
        await trust.connect(addr1).addDebt(1, owner.address, 100);

        await trustToken.connect(addr1).approve(await trust.getAddress(), 100);
        await expect(trust.connect(addr1).settleDebt(1, owner.address, 100)).to.be.reverted;
      });
    });
  });
});