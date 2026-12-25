import type { MapStyle } from '../types/game';
const palettes: Record<MapStyle, string[]> = {
  A: ['#16283d', '#6da84c', '#87bb5a', '#be9066', '#71665e', '#186bb0', '#57954a', '#217653', '#e9c27e', '#818b99', '#136e68', '#5e7889', '#708a98', '#486777', '#8499a3', '#516b84'],
  B: ['#413124', '#c99348', '#dcab59', '#b47643', '#916246', '#197e96', '#d1a064', '#668859', '#edd08a', '#9e805a', '#176e69', '#927454', '#b69c75', '#756451', '#c3ab88', '#8e7660'],
  C: ['#263949', '#485a6e', '#536778', '#3b4659', '#697586', '#164a67', '#405a67', '#306b66', '#354356', '#586679', '#126d70', '#263d54', '#4c6579', '#38596f', '#61798a', '#364e68'],
  D: ['#25314c', '#131d3f', '#1a254c', '#55485c', '#70606c', '#182c54', '#1c294e', '#57516c', '#796e86', '#4a506b', '#146777', '#3b4864', '#25385d', '#324366', '#4c5675', '#283451'],
};
/** All sixteen terrain kinds have deterministic vector detail, including explicit wall hatching. */
export function paintTerrain(ctx: CanvasRenderingContext2D, style: MapStyle, kind: number, s: number): void {
  ctx.fillStyle = palettes[style][kind]; ctx.fillRect(0, 0, s, s);
  const line = (color: string, points: number[][], width = 1) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)); ctx.stroke();
  };
  const polygon = (color: string, points: number[][]) => {
    ctx.fillStyle = color; ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)); ctx.closePath(); ctx.fill();
  };
  if (style === 'D') {
    ctx.fillStyle = '#a5c4ef';
    for (let i = 0; i < 5; i++) ctx.fillRect(((i * 23 + kind * 7) % 59) / 64 * s, ((i * 17 + kind * 11) % 59) / 64 * s, 1.3, 1.3);
    if ([3, 4, 7, 8].includes(kind)) {
      polygon('#95858d', [[0.18, 0.4], [0.4, 0.16], [0.76, 0.3], [0.86, 0.64], [0.57, 0.85], [0.24, 0.7]]);
      polygon('#645968', [[0.4, 0.16], [0.56, 0.5], [0.86, 0.64], [0.57, 0.85], [0.24, 0.7]]);
      line('#bcadb1', [[0.3, 0.39], [0.43, 0.3], [0.55, 0.35]]);
    }
  }
  if (kind === 0 || (style === 'C' && [8, 9, 11].includes(kind)) || (style === 'D' && kind === 11)) {
    ctx.fillStyle = style === 'C' ? '#8193a4' : '#60728b'; ctx.fillRect(s * 0.08, s * 0.08, s * 0.84, s * 0.16);
    ctx.fillStyle = '#101c32'; ctx.fillRect(s * 0.1, s * 0.28, s * 0.8, s * 0.6);
    for (let i = 0; i < 3; i++) line(kind === 9 ? '#d1a45a' : '#7890a2', [[0.18 + i * 0.24, 0.76], [0.34 + i * 0.24, 0.4]], s * 0.07);
    line('#a0b6c2', [[0.06, 0.94], [0.94, 0.94]], 2);
  } else if (kind === 10) {
    ctx.fillStyle = '#173d4b'; ctx.fillRect(s * 0.1, s * 0.1, s * 0.8, s * 0.8);
    ctx.strokeStyle = '#67ffe0'; ctx.lineWidth = 2; ctx.strokeRect(s * 0.14, s * 0.14, s * 0.72, s * 0.72);
    ctx.fillStyle = '#93ffe3'; ctx.fillRect(s * 0.42, s * 0.27, s * 0.16, s * 0.46); ctx.fillRect(s * 0.27, s * 0.42, s * 0.46, s * 0.16);
    for (const x of [0.04, 0.88]) { ctx.fillStyle = '#2dd4bf'; ctx.fillRect(s * x, s * 0.38, s * 0.08, s * 0.24); }
  } else if (kind === 5) {
    for (const y of [0.25, 0.52, 0.8]) line(style === 'C' ? '#41d5e8' : '#64b9dc', [[0.08, y], [0.3, y - 0.04], [0.52, y + 0.02], [0.86, y - 0.02]], 1.5);
    if (style === 'C') { line('#84ffff', [[0.3, 0], [0.3, 1]], 2); line('#84ffff', [[0.7, 0], [0.7, 1]], 2); }
  } else if (kind === 4 && style !== 'D') {
    polygon(style === 'B' ? '#694c3c' : '#514c4c', [[0, 0.9], [0.36, 0.1], [0.65, 0.7], [0.8, 0.3], [1, 1]]);
    polygon(style === 'B' ? '#d0a26e' : '#b3a99a', [[0.16, 0.62], [0.36, 0.1], [0.53, 0.52], [0.35, 0.38]]);
  } else if (kind === 7 && style !== 'D') {
    for (const [x, y] of [[0.3, 0.32], [0.65, 0.35], [0.46, 0.66]]) {
      ctx.fillStyle = style === 'B' ? '#3e684a' : '#124d3f'; ctx.beginPath(); ctx.arc(x * s, y * s, s * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = style === 'B' ? '#a7b667' : '#399768'; ctx.beginPath(); ctx.arc((x - 0.04) * s, (y - 0.05) * s, s * 0.14, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === 9) {
    ctx.fillStyle = '#46566c'; ctx.fillRect(s * 0.16, s * 0.2, s * 0.7, s * 0.65);
    ctx.fillStyle = style === 'B' ? '#c4ab81' : '#b3c1c9'; ctx.fillRect(s * 0.16, s * 0.14, s * 0.62, s * 0.5);
    line('#e6edf1', [[0.28, 0.3], [0.65, 0.3]], 2);
  } else if (kind >= 11 || style === 'C') {
    line('#8196a9', [[0.08, 0.9], [0.08, 0.1], [0.9, 0.1]]);
    line('#263a51', [[0.18, 0.8], [0.8, 0.8], [0.8, 0.2]], 2);
    if (kind === 3) line('#101f31', [[0.2, 0], [0.5, 0.35], [0.35, 0.55], [0.65, 1]], 2);
    else { ctx.fillStyle = '#79cad5'; ctx.fillRect(s * 0.2, s * 0.2, s * 0.14, s * 0.06); }
  } else if (style !== 'D') {
    if (style === 'B' || kind === 8) {
      line('#f4d69b', [[0.05, 0.38], [0.4, 0.28], [0.75, 0.35], [0.98, 0.3]]);
      line('#ad804b', [[0.05, 0.75], [0.45, 0.65], [0.9, 0.72]]);
    } else if (kind === 3) {
      polygon('#8c7056', [[0.2, 0.2], [0.4, 0.15], [0.52, 0.35], [0.27, 0.43]]);
      polygon('#dcc2a1', [[0.58, 0.67], [0.79, 0.55], [0.87, 0.79], [0.6, 0.85]]);
    } else {
      for (const [x, y] of [[0.2, 0.3], [0.65, 0.65], [0.4, 0.82]]) line('#b2d57c', [[x, y], [x + 0.02, y - 0.08], [x + 0.07, y - 0.02]]);
    }
  }
  ctx.strokeStyle = 'rgba(10,24,42,0.27)'; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, s - 1, s - 1);
}
