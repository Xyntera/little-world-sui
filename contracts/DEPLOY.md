# Elysium ExplorerPassport deployment

Chain: Elysium (Kinetiq L2 on Arbitrum, settling to HyperEVM) - chain id 99901, gas in HYPE.
Facts: https://docs.elysiumswap.finance/network.html
RPC: https://rpc.elysium.kinetiq.xyz (keyless) - game server proxies it same-origin at /ely-rpc
Explorer: https://elyscan.live

## Status
- Compiled with solc 0.8.24, all semantics tested on a local EVM (mint, stamp, bitmap,
  double-stamp / invalid-city / no-passport reverts, per-address isolation).
- Local measured gas: deploy 495,967 - mint 44,840 - stamp 47,959.
- At the live gas price observed 2026-12-01 (0.5007 gwei): deploy ~= 0.000248 HYPE.
- Deployment is gated: needs approval + enough HYPE in the dedicated deployment wallet.

## Deploy steps (once approved)
1. Read the deployment wallet private key from the vault entry
   "Elysium dedicated deployment wallet private key" into an env var (never print it).
2. From a node env with ethers@6:
   ContractFactory(abi, bytecode, new Wallet(PKEY, new JsonRpcProvider(RPC, 99901))).deploy()
   Bytecode/abi: compile contracts/ExplorerPassport.sol with solc 0.8.24 (hardhat or solc-js).
3. Verify on https://elyscan.live (address page shows the contract, PassportMinted works via a test mint from the deployment wallet is NOT required - read-only checks suffice).
4. Set PASSPORT_ADDRESS in public/elysium.js to the deployed address, commit, push, deploy.

## After deploy
- Client reads go through /ely-rpc (same-origin proxy, fixed upstream, server holds no keys).
- Writes (mint/stamp) are signed by each player's own wallet (window.ethereum); gas is paid
  by the player in HYPE (~0.0000225 HYPE per mint, ~0.000024 HYPE per stamp at 0.5 gwei).
- City ids are the frozen 37-city map (0-36). Never renumber existing entries; append new cities only.
