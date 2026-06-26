require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config(); // Loads the variables from fil .env

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      evmVersion: "cancun",
      viaIR: true, 
      optimizer: { 
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    // Adds configuration for sepolia
    sepolia: {
      url: process.env.ALCHEMY_API_KEY,
      accounts: [process.env.SEPOLIA_PRIVATE_KEY]
    }
  }
};