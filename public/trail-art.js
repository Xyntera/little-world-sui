/* Original badge art for passport trails (hand-made SVG, no third-party assets). */
const ICONS = {
  'Capital Explorer': '<path d="M26 66V44h8V30l6-10 6 10v14h8v22z" fill="currentColor"/><path d="M52 66V50h6v-6l7-6 7 6v6h6v16z" fill="currentColor" opacity=".7"/><circle cx="40" cy="38" r="3.4" fill="#10151a"/><path d="M20 66h60" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  'Pacific Explorer': '<circle cx="50" cy="40" r="12" fill="currentColor"/><path d="M18 56c8-7 14-7 22 0s14 7 22 0 14-7 20 0" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M24 68c7-5 12-5 18 0s12 5 18 0 10-4 16 0" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".6"/><path d="M50 20v6M34 26l4 4M66 26l-4 4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  'Atlantic Explorer': '<circle cx="50" cy="46" r="22" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="M50 22l6 20 20 4-20 6-6 20-6-20-20-6 20-4z" fill="currentColor"/><circle cx="50" cy="46" r="3" fill="#10151a"/>'
};
export function trailBadge(name, earned, count, total) {
  const id = 'tb' + name.charCodeAt(0) + name.length;
  const pips = Array.from({ length: total }, (_, i) => '<circle cx="' + (50 + (i - (total - 1) / 2) * 14) + '" cy="90" r="4" fill="' + (i < count ? '#ff8a2a' : 'none') + '" stroke="' + (i < count ? '#ff8a2a' : '#5b6670') + '" stroke-width="1.6"/>').join('');
  return '<svg class="trail-art' + (earned ? ' is-earned' : '') + '" viewBox="0 0 100 100" role="img" aria-label="' + name + ' badge, ' + count + ' of ' + total + ' stamps">' +
    '<defs><linearGradient id="' + id + 'g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + (earned ? '#ffb15c' : '#46515a') + '"/><stop offset="1" stop-color="' + (earned ? '#e8560c' : '#252d34') + '"/></linearGradient>' +
    '<radialGradient id="' + id + 'b" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="#1d242b"/><stop offset="1" stop-color="#0b0f13"/></radialGradient></defs>' +
    '<path d="M50 4l38 14v30c0 20-15 33-38 40C27 81 12 68 12 48V18z" fill="url(#' + id + 'g)"/>' +
    '<path d="M50 10l32 12v26c0 16-12 28-32 34-20-6-32-18-32-34V22z" fill="url(#' + id + 'b)"/>' +
    '<g style="color:' + (earned ? '#ffb15c' : '#6c7882') + '" transform="translate(0 -4) scale(1)">' + (ICONS[name] || '') + '</g>' + pips + '</svg>';
}
