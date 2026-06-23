const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("TrustModule", (m) => {

  const trustToken = m.contract("TrustToken");
  const trust = m.contract("Trust", [trustToken]);

  return { trustToken, trust };
});