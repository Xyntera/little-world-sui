export function founderCard(canvas, name, number) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.fillStyle = '#050b0e';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#94794d';
  ctx.lineWidth = 2;
  ctx.strokeRect(15, 15, width - 30, height - 30);
  ctx.fillStyle = '#6fcde8';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('VAGRO  /  EXPLORER PASSPORT', 42, 68);
  ctx.fillStyle = '#ffd37a';
  ctx.font = 'bold 76px sans-serif';
  ctx.fillText('Founder #' + number, 40, 175, width - 80);
  ctx.fillStyle = '#ffffff';
  ctx.font = '36px sans-serif';
  ctx.fillText(name, 42, 235, width - 84);
  ctx.fillStyle = '#6fcde8';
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
