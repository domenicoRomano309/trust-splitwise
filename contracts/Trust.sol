// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// the interface which is needed to comunicate with TrustToken.sol
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract Trust {
    
    // in this variable we will save 
    // the address of our token
    IERC20 public trustToken;

    constructor(address _tokenAddress) {
        trustToken = IERC20(_tokenAddress);
    }

    struct Group {
        string name;
        address[] members;      
        bool exists;            
    }

    // ==========================================
    //                  MAPPING
    // ==========================================
    
    // mapping: (group ID) -> (group data)
    mapping(uint256 => Group) public groups;
    uint256 public groupCounter;

    // external mapping: (group ID) -> (internal mapping)
    // internal mapping: (user address) -> (is the user a member of the group?)
    mapping(uint256 => mapping(address => bool)) public isMember;

    // most external mapping: (group ID) -> (intermediate level mapping)
    // intermediate level mapping: (debtor) -> (most internal mapping)
    // most internal mapping: (creditor) -> (amount)
    mapping(uint256 => mapping(address => mapping(address => uint256))) public debts;

    // ==========================================
    //                  EVENTS
    // ==========================================
    event GroupCreated(uint256 indexed groupId, string name, address creator);
    event MemberJoined(uint256 indexed groupId, address member);
    event DebtAdded(uint256 indexed groupId, address debtor, address creditor, uint256 amount);
    event DebtsSimplified(uint256 indexed groupId);
    // when a debt gets effectively payed
    event DebtSettled(uint256 indexed groupId, address debtor, address creditor, uint256 amount);

    // ==========================================
    //                 FUNCTIONS
    // ==========================================

    function createGroup(string memory _name, address[] memory _otherMembers) public {
        groupCounter++; // the first group has ID 1
        uint256 newGroupId = groupCounter;

        groups[newGroupId].name = _name;
        groups[newGroupId].exists = true;

        // The creator becomes automatically one of its members
        groups[newGroupId].members.push(msg.sender);
        isMember[newGroupId][msg.sender] = true;

        // Loop through the provided array to add the other members
        for (uint256 i = 0; i < _otherMembers.length; i++) {
            address newMember = _otherMembers[i];
            
            // Ensure we don't add the zero address, and prevent duplicate additions 
            // (e.g., if the creator is included in the array or if an address is listed twice)
            if (newMember != address(0) && !isMember[newGroupId][newMember]) {
                groups[newGroupId].members.push(newMember);
                isMember[newGroupId][newMember] = true;
                
                // Emitting the event for front-end tracking
                emit MemberJoined(newGroupId, newMember);
            }
        }

        emit GroupCreated(newGroupId, _name, msg.sender);
    }


    function joinGroup(uint256 _groupId) public {

        require(groups[_groupId].exists, "The group does not exist");
        require(!isMember[_groupId][msg.sender], "You're already member of this group");

        groups[_groupId].members.push(msg.sender);
        isMember[_groupId][msg.sender] = true;

        emit MemberJoined(_groupId, msg.sender);
    }

    // This function is invoked by the debtor
    function addDebt(uint256 _groupId, address _creditor, uint256 _amount) public {

        require(groups[_groupId].exists, "The group does not exist");
        require(isMember[_groupId][msg.sender], "You're not member of the group, you cannot add debts");
        require(isMember[_groupId][_creditor], "The creditor is not inside the group");
        require(_amount > 0, "The amount should be greater than 0");
        require(msg.sender != _creditor, "You cannot have a debt with yourself");

        debts[_groupId][msg.sender][_creditor] += _amount;

        emit DebtAdded(_groupId, msg.sender, _creditor, _amount);
    }

    // (greedy algorithm)
    function simplifyDebts(uint256 _groupId) public {
        require(groups[_groupId].exists, "The group does not exist");
        
        uint256 memberCount = groups[_groupId].members.length;
        
        // one and only one balance for each member
        int256[] memory balances = new int256[](memberCount);

        // we iterate through the members of the group
        for (uint256 i = 0; i < memberCount; i++) {
            address personA = groups[_groupId].members[i];

            // we iterate through all the debts owned by "personA" 
            for (uint256 j = 0; j < memberCount; j++) {
                if (i != j) {
                    address personB = groups[_groupId].members[j];
                    uint256 debtToB = debts[_groupId][personA][personB];
                    
                    if (debtToB > 0) {
                        // A owes to B, so we remove the amount from A and we add to B
                        balances[i] -= int256(debtToB);
                        balances[j] += int256(debtToB);
                        // Let's delete the old debt
                        debts[_groupId][personA][personB] = 0;
                    }
                }
            }
        }


        for (uint256 k = 0; k < memberCount; k++) {
            uint256 maxCreditorIndex = 0;
            uint256 maxDebtorIndex = 0;
            int256 maxCredit = 0;
            int256 maxDebt = 0;

            
            for (uint256 i = 0; i < memberCount; i++) {
                if (balances[i] > maxCredit) {
                    maxCredit = balances[i];
                    maxCreditorIndex = i;
                }
                if (balances[i] < maxDebt) {
                    maxDebt = balances[i];
                    maxDebtorIndex = i;
                }
            }

            
            if (maxCredit == 0 && maxDebt == 0) {
                break;
            }

            
            uint256 amountToSettle = uint256(maxCredit);
            uint256 absDebt = uint256(-maxDebt); 
            if (absDebt < amountToSettle) {
                amountToSettle = absDebt;
            }

            
            address debtor = groups[_groupId].members[maxDebtorIndex];
            address creditor = groups[_groupId].members[maxCreditorIndex];
            
            debts[_groupId][debtor][creditor] = amountToSettle;

            
            balances[maxCreditorIndex] -= int256(amountToSettle);
            balances[maxDebtorIndex] += int256(amountToSettle);
        }

        emit DebtsSimplified(_groupId);
    }

    

    // The debtor pays a debt (or part of it) using tokens
    function settleDebt(uint256 _groupId, address _creditor, uint256 _amount) public {
        require(groups[_groupId].exists, "The group does not exist");
        require(debts[_groupId][msg.sender][_creditor] >= _amount, "You don't owe so much to this person.");

        debts[_groupId][msg.sender][_creditor] -= _amount;
        bool success = trustToken.transferFrom(msg.sender, _creditor, _amount);
        require(success, "Payment failed");

        emit DebtSettled(_groupId, msg.sender, _creditor, _amount);
    }
}