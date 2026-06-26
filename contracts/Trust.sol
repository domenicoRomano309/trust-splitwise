// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// the interfaces and libraries needed for security and cryptography
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

contract Trust {
    // apply SafeERC20 library to all IERC20 variables
    using SafeERC20 for IERC20;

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
        address creator;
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
    mapping(uint256 => mapping(address => mapping(address => uint256)))
        public debts;

    // ==========================================
    //                  EVENTS
    // ==========================================
    event GroupCreated(uint256 indexed groupId, string name, address creator);
    event MemberJoined(uint256 indexed groupId, address member);
    event DebtAdded(
        uint256 indexed groupId,
        address debtor,
        address creditor,
        uint256 amount
    );
    event DebtsSimplified(uint256 indexed groupId);
    // when a debt gets effectively payed
    event DebtSettled(
        uint256 indexed groupId,
        address debtor,
        address creditor,
        uint256 amount
    );

    // ==========================================
    //                 FUNCTIONS
    // ==========================================

    function createGroup(
        string memory _name,
        address[] memory _otherMembers
    ) public {
        groupCounter++;

        // the first group has ID 1
        uint256 newGroupId = groupCounter;

        groups[newGroupId].name = _name;
        groups[newGroupId].exists = true;
        groups[newGroupId].creator = msg.sender;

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
        require(
            !isMember[_groupId][msg.sender],
            "You're already member of this group"
        );

        groups[_groupId].members.push(msg.sender);
        isMember[_groupId][msg.sender] = true;

        emit MemberJoined(_groupId, msg.sender);
    }

    // This function is invoked by the debtor
    function addDebt(
        uint256 _groupId,
        address _creditor,
        uint256 _amount
    ) public {
        require(groups[_groupId].exists, "The group does not exist");
        require(
            isMember[_groupId][msg.sender],
            "You're not member of the group, you cannot add debts"
        );
        require(
            isMember[_groupId][_creditor],
            "The creditor is not inside the group"
        );
        require(_amount > 0, "The amount should be greater than 0");
        require(
            msg.sender != _creditor,
            "You cannot have a debt with yourself"
        );

        debts[_groupId][msg.sender][_creditor] += _amount;

        emit DebtAdded(_groupId, msg.sender, _creditor, _amount);
    }

    function submitSimplifiedDebts(
        uint256 _groupId,
        address[] calldata _debtors,
        address[] calldata _creditors,
        uint256[] calldata _amounts,
        bytes calldata _signature
    ) public {
        require(groups[_groupId].exists, "Il gruppo non esiste");
        require(
            _debtors.length == _creditors.length &&
                _creditors.length == _amounts.length,
            "Lunghezza array non valida"
        );

        // 1. Ricostruiamo l'hash dei dati che il frontend ha firmato
        bytes32 messageHash = keccak256(
            abi.encodePacked(_groupId, _debtors, _creditors, _amounts)
        );

        // 2. Aggiungiamo il prefisso standard di Ethereum (protegge dai replay attack)
        bytes32 ethSignedMessageHash = MessageHashUtils.toEthSignedMessageHash(
            messageHash
        );

        // 3. Estraiamo l'indirizzo di chi ha firmato tramite ecrecover
        address signer = ECDSA.recover(ethSignedMessageHash, _signature);

        // 4. Verifichiamo che a firmare sia stato il creatore del gruppo
        require(
            signer == groups[_groupId].creator,
            "Firma non valida o non sei il creatore"
        );

        // 5. Azzeriamo i vecchi debiti del gruppo
        uint256 memberCount = groups[_groupId].members.length;
        for (uint256 i = 0; i < memberCount; i++) {
            for (uint256 j = 0; j < memberCount; j++) {
                address a = groups[_groupId].members[i];
                address b = groups[_groupId].members[j];
                debts[_groupId][a][b] = 0;
            }
        }

        // 6. Scriviamo i nuovi debiti calcolati off-chain
        for (uint256 i = 0; i < _debtors.length; i++) {
            debts[_groupId][_debtors[i]][_creditors[i]] = _amounts[i];
        }

        emit DebtsSimplified(_groupId);
    }

    // The debtor pays a debt (or part of it) using tokens
    function settleDebt(
        uint256 _groupId,
        address _creditor,
        uint256 _amount
    ) public {
        require(groups[_groupId].exists, "The group does not exist");
        require(
            debts[_groupId][msg.sender][_creditor] >= _amount,
            "You don't owe so much to this person."
        );

        // EFFECTS prima dell'INTERACTION per prevenire reentrancy
        debts[_groupId][msg.sender][_creditor] -= _amount;
        
        // Uso di SafeERC20 che effettua il revert automatico in caso di errore
        trustToken.safeTransferFrom(msg.sender, _creditor, _amount);

        emit DebtSettled(_groupId, msg.sender, _creditor, _amount);
    }
}