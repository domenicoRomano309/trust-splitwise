import { useState } from 'react';
import { ethers } from 'ethers';
import TrustABI from './abis/Trust.json';
import TrustTokenABI from './abis/TrustToken.json';

const localhost = false;

const TRUST_TOKEN_ADDRESS = localhost
  ? "0x5FbDB2315678afecb367f032d93F642f64180aa3"
  : "0x956C8673451f8fC1F7607302709B79170EecD3E9";

const TRUST_ADDRESS = localhost
  ? "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512"
  : "0x43d3024037951b68A1Bbe63632725501217c7964";


function App() {
  const [account, setAccount] = useState(null);
  const [tokenContract, setTokenContract] = useState(null);
  const [trustContract, setTrustContract] = useState(null);

  const [tokenBalance, setTokenBalance] = useState("0");
  const [ethBalance, setEthBalance] = useState("0");

  const [buyTokenAmount, setBuyTokenAmount] = useState("");
  const [groupName, setGroupName] = useState("");
  const [membersInput, setMembersInput] = useState("");
  const [joinGroupId, setJoinGroupId] = useState("");

  const [groupId, setGroupId] = useState("");
  const [creditor, setCreditor] = useState("");
  const [debtAmount, setDebtAmount] = useState("");

  const [settleGroupId, setSettleGroupId] = useState("");
  const [settleCreditor, setSettleCreditor] = useState("");
  const [settleAmount, setSettleAmount] = useState("");

  const [simplifyGroupId, setSimplifyGroupId] = useState("");

  const [userGroups, setUserGroups] = useState([]);
  const [availableGroups, setAvailableGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [groupDebts, setGroupDebts] = useState([]);
  const [isLoadingDebts, setIsLoadingDebts] = useState(false);

  // NEW STATES: Arrays to hold the members of the selected groups
  const [groupMembers, setGroupMembers] = useState([]);
  const [settleGroupMembers, setSettleGroupMembers] = useState([]);

  const parseError = (error) => {
    if (error.code === "ACTION_REJECTED") return "Transaction rejected on MetaMask.";
    if (error.reason) return error.reason;

    let errString = "";
    try {
      errString = `${error.message} ${error.toString()} ${JSON.stringify(error)}`;
    } catch (e) {
      errString = error.message || error.toString();
    }

    if (errString.includes("You should send some Ethers")) return "You should send some Ethers to buy tokens";
    if (errString.includes("The group does not exist")) return "The group does not exist";
    if (errString.includes("You're already member")) return "You're already member of this group";
    if (errString.includes("You're not member of the group")) return "You're not member of the group, you cannot add debts";
    if (errString.includes("The creditor is not inside the group")) return "The creditor is not inside the group";
    if (errString.includes("The amount should be greater than 0")) return "The amount should be greater than 0";
    if (errString.includes("You cannot have a debt with yourself")) return "You cannot have a debt with yourself";
    if (errString.includes("You don't owe so much")) return "You don't owe so much to this person.";
    if (errString.includes("Payment failed")) return "Payment failed";
    if (errString.includes("ERC20: insufficient allowance")) return "ERC20: insufficient allowance. Please approve the tokens first.";

    console.error("Full error:", error);
    return "Unknown error. Check the console for details.";
  };

  const getBalances = async (userAddress, contractInstance) => {
    console.log("=== START BALANCES DIAGNOSTIC ===");
    console.log("User Address:", userAddress);
    console.log("Current Token Contract Address:", TRUST_TOKEN_ADDRESS);

    // 1. ETH READ (Isolated and independent)
    try {
      console.log("1. Attempting to create BrowserProvider...");
      const provider = new ethers.BrowserProvider(window.ethereum);

      console.log("2. Attempting to read ETH balance from the network...");
      const rawEthBalance = await provider.getBalance(userAddress);

      console.log("3. Raw ETH balance received:", rawEthBalance.toString());
      const formattedEth = Number(ethers.formatEther(rawEthBalance)).toFixed(4);

      setEthBalance(formattedEth);
      console.log("4. React ETH state successfully updated to:", formattedEth);
    } catch (ethError) {
      console.error("❌ ETH READ ERROR:", ethError);
    }

    // 2. TOKEN READ (Isolated and independent)
    try {
      if (contractInstance) {
        console.log("5. Valid Token contract detected. Attempting balanceOf call...");
        const rawTokenBalance = await contractInstance.balanceOf(userAddress);

        console.log("6. Raw Token balance received:", rawTokenBalance.toString());
        setTokenBalance(ethers.formatEther(rawTokenBalance));
        console.log("7. React TRST state successfully updated!");
      } else {
        console.log("⚠️ Warning: No Token contract instance passed to the function.");
      }
    } catch (tokenError) {
      console.error("❌ TOKEN READ ERROR (Likely wrong address or wrong network):", tokenError);
    }

    console.log("=== END BALANCES DIAGNOSTIC ===");
  };

  const loadGroupsData = async (contract, userAddress) => {
    try {
      const count = await contract.groupCounter();
      let myGroups = [];
      let otherGroups = [];

      for (let i = 1; i <= Number(count); i++) {
        const isMem = await contract.isMember(i, userAddress);
        const groupData = await contract.groups(i);
        if (isMem) {
          myGroups.push({ id: i, name: groupData[0] });
        } else if (groupData[1] === true) {
          otherGroups.push({ id: i, name: groupData[0] });
        }
      }
      setUserGroups(myGroups);
      setAvailableGroups(otherGroups);
    } catch (error) {
      console.error("Error loading groups:", error);
    }
  };

  // HELPER FUNCTION: Fetches all members for a specific group ID
  const fetchGroupMembers = async (id) => {
    if (!trustContract || !id) return [];
    try {
      const filterCreated = trustContract.filters.GroupCreated(id);
      const evCreated = await trustContract.queryFilter(filterCreated);
      const creator = evCreated.length > 0 ? evCreated[0].args[2] : null;

      const filterJoined = trustContract.filters.MemberJoined(id);
      const evJoined = await trustContract.queryFilter(filterJoined);
      const others = evJoined.map(e => e.args[1]);

      return [...new Set([creator, ...others].filter(a => a))];
    } catch (error) {
      console.error("Error fetching group members:", error);
      return [];
    }
  };

  // HANDLERS for Dropdowns: Update the ID and fetch the members automatically
  const handleGroupIdChange = async (e) => {
    const newId = e.target.value;
    setGroupId(newId);
    setCreditor(""); // Reset the selected creditor
    const members = await fetchGroupMembers(newId);
    setGroupMembers(members);
  };

  const handleSettleGroupIdChange = async (e) => {
    const newId = e.target.value;
    setSettleGroupId(newId);
    setSettleCreditor(""); // Reset the selected creditor
    const members = await fetchGroupMembers(newId);
    setSettleGroupMembers(members);
  };

  const viewDebts = async () => {
    if (!trustContract || !selectedGroupId) return;
    setIsLoadingDebts(true);
    setGroupDebts([]);

    try {
      // Re-using our helper function
      const allMembers = await fetchGroupMembers(selectedGroupId);

      let currentDebts = [];
      for (let i = 0; i < allMembers.length; i++) {
        for (let j = 0; j < allMembers.length; j++) {
          if (i !== j) {
            const debtorAddress = allMembers[i];
            const creditorAddress = allMembers[j];
            const amountRaw = await trustContract.debts(selectedGroupId, debtorAddress, creditorAddress);

            if (amountRaw > 0n) {
              currentDebts.push({
                debtor: debtorAddress,
                creditor: creditorAddress,
                amount: ethers.formatEther(amountRaw)
              });
            }
          }
        }
      }
      setGroupDebts(currentDebts);
    } catch (error) {
      console.error("Error loading debts:", error);
      alert("Error fetching data.");
    }
    setIsLoadingDebts(false);
  };

  const connectWallet = async () => {
    if (window.ethereum) {
      try {
        const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
        const userAccount = accounts[0];
        setAccount(userAccount);

        const provider = new ethers.BrowserProvider(window.ethereum);
        const signer = await provider.getSigner();

        const token = new ethers.Contract(TRUST_TOKEN_ADDRESS, TrustTokenABI.abi, signer);
        setTokenContract(token);

        const trust = new ethers.Contract(TRUST_ADDRESS, TrustABI.abi, signer);
        setTrustContract(trust);

        await getBalances(userAccount, token);
        await loadGroupsData(trust, userAccount);
      } catch (error) {
        console.error("Error during connection:", error);
      }
    } else {
      alert("Please install the MetaMask extension in your browser!");
    }
  };

  const mintTokens = async () => {
    if (!tokenContract || !account) return;
    try {
      const numTokens = Number(buyTokenAmount);
      if (numTokens <= 0) {
        alert("❌ Error: The amount should be greater than 0");
        return;
      }
      const ethCost = (numTokens / 1000).toString();
      const tx = await tokenContract.mint({ value: ethers.parseEther(ethCost) });
      await tx.wait();
      alert("Tokens bought successfully!");
      setBuyTokenAmount("");
      await getBalances(account, tokenContract);
    } catch (error) {
      console.error(error);
      alert("❌ Error: " + parseError(error));
    }
  };

  const createGroup = async () => {
    if (!trustContract) return;
    try {
      const membersArray = membersInput.split(',').map(addr => addr.trim()).filter(addr => addr !== "");
      const tx = await trustContract.createGroup(groupName, membersArray);
      await tx.wait();
      alert("Group created successfully!");
      setGroupName("");
      setMembersInput("");
      await loadGroupsData(trustContract, account);
    } catch (error) {
      console.error(error);
      alert("❌ Error: " + parseError(error));
    }
  };

  const joinGroup = async () => {
    if (!trustContract || !joinGroupId) return;
    try {
      const tx = await trustContract.joinGroup(joinGroupId);
      await tx.wait();
      alert(`Successfully joined the group!`);
      setJoinGroupId("");
      await loadGroupsData(trustContract, account);
    } catch (error) {
      console.error(error);
      alert("❌ Error: " + parseError(error));
    }
  };

  const addDebt = async () => {
    if (!trustContract) return;
    try {
      const parsedAmount = ethers.parseEther(debtAmount);
      const tx = await trustContract.addDebt(groupId, creditor, parsedAmount);
      await tx.wait();
      alert("Debt added successfully!");
      setCreditor("");
      setDebtAmount("");
      if (selectedGroupId === groupId) viewDebts();
    } catch (error) {
      console.error(error);
      alert("❌ Error: " + parseError(error));
    }
  };

  const payDebt = async () => {
    if (!trustContract || !tokenContract) return;
    try {
      const parsedAmount = ethers.parseEther(settleAmount);
      const approveTx = await tokenContract.approve(TRUST_ADDRESS, parsedAmount);
      await approveTx.wait();
      const settleTx = await trustContract.settleDebt(settleGroupId, settleCreditor, parsedAmount);
      await settleTx.wait();
      alert("Debt settled successfully!");
      setSettleCreditor("");
      setSettleAmount("");
      await getBalances(account, tokenContract);
      if (selectedGroupId === settleGroupId) viewDebts();
    } catch (error) {
      console.error(error);
      alert("❌ Error: " + parseError(error));
    }
  };

  const simplifyDebts = async () => {
    if (!trustContract || !simplifyGroupId) return;
    try {
      // 1. Otteniamo i membri e li normalizziamo in minuscolo per evitare sdoppiamenti
      const rawMembers = await fetchGroupMembers(simplifyGroupId);
      const allMembers = rawMembers.map(m => m.toLowerCase());
      
      let balances = {};
      allMembers.forEach(m => balances[m] = 0n);

      // Calcoliamo i bilanci netti (chi è in positivo e chi è in negativo)
      for (let i = 0; i < allMembers.length; i++) {
        for (let j = 0; j < allMembers.length; j++) {
          if (i !== j) {
            // Usiamo gli indirizzi originali per leggere dalla blockchain
            const debtor = rawMembers[i];
            const creditor = rawMembers[j];
            const amountRaw = await trustContract.debts(simplifyGroupId, debtor, creditor);
            
            if (amountRaw > 0n) {
              // Aggiorniamo i bilanci usando le chiavi in minuscolo
              balances[debtor.toLowerCase()] -= amountRaw;
              balances[creditor.toLowerCase()] += amountRaw;
            }
          }
        }
      }

      // Dividiamo debitori e creditori
      let debtors = [];
      let creditors = [];
      for (let member in balances) {
        if (balances[member] < 0n) debtors.push({ address: member, amount: -balances[member] });
        if (balances[member] > 0n) creditors.push({ address: member, amount: balances[member] });
      }

      // 3. Algoritmo Greedy fedele a Solidity
      let newDebtors = [];
      let newCreditors = [];
      let newAmounts = [];

      // Continuiamo finché ci sono debiti da saldare
      while (debtors.length > 0 && creditors.length > 0) {
        // ORDINAMENTO DECRESCENTE ad ogni ciclo: replica "maxCredit" e "maxDebt" di Solidity
        // (Usiamo una funzione di sort sicura per i BigInt)
        debtors.sort((a, b) => a.amount < b.amount ? 1 : (a.amount > b.amount ? -1 : 0));
        creditors.sort((a, b) => a.amount < b.amount ? 1 : (a.amount > b.amount ? -1 : 0));

        let d = debtors[0];
        let c = creditors[0];
        
        let minAmount = d.amount < c.amount ? d.amount : c.amount;

        // ethers.getAddress() trasforma di nuovo l'indirizzo minuscolo nel formato standard (Checksum)
        newDebtors.push(ethers.getAddress(d.address));
        newCreditors.push(ethers.getAddress(c.address));
        newAmounts.push(minAmount);

        // Sottraiamo l'importo scambiato
        d.amount -= minAmount;
        c.amount -= minAmount;

        // Se uno dei due ha saldato tutto, lo rimuoviamo dall'array
        if (d.amount === 0n) debtors.shift();
        if (c.amount === 0n) creditors.shift();
      }

      // 4. Invio transazione
      const messageHash = ethers.solidityPackedKeccak256(
        ["uint256", "address[]", "address[]", "uint256[]"],
        [simplifyGroupId, newDebtors, newCreditors, newAmounts]
      );

      const provider = new ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const signature = await signer.signMessage(ethers.getBytes(messageHash));

      const tx = await trustContract.submitSimplifiedDebts(
        simplifyGroupId, 
        newDebtors, 
        newCreditors, 
        newAmounts, 
        signature
      );
      
      await tx.wait();
      alert(`Group debts simplified successfully!`);
      setSimplifyGroupId("");
      if(selectedGroupId === simplifyGroupId) viewDebts(); 
      
    } catch (error) {
      console.error(error);
      alert("❌ Error: " + parseError(error));
    }
  };

  return (
    <div style={{ padding: '20px', fontFamily: 'sans-serif', maxWidth: '600px', margin: '0 auto' }}>
      <h1 style={{ textAlign: 'center' }}>Trust Splitwise DApp</h1>

      {!account ? (
        <div style={{ textAlign: 'center', marginTop: '50px' }}>
          <button onClick={connectWallet} style={{ padding: '15px 30px', fontSize: '18px', backgroundColor: '#FF9800', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
            🦊 Connect MetaMask
          </button>
        </div>
      ) : (
        <div>
          <div style={{ backgroundColor: '#f9f9f9', padding: '15px', borderRadius: '8px', border: '1px solid #ddd', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
            <p style={{ margin: '5px 0', fontSize: '14px', wordBreak: 'break-all' }}>Wallet: <strong style={{ color: 'green' }}>{account}</strong></p>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px' }}>
              <p style={{ margin: '0' }}>ETH: <strong style={{ color: '#2196F3', fontSize: '18px' }}>{ethBalance}</strong></p>
              <p style={{ margin: '0' }}>TRST: <strong style={{ color: '#ff9800', fontSize: '18px' }}>{tokenBalance}</strong></p>
            </div>
          </div>

          <hr style={{ margin: '20px 0' }} />

          <h2>🪙 Get Trust Tokens</h2>
          <div style={{ padding: '15px', border: '1px solid #eee', borderRadius: '8px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <input
                type="number" placeholder="Number of TRST to buy (e.g. 50)"
                value={buyTokenAmount} onChange={(e) => setBuyTokenAmount(e.target.value)}
                style={{ padding: '8px' }}
              />
              <button onClick={mintTokens} style={{ padding: '10px', backgroundColor: '#4CAF50', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer', fontSize: '16px' }}>
                Buy {buyTokenAmount || 0} TRST (Cost: {buyTokenAmount ? (Number(buyTokenAmount) / 1000) : 0} ETH)
              </button>
            </div>
          </div>

          <hr style={{ margin: '30px 0' }} />

          <h2>👥 Group Management</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            <div style={{ padding: '15px', border: '1px solid #eee', borderRadius: '8px' }}>
              <h3>Create a new group</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <input type="text" placeholder="Group Name" value={groupName} onChange={(e) => setGroupName(e.target.value)} style={{ padding: '8px' }} />
                <input type="text" placeholder="Member addresses (comma-separated)" value={membersInput} onChange={(e) => setMembersInput(e.target.value)} style={{ padding: '8px' }} />
                <button onClick={createGroup} style={{ padding: '8px', backgroundColor: '#008CBA', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Create Group</button>
              </div>
            </div>

            <div style={{ padding: '15px', border: '1px solid #eee', borderRadius: '8px' }}>
              <h3>Join an existing group</h3>
              <div style={{ display: 'flex', gap: '10px' }}>
                <select value={joinGroupId} onChange={(e) => setJoinGroupId(e.target.value)} style={{ padding: '8px', flex: 1, cursor: 'pointer' }}>
                  <option value="">-- Select a group --</option>
                  {availableGroups.map((group) => (
                    <option key={group.id} value={group.id}>Group {group.id}: {group.name}</option>
                  ))}
                </select>
                <button onClick={joinGroup} style={{ padding: '8px 16px', backgroundColor: '#008CBA', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Join</button>
              </div>
              {availableGroups.length === 0 && <p style={{ fontSize: '12px', color: 'gray', marginTop: '5px' }}>There are no available groups to join.</p>}
            </div>
          </div>

          <hr style={{ margin: '30px 0' }} />

          <h2>💸 Debts and Payments</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            <div style={{ padding: '15px', border: '1px solid #eee', borderRadius: '8px' }}>
              <h3>Add a debt</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* On Change we trigger the handleGroupIdChange to fetch members */}
                <select value={groupId} onChange={handleGroupIdChange} style={{ padding: '8px', cursor: 'pointer' }}>
                  <option value="">-- Select Group ID --</option>
                  {userGroups.map(g => <option key={g.id} value={g.id}>{g.id} - {g.name}</option>)}
                </select>

                {/* NEW: Dropdown for selecting the Creditor */}
                <select value={creditor} onChange={(e) => setCreditor(e.target.value)} style={{ padding: '8px', cursor: 'pointer' }} disabled={!groupId}>
                  <option value="">-- Select Creditor --</option>
                  {groupMembers
                    .filter(m => m.toLowerCase() !== account?.toLowerCase()) // Exclude the current user!
                    .map((member, i) => (
                      <option key={i} value={member}>{member}</option>
                    ))}
                </select>

                <input type="number" placeholder="Amount (TRST)" value={debtAmount} onChange={(e) => setDebtAmount(e.target.value)} style={{ padding: '8px' }} />
                <button onClick={addDebt} style={{ padding: '8px', backgroundColor: '#f44336', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Declare Debt</button>
              </div>
            </div>

            <div style={{ padding: '15px', border: '1px solid #eee', borderRadius: '8px' }}>
              <h3>Settle a debt</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* On Change we trigger the handleSettleGroupIdChange to fetch members */}
                <select value={settleGroupId} onChange={handleSettleGroupIdChange} style={{ padding: '8px', cursor: 'pointer' }}>
                  <option value="">-- Select Group ID --</option>
                  {userGroups.map(g => <option key={g.id} value={g.id}>{g.id} - {g.name}</option>)}
                </select>

                {/* NEW: Dropdown for selecting the Creditor to pay */}
                <select value={settleCreditor} onChange={(e) => setSettleCreditor(e.target.value)} style={{ padding: '8px', cursor: 'pointer' }} disabled={!settleGroupId}>
                  <option value="">-- Select Creditor to Pay --</option>
                  {settleGroupMembers
                    .filter(m => m.toLowerCase() !== account?.toLowerCase()) // Exclude the current user!
                    .map((member, i) => (
                      <option key={i} value={member}>{member}</option>
                    ))}
                </select>

                <input type="number" placeholder="Amount (TRST)" value={settleAmount} onChange={(e) => setSettleAmount(e.target.value)} style={{ padding: '8px' }} />
                <button onClick={payDebt} style={{ padding: '8px', backgroundColor: '#9C27B0', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Settle Debt</button>
              </div>
            </div>
          </div>

          <hr style={{ margin: '30px 0' }} />

          <h2>✨ Optimization</h2>
          <div style={{ padding: '15px', border: '1px solid #eee', borderRadius: '8px', backgroundColor: '#fffde7' }}>
            <h3>Simplify group debts</h3>
            <p style={{ fontSize: '12px', color: '#666' }}>Use the greedy algorithm to minimize money transfers between members.</p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <select value={simplifyGroupId} onChange={(e) => setSimplifyGroupId(e.target.value)} style={{ padding: '8px', flex: 1 }}>
                <option value="">-- Select Group --</option>
                {userGroups.map(g => <option key={g.id} value={g.id}>{g.id} - {g.name}</option>)}
              </select>
              <button onClick={simplifyDebts} style={{ padding: '8px 16px', backgroundColor: '#FFC107', color: 'black', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}>Simplify</button>
            </div>
          </div>

          <hr style={{ margin: '30px 0' }} />

          <h2>📊 My Groups and Debts</h2>
          <div style={{ padding: '15px', border: '1px solid #eee', borderRadius: '8px', backgroundColor: '#f0f8ff' }}>
            <p style={{ fontSize: '14px' }}>Select a group you are part of to view the list of open debts.</p>

            <div style={{ display: 'flex', gap: '10px', marginBottom: '15px' }}>
              <select value={selectedGroupId} onChange={(e) => setSelectedGroupId(e.target.value)} style={{ padding: '8px', flex: 1, cursor: 'pointer' }}>
                <option value="">-- Select a group --</option>
                {userGroups.map((group) => (
                  <option key={group.id} value={group.id}>Group {group.id}: {group.name}</option>
                ))}
              </select>
              <button onClick={viewDebts} style={{ padding: '8px 16px', backgroundColor: '#2196F3', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>
                {isLoadingDebts ? "Loading..." : "View"}
              </button>
            </div>

            {groupDebts.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {groupDebts.map((debt, index) => (
                  <div key={index} style={{ padding: '10px', backgroundColor: 'white', border: '1px solid #ddd', borderRadius: '5px', fontSize: '13px' }}>
                    <span style={{ color: '#f44336' }}>Debtor:</span> {debt.debtor} <br />
                    <span style={{ color: '#4CAF50' }}>Creditor:</span> {debt.creditor} <br />
                    <strong>Amount: {debt.amount} TRST</strong>
                  </div>
                ))}
              </div>
            ) : selectedGroupId && !isLoadingDebts ? (
              <p style={{ textAlign: 'center', color: '#666' }}>No open debts in this group.</p>
            ) : null}
          </div>

        </div>
      )}
    </div>
  );
}

export default App;