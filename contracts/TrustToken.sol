// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract TrustToken is ERC20, Ownable {
    
    // Conversion rate: 1 ETH mints RATE TRST (assuming 18 decimals)
    uint256 public constant RATE = 1000;

    // 1st parameter: token name
    // 2nd parameter: token symbol
    // 3rd parameter: set the deployer as the owner
    constructor() ERC20("Trust Token", "TRST") Ownable(msg.sender) {}

    // Function that allows the users to buy tokens paying some Ether
    function mint() public payable {

        require(msg.value > 0, "You should send some Ethers to buy tokens");
        uint256 tokensToMint = msg.value * RATE;
        
        // Mints the tokens and assigns them to the address that called the function
        _mint(msg.sender, tokensToMint);
    }

    // Securely withdraw collected Ether to the owner's wallet
    function withdraw() public onlyOwner {
        uint256 contractBalance = address(this).balance;
        require(contractBalance > 0, "No Ether to withdraw");
        
        (bool success, ) = payable(owner()).call{value: contractBalance}("");
        require(success, "Withdraw failed");
    }
}