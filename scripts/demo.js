const hre = require("hardhat");

async function main() {
    // Get local accounts to represent the users
    const [alice, bob, charlie, dave] = await hre.ethers.getSigners();
    const users = [
        { name: "Alice", address: alice.address },
        { name: "Bob", address: bob.address },
        { name: "Charlie", address: charlie.address },
        { name: "Dave", address: dave.address },
    ];

    console.log("========================================");
    console.log("ACCOUNT ADDRESSES");
    console.log("========================================");
    users.forEach(u => console.log(`${u.name}: ${u.address}`));
    console.log("\n");

    console.log("========================================");
    console.log("SMART CONTRACTS DEPLOYMENT");
    console.log("========================================");

    // Deploy TrustToken contract
    const TrustToken = await hre.ethers.getContractFactory("TrustToken");
    const trustToken = await TrustToken.deploy();
    await trustToken.waitForDeployment();
    console.log(`TrustToken deployed to: ${trustToken.target}`);

    // Deploy Trust contract
    const Trust = await hre.ethers.getContractFactory("Trust");
    const trust = await Trust.deploy(trustToken.target);
    await trust.waitForDeployment();
    console.log(`Trust deployed to: ${trust.target}\n`);


    console.log("========================================");
    console.log("MINTING TRUST TOKENS");
    console.log("========================================");

    // We loop through the accounts to have each of them mint tokens
    const signers = [alice, bob, charlie, dave];
    const names = ["Alice", "Bob", "Charlie", "Dave"];

    // Define a different amount of ETH for each signer to spend
    const amountsToSpend = ["1.0", "2.5", "0.5", "4.0"];

    for (let i = 0; i < signers.length; i++) {
        const signer = signers[i];
        const name = names[i];
        const ethToSpend = hre.ethers.parseEther(amountsToSpend[i]);

        // --- BEFORE BALANCES ---
        const ethBalanceBefore = await hre.ethers.provider.getBalance(signer.address);
        const trstBalanceBefore = await trustToken.balanceOf(signer.address);

        console.log(`\n--- ${name} ---`);
        console.log(`Before Minting: ${hre.ethers.formatEther(ethBalanceBefore)} ETH | ${hre.ethers.formatEther(trstBalanceBefore)} TRST`);
        console.log(`> Spending ${amountsToSpend[i]} ETH...`);

        // --- MINTING ---
        const mintTx = await trustToken.connect(signer).mint({ value: ethToSpend });
        await mintTx.wait();

        // --- AFTER BALANCES ---
        const ethBalanceAfter = await hre.ethers.provider.getBalance(signer.address);
        const trstBalanceAfter = await trustToken.balanceOf(signer.address);

        console.log(`After Minting:  ${hre.ethers.formatEther(ethBalanceAfter)} ETH | ${hre.ethers.formatEther(trstBalanceAfter)} TRST`);
    }
    console.log("\n");

    console.log("========================================");
    console.log("GROUP CREATION & JOINING");
    console.log("========================================");

    // Alice creates the group and adds Bob and Charlie
    const createTx = await trust.connect(alice).createGroup("Serate al bar", [bob.address, charlie.address]);
    await createTx.wait();

    // Retrieve the generated group ID
    const groupID = await trust.groupCounter();
    const groupData = await trust.groups(groupID);

    console.log(`Alice created group "${groupData.name}" with ID: ${groupID}`);
    console.log(`-> Members added: Bob (${bob.address}) and Charlie (${charlie.address})`);

    // Dave joins the group
    const joinTx = await trust.connect(dave).joinGroup(groupID);
    await joinTx.wait();
    console.log(`Dave joined the group with ID ${groupID}\n`);

    console.log("========================================");
    console.log("ADDING DEBTS");
    console.log("========================================");

    // Users add their debts (msg.sender is the debtor)
    await (await trust.connect(alice).addDebt(groupID, bob.address, 10)).wait();
    await (await trust.connect(bob).addDebt(groupID, charlie.address, 7)).wait();
    await (await trust.connect(bob).addDebt(groupID, dave.address, 4)).wait();
    await (await trust.connect(charlie).addDebt(groupID, alice.address, 5)).wait();
    await (await trust.connect(dave).addDebt(groupID, alice.address, 12)).wait();
    console.log("All debts added successfully.\n");

    // Helper function to print the debt graph
    const printGraph = async (phaseName) => {
        console.log("----------------------------------------");
        console.log(`DEBT GRAPH: ${phaseName}`);
        console.log("----------------------------------------");
        let hasDebts = false;

        for (const debtor of users) {
            for (const creditor of users) {
                if (debtor.address !== creditor.address) {
                    const amount = await trust.debts(groupID, debtor.address, creditor.address);
                    if (amount > 0n) {
                        console.log(`${debtor.name} owes ${creditor.name}: ${amount}`);
                        hasDebts = true;
                    }
                }
            }
        }
        if (!hasDebts) console.log("No debts found.");
        console.log("\n");
    };

    // Print initial graph
    await printGraph("BEFORE SIMPLIFICATION");

    console.log("========================================");
    console.log("SIMPLIFYING DEBTS");
    console.log("========================================");

    // Execute the simplification algorithm
    const simplifyTx = await trust.connect(alice).simplifyDebts(groupID);
    await simplifyTx.wait();
    console.log(`Debts simplified for group ${groupID}\n`);

    // Print final graph
    await printGraph("AFTER SIMPLIFICATION");

    console.log("========================================");
    console.log("SETTLING SOME DEBTS");
    console.log("========================================");

    // 1. Dave tries to pay Alice 8 TRST (More than he owes)
    console.log("Dave attempts to pay Alice 8 TRST...");
    try {
        // We expect this to fail
        const overpayTx = await trust.connect(dave).settleDebt(groupID, alice.address, 8n);
        await overpayTx.wait();
    } catch (error) {
        // The contract correctly prevents this because of the require() statement
        console.log("*transaction reverted* as expected: Dave tried to pay more than he owes.");
    }

    // 2. Dave successfully pays Alice 5 TRST
    console.log("\nDave prepares to pay Alice 5 TRST...");

    // Dave must approve the Trust contract to spend 5 of his tokens
    const approveTx = await trustToken.connect(dave).approve(trust.target, 5n);
    await approveTx.wait();
    console.log("Dave approved the Trust contract.");

    // Dave calls settleDebt
    const settleTx = await trust.connect(dave).settleDebt(groupID, alice.address, 5n);
    await settleTx.wait();
    console.log("Dave *successfully paid* Alice 5 TRST.");

    // Print the final debt graph
    await printGraph("AFTER DAVE'S PARTIAL DEBT SETTLEMENT");


}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});