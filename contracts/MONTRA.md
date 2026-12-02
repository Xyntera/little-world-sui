# Montra Markets integration (build notes)
Docs: https://montramarkets.xyz/docs/build , /docs/launching , /docs/builders ; API https://api.montramarkets.xyz ; ABIs https://montramarkets.xyz/docs/abis/LaunchFactory.json
Chain Elysium 99901. Factory from /api/config contracts.factory (0x38d3ef3a...cd15 at time of writing; always read live from the registry/config).
Flow (client, player's own wallet signs, gas HYPE):
1. POST /api/metadata/image (raw PNG/JPEG/WebP/GIF <=2MB, content-type set) -> {uri}; POST /api/metadata {name,symbol,description,image:uri,website?} -> {uri}. Rate limits 20 images/h, 30 docs/h per connection: call from the player's browser.
2. configId: read factory.configCount()/getConfig(id), offer enabled rows; HYPE-quoted row (quote == zero address) first. Fee tier 1/2/3/5/10%.
3. launch(p) with p = {name,symbol,metadataURI,profile{logo,description,socials{...}},configId,supply:0n (row default),salt:random 32 bytes,feeRecipients:[],feeShares:[] (creator),firstBuyAmount,firstBuyMinOut:0,permit:{0,0,0x0,0x0}}; value = launchFee + firstBuyAmount on native rows.
4. Builder attribution: append ERC-8021 suffix to calldata: ascii(code) + len byte + 00 + 80218021802180218021802180218021 (16-byte marker). Code must be registered first (terms signature from payout wallet 0x44c5...0867, user's yes pending: "register code vagro, contact <handle>"). Suffix before registration is harmless; credit only starts after registration, for launches after it.
Game UX plan: "Launch for" picker = my player, my house, a landmark/city stamp; prefilled name/symbol/description (editable); art from the game (trail badge / founder card canvas toPNG); warning "user-created, not endorsed" shown before signing; show launched tokens in the Launchpad list with an in-game "Yours" tag.
