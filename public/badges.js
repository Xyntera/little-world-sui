/* Claim a soulbound Vagro season badge on Elysium. The server signs only for facts it can verify (points, founder rank, verified wallet);
   the player's own wallet sends the claim and pays the small gas in HYPE. No fee, no value promise. */
import { BrowserProvider, Contract } from 'https://esm.sh/ethers@6.13.5';
const ABI = ['function claim(uint256 badgeId,uint256 deadline,bytes signature) returns (uint256)'];
export async function claimBadge({ contract, badgeId, deadline, signature }, say) {
  const eth = window.ethereum; if (!eth) throw new Error('No EVM wallet found.');
  const chain = await eth.request({ method: 'eth_chainId' });
  if (parseInt(chain, 16) !== 99901) await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1863d' }] });
  const signer = await new BrowserProvider(eth, 99901).getSigner();
  say && say('Confirm in your wallet...');
  const tx = await new Contract(contract, ABI, signer).claim(badgeId, deadline, signature);
  say && say('Claiming...'); await tx.wait(); return tx.hash;
}

const SEASON_ABI = ['function checkpoint(uint256 season,uint256 points,uint256 achievements,uint256 deadline,bytes signature)'];
export async function publishSeason({ contract, season, points, achievements, deadline, signature }, say) {
  const eth = window.ethereum; if (!eth) throw new Error('No EVM wallet found.');
  const chain = await eth.request({ method: 'eth_chainId' });
  if (parseInt(chain, 16) !== 99901) await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1863d' }] });
  const signer = await new BrowserProvider(eth, 99901).getSigner();
  say && say('Confirm in your wallet...');
  const tx = await new Contract(contract, SEASON_ABI, signer).checkpoint(season, points, achievements, deadline, signature);
  say && say('Publishing...'); await tx.wait(); return tx.hash;
}
