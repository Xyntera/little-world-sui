const {ethers}=require('ethers'),ganache=require('ganache'),fs=require('fs'),assert=require('assert');
const art=JSON.parse(fs.readFileSync('VagroBadges.json'));
(async()=>{
const prov=new ethers.BrowserProvider(ganache.provider({logging:{quiet:true},chain:{chainId:99901},wallet:{totalAccounts:6}}));
const [owner,player,other]=await Promise.all([0,1,2].map(i=>prov.getSigner(i)));const att=ethers.Wallet.createRandom(),newAtt=ethers.Wallet.createRandom(),stranger=ethers.Wallet.createRandom();const fundW=async w=>{await(await owner.sendTransaction({to:w.address,value:10n**18n})).wait();};
await fundW(stranger);const strangerS=stranger.connect(prov);
const f=new ethers.ContractFactory(art.abi,art.bytecode,owner);
const c=await f.deploy(await owner.getAddress(),att.address,'https://www.vagro.xyz/api/badge/');await c.waitForDeployment();
const addr=await c.getAddress();
const dom=async()=>({name:'Vagro Badges',version:'1',chainId:99901,verifyingContract:addr});
const types={Claim:[{name:'player',type:'address'},{name:'badgeId',type:'uint256'},{name:'deadline',type:'uint256'}]};
const now=async()=>(await prov.getBlock('latest')).timestamp;
const sign=async(s,player,id,dl,d)=>s.signTypedData(d||await dom(),types,{player,badgeId:id,deadline:dl});
const rev=async(p,msg)=>{try{await p;}catch(e){const m=(e.shortMessage||e.message)+JSON.stringify(e.info||'')+(e.revert?.args||'');assert(m.includes(msg),'expected '+msg+' got '+m);return;}assert.fail('should revert: '+msg);};
let n=0;const ok=(m)=>console.log('ok',++n,m);
const P=await player.getAddress();
await rev(c.connect(player).claim.staticCall(1,(await now())+600,'0x'),'badge not enabled');ok('disabled badge rejected');
await (await c.setBadgeEnabled(1,true)).wait();await (await c.setBadgeEnabled(2,true)).wait();
await rev(c.connect(strangerS).setBadgeEnabled.staticCall(3,true),'not owner');ok('only owner enables');
let dl=(await now())+600,sig=await sign(att,P,1,dl);
const tx=await (await c.connect(player).claim(1,dl,sig)).wait();assert.equal(await c.ownerOf(1),P);assert.equal(await c.balanceOf(P),1n);assert.equal(await c.tokenURI(1),'https://www.vagro.xyz/api/badge/1.json');ok('valid claim mints soulbound token, uri ok');
await rev(c.connect(player).claim.staticCall(1,dl,sig),'already claimed');ok('double claim rejected');
await rev(c.connect(other).claim.staticCall(2,dl,await sign(att,P,2,dl)),'bad attestation');ok('signature bound to wallet (replay by another wallet rejected)');
await rev(c.connect(player).claim.staticCall(2,dl,await sign(stranger,P,2,dl)),'bad attestation');ok('wrong signer rejected');
await rev(c.connect(player).claim.staticCall(2,dl,await sign(att,P,1,dl)),'bad attestation');ok('signature bound to badge id');
const d2={...await dom(),chainId:1};await rev(c.connect(player).claim.staticCall(2,dl,await sign(att,P,2,dl,d2)),'bad attestation');ok('wrong chain domain rejected');
const d3={...await dom(),verifyingContract:'0x'+'11'.repeat(20)};await rev(c.connect(player).claim.staticCall(2,dl,await sign(att,P,2,dl,d3)),'bad attestation');ok('wrong contract domain rejected');
await rev(c.connect(player).claim.staticCall(2,(await now())-1,await sign(att,P,2,(await now())-1)),'attestation expired');ok('expired rejected');
const far=(await now())+7200;await rev(c.connect(player).claim.staticCall(2,far,await sign(att,P,2,far)),'deadline too far');ok('long-lived attestation rejected');
// malleability: flip s
const s0=ethers.Signature.from(await sign(att,P,2,dl));const N=BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141');
const flipped=ethers.concat([s0.r,ethers.toBeHex(N-BigInt(s0.s),32),ethers.toBeHex(s0.v===27?28:27,1)]);
await rev(c.connect(player).claim.staticCall(2,dl,flipped),'bad attestation');ok('malleable high-s signature rejected');
await rev(c.connect(player).claim.staticCall(2,dl,'0x1234'),'bad attestation');ok('short signature rejected');
await rev(c.connect(player).claim.staticCall(2,dl,'0x'+'00'.repeat(65)),'bad attestation');ok('zero signature rejected (no address(0) bypass)');
// soulbound
for(const [fn,args] of [['transferFrom',[P,await other.getAddress(),1]],['safeTransferFrom(address,address,uint256)',[P,await other.getAddress(),1]],['approve',[await other.getAddress(),1]],['setApprovalForAll',[await other.getAddress(),true]]])await rev(c.connect(player)[fn].staticCall(...args),'soulbound');ok('all transfers/approvals revert');
// attestor rotation
await (await c.setAttestor(newAtt.address)).wait();dl=(await now())+600;
await rev(c.connect(player).claim.staticCall(2,dl,await sign(att,P,2,dl)),'bad attestation');ok('old attestor revoked after rotation');
await (await c.connect(player).claim(2,dl,await sign(newAtt,P,2,dl))).wait();assert.equal(await c.balanceOf(P),2n);ok('new attestor works; second badge distinct token');
await rev(c.connect(strangerS).setAttestor.staticCall(stranger.address),'not owner');ok('only owner rotates attestor');
await rev(c.setAttestor.staticCall(ethers.ZeroAddress),'zero address');ok('zero attestor rejected');
// ownership 2-step
await (await c.transferOwnership(await other.getAddress())).wait();await rev(c.connect(strangerS).acceptOwnership.staticCall(),'not pending owner');await (await c.connect(other).acceptOwnership()).wait();assert.equal(await c.owner(),await other.getAddress());await rev(c.setBadgeEnabled.staticCall(5,true),'not owner');ok('two-step ownership');
// no ETH
await rev(owner.sendTransaction({to:addr,value:1n}),'');ok('plain HYPE transfer rejected');
await rev(owner.sendTransaction({to:addr,data:c.interface.encodeFunctionData('setBaseURI',['x']),value:1n}),'');ok('payable call rejected');
assert.equal(await prov.getBalance(addr),0n);ok('contract balance is zero');
assert.equal(await c.supportsInterface('0x80ac58cd'),true);assert.equal(await c.supportsInterface('0x5b5e139f'),true);assert.equal(await c.supportsInterface('0xffffffff'),false);ok('erc165');
await rev(c.ownerOf.staticCall(99),'nonexistent');ok('ownerOf nonexistent reverts');
console.log('ALL',n,'PASSED');process.exit(0);
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
