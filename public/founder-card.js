export function founderCard(canvas, name, number) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#12100e'); bg.addColorStop(1, '#050608');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(width - 60, 40, 10, width - 60, 40, 380);
  glow.addColorStop(0, 'rgba(255,122,26,.55)'); glow.addColorStop(1, 'rgba(255,122,26,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1;
  for (let r = 60; r < 420; r += 44) { ctx.beginPath(); ctx.arc(width - 60, 40, r, 0, Math.PI * 2); ctx.stroke(); }
  const edge = ctx.createLinearGradient(0, 0, width, 0);
  edge.addColorStop(0, '#ffb15c'); edge.addColorStop(1, '#e8560c');
  ctx.strokeStyle = edge; ctx.lineWidth = 3;
  ctx.strokeRect(15, 15, width - 30, height - 30);
  ctx.fillStyle = '#ff9a45';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('VAGRO  /  EXPLORER PASSPORT', 42, 68);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 76px sans-serif';
  ctx.fillText('Founder #' + number, 40, 175, width - 80);
  ctx.fillStyle = '#ffd2ad';
  ctx.font = '36px sans-serif';
  ctx.fillText(name, 42, 235, width - 84);
  ctx.fillStyle = '#ff9a45';
  ctx.font = '24px sans-serif';
  ctx.fillText('vagro.xyz', 42, height - 40);
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(new File([blob], 'vagro-founder-' + number + '.png', { type: 'image/png' }));
    else reject(new Error('Card unavailable'));
  }, 'image/png'));
}

export async function shareFounderCard(file) {
  const data = { files: [file] };
  if (navigator.canShare?.(data)) {
    try { await navigator.share(data); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
