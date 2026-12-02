const {ethers}=require('ethers'),ganache=require('ganache'),fs=require('fs'),assert=require('assert');
const S=JSON.parse(fs.readFileSync('VagroSeason.json'));
(async()=>{
const prov=new ethers.BrowserProvider(ganache.provider({logging:{quiet:true},chain:{chainId:99901},wallet:{totalAccounts:6}}));
const [owner,alice,bob]=await Promise.all([0,1,2].map(i=>prov.getSigner(i)));const att=ethers.Wallet.createRandom(),evil=ethers.Wallet.createRandom();
const A=await alice.getAddress(),B=await bob.getAddress();
const c=await new ethers.ContractFactory(S.abi,S.bytecode,owner).deploy(await owner.getAddress(),await att.getAddress());await c.waitForDeployment();
const addr=await c.getAddress();
const rev=async(p,msg)=>{try{await p;}catch(e){const m=(e.shortMessage||e.message)+(e.revert?.args||'');assert(m.includes(msg),'expected '+msg+' got '+m);return;}assert.fail('should revert: '+msg);};
let n=0;const ok=m=>console.log('ok',++n,m);
const dom={name:'Vagro Season',version:'1',chainId:99901,verifyingContract:addr};
const types={Checkpoint:[{name:'player',type:'address'},{name:'season',type:'uint256'},{name:'points',type:'uint256'},{name:'achievements',type:'uint256'},{name:'deadline',type:'uint256'}]};
const now=async()=>(await prov.getBlock('latest')).timestamp;
const sign=async(s,who,season,pts,ach,ttl=600)=>{const d=(await now())+ttl;const sig=await s.signTypedData(dom,types,{player:who,season,points:pts,achievements:ach,deadline:d});return [d,sig];};
const cp=async(s,who,season,pts,ach,signer=att,ttl)=>{const [d,sig]=await sign(signer,who,season,pts,ach,ttl);return c.connect(s).checkpoint(season,pts,ach,d,sig);};
const cps=async(s,who,season,pts,ach,signer=att,ttl)=>{const [d,sig]=await sign(signer,who,season,pts,ach,ttl);return c.connect(s).checkpoint.staticCall(season,pts,ach,d,sig);};
await(await cp(alice,A,1,120,0b101)).wait();
assert.equal(await c.pointsOf(1,A),120n);assert.equal(await c.achievementsOf(1,A),5n);assert.equal(await c.playersIn(1),1n);ok('checkpoint stores points and achievements');
await(await cp(alice,A,1,300,0b010)).wait();assert.equal(await c.achievementsOf(1,A),7n);assert.equal(await c.playersIn(1),1n);ok('forward only, bits merge, player counted once');
await rev(cps(alice,A,1,299,0),'points cannot go down');ok('points never go down');
await rev(cps(alice,A,1,300,0b010),'nothing new');ok('no-op refused');
await rev(cps(bob,A,1,500,0),'bad attestation');ok('attestation bound to msg.sender');
await rev(cps(bob,B,1,500,0,evil),'bad attestation');ok('wrong signer refused');
await rev(cps(bob,B,1,500,0,att,-10),'expired');ok('expired refused');
await rev(cps(bob,B,1,500,0,att,7200),'too far');ok('deadline too far');
await rev(cps(bob,B,1,2e9,0),'points too high');ok('points cap');
await rev(cps(bob,B,1,5,2n**64n),'unknown achievement');ok('achievement range');
{const [d,sig]=await sign(att,B,2,50,1);await rev(c.connect(bob).checkpoint.staticCall(1,50,1,d,sig),'bad attestation');ok('season bound into signature');}
{const [d,sig]=await sign(att,B,1,50,1);await rev(c.connect(bob).checkpoint.staticCall(1,50,1,d,sig.slice(0,-2)),'bad attestation');ok('short sig');}
{const [d,sig]=await sign(att,B,1,50,1);const s=ethers.Signature.from(sig);const n2='0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141';const hs=ethers.toBeHex(BigInt(n2)-BigInt(s.s),32);const flip=ethers.concat([s.r,hs,ethers.toBeHex(s.v===27?28:27,1)]);await rev(c.connect(bob).checkpoint.staticCall(1,50,1,d,flip),'bad attestation');ok('malleable high-s refused');}
await(await cp(bob,B,2,10,0)).wait();assert.equal(await c.playersIn(2),1n);assert.equal(await c.pointsOf(1,B),0n);ok('seasons independent');
await rev(c.connect(alice).setAttestor.staticCall(A),'not owner');await(await c.connect(owner).setAttestor(await evil.getAddress())).wait();await rev(cps(bob,B,1,9,0,att),'bad attestation');await(await cp(bob,B,1,9,0,evil)).wait();ok('attestor rotation, owner only');
await(await c.connect(owner).transferOwnership(A)).wait();await rev(c.connect(bob).acceptOwnership.staticCall(),'not pending');await(await c.connect(alice).acceptOwnership()).wait();assert.equal(await c.owner(),A);ok('two step ownership');
await rev(c.connect(alice).checkpoint.staticCall(1,1,0,0,'0x',{value:1n}),'');ok('cannot receive HYPE');
const ab=S.abi.filter(x=>x.type==='function').map(x=>x.name);for(const bad of ['mint','burn','setPoints','withdraw','transfer'])assert(!ab.includes(bad));ok('no admin edit or fund surface');
console.log('ALL',n,'PASS');})().catch(e=>{console.log('FAIL',e.message);process.exit(1)});
