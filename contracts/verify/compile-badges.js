const solc=require('solc'),fs=require('fs');
const src=fs.readFileSync('/home/sandbox/lw-fresh/contracts/VagroBadges.sol','utf8');
const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'V.sol':{content:src}},settings:{optimizer:{enabled:true,runs:200},evmVersion:'paris',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}})));
(out.errors||[]).forEach(e=>console.log(e.severity,e.formattedMessage.split('\n')[0]));
const c=out.contracts['V.sol'].VagroBadges;fs.writeFileSync('VagroBadges.json',JSON.stringify({abi:c.abi,bytecode:'0x'+c.evm.bytecode.object}));console.log('bytes',c.evm.deployedBytecode.object.length/2);
