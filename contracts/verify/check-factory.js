const {ethers}=require('ethers'),ganache=require('ganache'),fs=require('fs'),assert=require('assert');
const F=JSON.parse(fs.readFileSync('VagroTokenFactory.json')),T=JSON.parse(fs.readFileSync('VagroToken.json'));
(async()=>{
const prov=new ethers.BrowserProvider(ganache.provider({logging:{quiet:true},chain:{chainId:99901},wallet:{totalAccounts:6}}));
const [owner,alice,bob,feeR,evil]=await Promise.all([0,1,2,3,4].map(i=>prov.getSigner(i)));
const A=await alice.getAddress(),B=await bob.getAddress();
const fac=await new ethers.ContractFactory(F.abi,F.bytecode,owner).deploy(await owner.getAddress(),await feeR.getAddress(),0);await fac.waitForDeployment();
const rev=async(p,msg)=>{try{await p;}catch(e){const m=(e.shortMessage||e.message)+(e.revert?.args||'');assert(m.includes(msg),'expected '+msg+' got '+m);return;}assert.fail('should revert: '+msg);};
let n=0;const ok=m=>console.log('ok',++n,m);
const sc=(s,fn,...a)=>fac.connect(s)[fn].staticCall(...a);
// create
const r=await(await fac.connect(alice).createToken('Moon Cat','MCAT',1000000,'https://x.y/i.png')).wait();
const ev=r.logs.map(l=>{try{return fac.interface.parseLog(l)}catch{return null}}).find(x=>x&&x.name==='TokenCreated');
const tok=new ethers.Contract(ev.args.token,T.abi,prov);
assert.equal(await tok.name(),'Moon Cat');assert.equal(await tok.symbol(),'MCAT');assert.equal(await tok.decimals(),18n);
assert.equal(await tok.totalSupply(),1000000n*10n**18n);assert.equal(await tok.balanceOf(A),1000000n*10n**18n);assert.equal(await tok.creator(),A);assert.equal(await tok.metadataURI(),'https://x.y/i.png');
assert.equal(await fac.isVagroToken(ev.args.token),true);assert.equal(await fac.tokenCount(),1n);ok('create: supply to creator, metadata, registry');
// token has no owner/mint surface
const fns=T.abi.filter(x=>x.type==='function').map(x=>x.name);for(const bad of ['mint','owner','pause','blacklist','setFee','upgradeTo','transferOwnership'])assert(!fns.includes(bad),bad);ok('token ABI has no owner/mint/pause/blacklist/upgrade');
// ERC20 behaviours
const t=tok.connect(alice);await(await t.transfer(B,5n*10n**18n)).wait();assert.equal(await tok.balanceOf(B),5n*10n**18n);ok('transfer');
await rev(tok.connect(alice).transfer.staticCall(ethers.ZeroAddress,1),'zero address');await rev(tok.connect(bob).transfer.staticCall(A,6n*10n**18n),'balance');ok('transfer guards');
await(await tok.connect(alice).approve(B,100n)).wait();await(await tok.connect(bob).transferFrom(A,B,60n)).wait();assert.equal(await tok.allowance(A,B),40n);await rev(tok.connect(bob).transferFrom.staticCall(A,B,41n),'allowance');ok('allowance');
await(await tok.connect(alice).approve(B,ethers.MaxUint256)).wait();await(await tok.connect(bob).transferFrom(A,B,1n)).wait();assert.equal(await tok.allowance(A,B),ethers.MaxUint256);ok('infinite allowance');
const ts=await tok.totalSupply();await(await tok.connect(bob).burn(10n)).wait();assert.equal(await tok.totalSupply(),ts-10n);await rev(tok.connect(bob).burn.staticCall(10n**30n),'balance');ok('burn own tokens only');
// input validation
for(const [a,m] of [[['','X',1000,''],'bad name'],[['a'.repeat(33),'X',1000,''],'bad name'],[['Ok','',1000,''],'bad symbol'],[['Ok','ABCDEFGHIJK',1000,''],'bad symbol'],[[' Lead','X',1000,''],'bad name'],[['Trail ','X',1000,''],'bad name'],[['Caf\u00e9','X',1000,''],'bad name'],[['Ok','X\u0430',1000,''],'bad symbol'],[['Ok\n','X',1000,''],'bad name'],[['Ok','X',999,''],'bad supply'],[['Ok','X',1000000000000001n,''],'bad supply'],[['Ok','X',1000,'u'.repeat(201)],'uri too long']])await rev(sc(alice,'createToken',...a),m);ok('validation: name/symbol ascii+len, supply bounds, uri len');
await sc(alice,'createToken','Max Supply','MAX',1000000000000000n,'');ok('max supply boundary allowed');
await rev(fac.connect(alice).createToken.staticCall('Ok','X',1000,'',{value:1n}),'wrong fee');ok('unexpected value rejected at fee 0');
// fees
await rev(fac.connect(alice).setFee.staticCall(1),'not owner');await rev(fac.setFee.staticCall(ethers.parseEther('1.01')),'fee too high');
await(await fac.setFee(ethers.parseEther('0.01'))).wait();
await rev(fac.connect(alice).createToken.staticCall('Ok','X',1000,''),'wrong fee');await rev(fac.connect(alice).createToken.staticCall('Ok','X',1000,'',{value:ethers.parseEther('0.02')}),'wrong fee');
const before=await prov.getBalance(await feeR.getAddress());await(await fac.connect(bob).createToken('Fee Coin','FEE',5000,'',{value:ethers.parseEther('0.01')})).wait();
assert.equal(await prov.getBalance(await feeR.getAddress())-before,ethers.parseEther('0.01'));assert.equal(await prov.getBalance(await fac.getAddress()),0n);ok('fee forwarded exactly, factory balance 0, exact-fee only, cap enforced');
await rev(owner.sendTransaction({to:await fac.getAddress(),value:1n}),'');ok('plain transfer to factory rejected');
// reentrancy via malicious fee recipient
const evilSrc=`pragma solidity ^0.8.24; interface F{function createToken(string calldata,string calldata,uint256,string calldata) external payable returns(address);} contract E{F f;bool public re;bool public blocked;constructor(address a){f=F(a);} receive() external payable{ re=true; try f.createToken{value:msg.value}("A","A",1000,"") {} catch {blocked=true;} }}`;
const solc=require('solc');const o=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'E.sol':{content:evilSrc}},settings:{evmVersion:'paris',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}})));const E=o.contracts['E.sol'].E;
const ev2=await new ethers.ContractFactory(E.abi,'0x'+E.evm.bytecode.object,owner).deploy(await fac.getAddress());await ev2.waitForDeployment();
await(await fac.setFeeRecipient(await ev2.getAddress())).wait();
await(await fac.connect(bob).createToken('Re Entrant','RE',1000,'',{value:ethers.parseEther('0.01')})).wait();assert.equal(await ev2.re(),true);assert.equal(await ev2.blocked(),true);ok('reentrancy from fee recipient blocked; create still succeeds');
// failing fee recipient reverts whole create
await(await fac.setFeeRecipient(await evil.getAddress())).wait();
// pagination
const cnt=await fac.tokenCount();const pg=await fac.latest(0,2);assert.equal(pg.length,2);assert.equal((await fac.latest(0,100)).length,Number(cnt));assert.equal((await fac.latest(Number(cnt),5)).length,0);assert.equal(pg[0],(await fac.latest(0,100))[0]);ok('latest() pagination newest-first, empty past end');
// ownership
await rev(fac.connect(alice).transferOwnership.staticCall(A),'not owner');await(await fac.transferOwnership(A)).wait();await rev(fac.connect(bob).acceptOwnership.staticCall(),'not pending');await(await fac.connect(alice).acceptOwnership()).wait();assert.equal(await fac.owner(),A);await rev(fac.setFee.staticCall(0),'not owner');ok('two-step ownership');
await rev(fac.connect(alice).setFeeRecipient.staticCall(ethers.ZeroAddress),'zero address');ok('zero fee recipient rejected');
console.log('ALL',n,'PASSED');process.exit(0);
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
