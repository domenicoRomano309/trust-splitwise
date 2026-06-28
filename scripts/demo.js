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

    const signers = [alice, bob, charlie, dave];
    const names = ["Alice", "Bob", "Charlie", "Dave"];
    const amountsToSpend = ["1.0", "2.5", "0.5", "4.0"];

    for (let i = 0; i < signers.length; i++) {
        const signer = signers[i];
        const name = names[i];
        const ethToSpend = hre.ethers.parseEther(amountsToSpend[i]);

        const ethBalanceBefore = await hre.ethers.provider.getBalance(signer.address);
        const trstBalanceBefore = await trustToken.balanceOf(signer.address);

        console.log(`\n--- ${name} ---`);
        console.log(`Before Minting: ${hre.ethers.formatEther(ethBalanceBefore)} ETH | ${hre.ethers.formatEther(trstBalanceBefore)} TRST`);
        console.log(`> Spending ${amountsToSpend[i]} ETH...`);

        const mintTx = await trustToken.connect(signer).mint({ value: ethToSpend });
        await mintTx.wait();

        const ethBalanceAfter = await hre.ethers.provider.getBalance(signer.address);
        const trstBalanceAfter = await trustToken.balanceOf(signer.address);

        console.log(`After Minting:  ${hre.ethers.formatEther(ethBalanceAfter)} ETH | ${hre.ethers.formatEther(trstBalanceAfter)} TRST`);
    }
    console.log("\n");

    console.log("========================================");
    console.log("GROUP CREATION & JOINING");
    console.log("========================================");

    const createTx = await trust.connect(alice).createGroup("Serate al bar", [bob.address, charlie.address]);
    await createTx.wait();

    const groupID = await trust.groupCounter();
    const groupData = await trust.groups(groupID);

    console.log(`Alice created group "${groupData.name}" with ID: ${groupID}`);
    console.log(`-> Members added: Bob (${bob.address}) and Charlie (${charlie.address})`);

    const joinTx = await trust.connect(dave).joinGroup(groupID);
    await joinTx.wait();
    console.log(`Dave joined the group with ID ${groupID}\n`);

    console.log("========================================");
    console.log("ADDING DEBTS");
    console.log("========================================");

    await (await trust.connect(alice).addDebt(groupID, bob.address, 10)).wait();
    await (await trust.connect(bob).addDebt(groupID, charlie.address, 7)).wait();
    await (await trust.connect(bob).addDebt(groupID, dave.address, 4)).wait();
    await (await trust.connect(charlie).addDebt(groupID, alice.address, 5)).wait();
    await (await trust.connect(dave).addDebt(groupID, alice.address, 12)).wait();
    console.log("All debts added successfully.\n");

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

    await printGraph("BEFORE SIMPLIFICATION");

    console.log("========================================");
    console.log("SIMPLIFYING DEBTS (OFF-CHAIN)");
    console.log("========================================");

    // --- PHASE 1: READING ---
    // Calculate each user's net balance based on the recorded debts
    let balances = {};
    users.forEach(u => balances[u.address] = 0n);

    for (const debtor of users) {
        for (const creditor of users) {
            if (debtor.address !== creditor.address) {
                const amount = await trust.debts(groupID, debtor.address, creditor.address);
                if (amount > 0n) {
                    balances[debtor.address] -= amount;
                    balances[creditor.address] += amount;
                }
            }
        }
    }

    // --- PHASE 2: COMPUTATION (Greedy Algorithm) ---
    let debtors = [];
    let creditors = [];

    // Divide the debtors (negative balance) from the creditors (positive balance)
    for (let addr in balances) {
        if (balances[addr] < 0n) debtors.push({ address: addr, amount: -balances[addr] });
        if (balances[addr] > 0n) creditors.push({ address: addr, amount: balances[addr] });
    }

    // Sort from the biggest to the smallest
    const sortBigIntDesc = (a, b) => a.amount > b.amount ? -1 : (a.amount < b.amount ? 1 : 0);
    debtors.sort(sortBigIntDesc);
    creditors.sort(sortBigIntDesc);

    let finalDebtors = [];
    let finalCreditors = [];
    let finalAmounts = [];

    let i = 0; // debtors' index
    let j = 0; // creditor's index

    console.log("Off-chain computation completed.");
    while (i < debtors.length && j < creditors.length) {
        let debtor = debtors[i];
        let creditor = creditors[j];
        
        // Find the minimum between what the debtor has to give and what the creditor has to receive
        let minAmount = debtor.amount < creditor.amount ? debtor.amount : creditor.amount;

        finalDebtors.push(debtor.address);
        finalCreditors.push(creditor.address);
        finalAmounts.push(minAmount);

        // Update the remaining balances
        debtor.amount -= minAmount;
        creditor.amount -= minAmount;

        if (debtor.amount === 0n) i++;
        if (creditor.amount === 0n) j++;
    }

    // --- PHASE 3: CRYPTOGRAPHIC SIGNATURE AND WRITING ---
    console.log("Generation of the cryptographic signature by Alice (Creator)...");

    // Recreate the data exact hash
    const messageHash = hre.ethers.solidityPackedKeccak256(
        ["uint256", "address[]", "address[]", "uint256[]"],
        [groupID, finalDebtors, finalCreditors, finalAmounts]
    );

    // Alice signs the hash
    const signature = await alice.signMessage(hre.ethers.getBytes(messageHash));
    console.log("Signature successfully generated");

    console.log("Sending the transaction to the blockchain...");

    // Call the new function also passing the cryptographic signature
    const simplifyTx = await trust.connect(alice).submitSimplifiedDebts(
        groupID, 
        finalDebtors, 
        finalCreditors, 
        finalAmounts, 
        signature
    );
    await simplifyTx.wait();
    console.log(`New simplified debts sent to the blockchain for the group ${groupID}\n`);

    await printGraph("AFTER SIMPLIFICATION");

    console.log("========================================");
    console.log("SETTLING SOME DEBTS");
    console.log("========================================");

    console.log("Dave attempts to pay Alice 8 TRST...");
    try {
        const overpayTx = await trust.connect(dave).settleDebt(groupID, alice.address, 8n);
        await overpayTx.wait();
    } catch (error) {
        console.log("*transaction reverted* as expected: Dave tried to pay more than he owes.");
    }

    console.log("\nDave prepares to pay Alice 5 TRST...");

    const approveTx = await trustToken.connect(dave).approve(trust.target, 5n);
    await approveTx.wait();
    console.log("Dave approved the Trust contract.");

    const settleTx = await trust.connect(dave).settleDebt(groupID, alice.address, 5n);
    await settleTx.wait();
    console.log("Dave *successfully paid* Alice 5 TRST.");

    await printGraph("AFTER DAVE'S PARTIAL DEBT SETTLEMENT");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});