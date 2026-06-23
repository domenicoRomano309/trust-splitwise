require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config(); // Loads the variables from fil .env

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: "0.8.28",
  networks: {
    // Adds configuration for sepolia
    sepolia: {
      url: process.env.ALCHEMY_API_KEY,
      accounts: [process.env.SEPOLIA_PRIVATE_KEY]
    }
  }
};