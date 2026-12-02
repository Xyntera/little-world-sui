# Elysium ExplorerPassport deployment

Chain: Elysium (Kinetiq L2 on Arbitrum, settling to HyperEVM) - chain id 99901, gas in HYPE.
Facts: https://docs.elysiumswap.finance/network.html
RPC: https://rpc.elysium.kinetiq.xyz (keyless) - game server proxies it same-origin at /ely-rpc
Explorer: https://elyscan.live

## Status - DEPLOYED 2026-12-01 ~22:08 IST
- Contract: 0x7Ea1B6Ff078F16956Ac5968411Fd173bD87C7752 (Elysium mainnet, chain 99901)
- Deploy tx: 0x6cf5d2df3ec2b79c95726349d49241bc1e65e93bf5c321bf1f265ce64ef32d41
- Deployer: 0x44c5048F2e0F548894Ae2c2360F00faA08f20867 (dedicated deployment wallet)
- Gas used 236,000 @ 0.50115 gwei = 0.0001183186 HYPE (user funded 0.01 HYPE + approved deploy)
- Verified post-deploy: code live (845 bytes), hasPassport(deployer)=false, stampsOf(deployer)=0
- Compiled with solc 0.8.24 (optimizer 200 runs); semantics tested on a local EVM earlier
  (mint, stamp, bitmap, double-stamp / invalid-city / no-passport reverts, per-address isolation).
- Passport panel now personalizes per player: wallet players see "<name>'s Elysium passport",
  guests see a Guest explorer label (name only counts with a wallet); plain-language explainer in-game.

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

## Dec 3 2026: VagroBadges and VagroTokenFactory (Elysium mainnet, chain 99901)
- Deployer/owner: 0x44c5048F2e0F548894Ae2c2360F00faA08f20867 (test deployment wallet)
- VagroBadges 0x5dCEAee1aaA2Dd1C72aEC2681B0C0352462de994, tx 0x51a9424581914933b09ea2622d1aca5e67e89c42f7a9e105a79909fc0d9e639e (gas 1,422,479). Attestor (server signing key, held only as a Heroku config var): 0x6e2dAa6d13DAd56aFD541967dA60a3079a0a3DED. Badge ids 1 to 4 enabled: 1 Season 1 Founder, 2 Wayfarer (100 pts), 3 Voyager (500 pts), 4 Legend (1000 pts).
- VagroTokenFactory 0x4Ee9CC0aF537BABF59A98b6D7b406E5Cd870924a, tx 0x46cd5710e3da77491b27c4b7ed36cb430fd90195bebdf184cc125fe14c007cd7 (gas 1,723,464). Fee 0, fee recipient = deployer.
- Compiled solc 0.8.24, optimizer 200, evm paris. Checks: contracts/verify (check-badges.js 25 cases, check-factory.js 16 cases, local ganache; not run by node --test). Compile: compile-badges.js, compile-factory.js.js
- Both contracts hold no funds, have no payable paths, and the owner cannot mint, move, or burn badges or tokens.

## VagroSeason (Elysium mainnet, 2026-12-03)
- Address 0x569e75cb9238dA74Ecc87A1152237C4730b132EF, deploy tx 0x75dc5ca900ee9ab085a6931c81bbbb3a709fa4c4a15bb631a52ce2238dc864e2 (block 15692800, gas 824531).
- Owner (deployer) 0x44c5048F2e0F548894Ae2c2360F00faA08f20867, attestor 0x6e2dAa6d13DAd56aFD541967dA60a3079a0a3DED (same server key as badges, own EIP-712 domain "Vagro Season").
- Season points and achievement bits, forward only, stats only, not payable. Checks: contracts/verify/check-season.js (18 cases). Heroku config var SEASON_ADDRESS.
