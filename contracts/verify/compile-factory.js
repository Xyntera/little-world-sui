const solc=require('solc'),fs=require('fs');
const src=fs.readFileSync('/home/sandbox/lw-fresh/contracts/VagroTokenFactory.sol','utf8');
const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'V.sol':{content:src}},settings:{optimizer:{enabled:true,runs:200},evmVersion:'paris',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}})));
(out.errors||[]).forEach(e=>console.log(e.severity,e.formattedMessage.split('\n')[0]));
const F=out.contracts['V.sol'].VagroTokenFactory,T=out.contracts['V.sol'].VagroToken;const c=F;fs.writeFileSync('VagroToken.json',JSON.stringify({abi:T.abi,bytecode:'0x'+T.evm.bytecode.object}));fs.writeFileSync('VagroTokenFactory.json',JSON.stringify({abi:c.abi,bytecode:'0x'+c.evm.bytecode.object}));console.log('bytes',c.evm.deployedBytecode.object.length/2);
