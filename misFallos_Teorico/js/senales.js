/*
 * Dibujos de las señales y escenas que usan los juegos.
 *
 * Todas están hechas a mano en SVG sobre un lienzo de 100x100, así que escalan sin perder
 * calidad y no dependen de imágenes externas. Siguen las formas y colores reales:
 *   - triángulo con borde rojo = peligro
 *   - círculo con borde rojo = prohibición
 *   - círculo azul = obligación
 *   - cuadrado azul = indicación
 * Son simplificaciones: para el detalle exacto de cada señal, el catálogo oficial de la DGT.
 *
 * SG[clave] guarda el contenido del <svg>; senalSVG(clave) devuelve el <svg> completo.
 */
/* ---- Dibujos de señales (SVG) ---- */
const SG = (() => {
  const W = '#fff',
    R = '#d7262e',
    A = '#1d5fbf',
    N = '#1a1a1a',
    Y = '#f5c400';
  const pel = c =>
    `<polygon points="50,7 94,86 6,86" fill="${W}" stroke="${R}" stroke-width="8" stroke-linejoin="round"/>${c}`;
  const pro = c => `<circle cx="50" cy="50" r="42" fill="${W}" stroke="${R}" stroke-width="10"/>${c}`;
  const obl = c => `<circle cx="50" cy="50" r="46" fill="${A}"/>${c}`;
  const ind = c =>
    `<rect x="6" y="6" width="88" height="88" rx="8" fill="${A}" stroke="${W}" stroke-width="3"/>${c}`;
  const num = (n, col, y = 63, s = 36) =>
    `<text x="50" y="${y}" text-anchor="middle" font-size="${s}" font-weight="800" font-family="Arial,Helvetica,sans-serif" fill="${col}">${n}</text>`;
  const barra = `<line x1="22" y1="22" x2="78" y2="78" stroke="${R}" stroke-width="9"/>`;
  const flecha = (x, y1, y2, col, w = 7) => {
    const up = y2 < y1,
      h = y2;
    return `<line x1="${x}" y1="${y1}" x2="${x}" y2="${up ? y2 + 10 : y2 - 10}" stroke="${col}" stroke-width="${w}"/><polygon points="${x},${h} ${x - 9},${up ? h + 13 : h - 13} ${x + 9},${up ? h + 13 : h - 13}" fill="${col}"/>`;
  };
  const coche = (x, col) =>
    `<rect x="${x + 3}" y="38" width="16" height="11" rx="3" fill="${col}"/><rect x="${x}" y="47" width="22" height="14" rx="3" fill="${col}"/><rect x="${x + 1}" y="60" width="5" height="6" fill="${col}"/><rect x="${x + 16}" y="60" width="5" height="6" fill="${col}"/>`;
  const peaton = (cx, cy, col, s = 1) =>
    `<g transform="translate(${cx} ${cy}) scale(${s})" stroke="${col}" stroke-width="4.5" stroke-linecap="round" fill="none"><circle cx="1" cy="-18" r="4.5" fill="${col}" stroke="none"/><line x1="0" y1="-11" x2="-2" y2="4"/><line x1="-2" y1="4" x2="-9" y2="18"/><line x1="-2" y1="4" x2="6" y2="17"/><line x1="0" y1="-8" x2="-9" y2="0"/><line x1="0" y1="-8" x2="9" y2="-2"/></g>`;
  const rombo = `<polygon points="50,5 95,50 50,95 5,50" fill="${W}" stroke="#555" stroke-width="2"/><polygon points="50,19 81,50 50,81 19,50" fill="${Y}"/>`;
  const baliza = n => {
    const ys = { 3: [30, 52, 74], 2: [41, 66], 1: [55] }[n];
    return (
      `<rect x="32" y="6" width="36" height="88" rx="3" fill="${W}" stroke="#666" stroke-width="2"/>` +
      ys
        .map(y => `<polygon points="33,${y + 6} 67,${y - 10} 67,${y - 1} 33,${y + 15}" fill="${R}"/>`)
        .join('')
    );
  };
  const giratoria = () => {
    let s = '';
    const cx = 50,
      cy = 50,
      r = 22;
    for (const a0 of [100, 220, 340]) {
      const p = a => [cx + r * Math.cos((a * Math.PI) / 180), cy - r * Math.sin((a * Math.PI) / 180)];
      const [x1, y1] = p(a0),
        [x2, y2] = p(a0 + 75),
        t = ((a0 + 75 + 90) * Math.PI) / 180,
        ux = Math.cos(t),
        uy = -Math.sin(t),
        nx = -uy,
        ny = ux;
      s += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 0 ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${W}" stroke-width="7" fill="none"/>`;
      s += `<polygon points="${(x2 + ux * 11).toFixed(1)},${(y2 + uy * 11).toFixed(1)} ${(x2 + nx * 8).toFixed(1)},${(y2 + ny * 8).toFixed(1)} ${(x2 - nx * 8).toFixed(1)},${(y2 - ny * 8).toFixed(1)}" fill="${W}"/>`;
    }
    return s;
  };
  const oct = Array.from({ length: 8 }, (_, i) => {
    const a = ((22.5 + i * 45) * Math.PI) / 180;
    return `${(50 + 46 * Math.cos(a)).toFixed(1)},${(50 + 46 * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  return {
    ceda: `<polygon points="6,12 94,12 50,92" fill="${W}" stroke="${R}" stroke-width="8" stroke-linejoin="round"/>`,
    stop: `<polygon points="${oct}" fill="${R}" stroke="${W}" stroke-width="3"/>${num('STOP', W, 59, 25)}`,
    prio: rombo,
    finprio:
      rombo +
      `<line x1="28" y1="68" x2="68" y2="28" stroke="${N}" stroke-width="3"/><line x1="35" y1="75" x2="75" y2="35" stroke="${N}" stroke-width="3"/><line x1="42" y1="82" x2="82" y2="42" stroke="${N}" stroke-width="3"/>`,
    dirprohib: `<circle cx="50" cy="50" r="46" fill="${R}"/><rect x="17" y="41" width="66" height="18" fill="${W}"/>`,
    circprohib: pro(''),
    vmax50: pro(num('50', N)),
    vmin60: obl(num('60', W)),
    vacons: ind(num('60', W, 64, 40)),
    noadel: pro(coche(23, R) + coche(55, N)),
    noest: `<circle cx="50" cy="50" r="42" fill="${A}" stroke="${R}" stroke-width="10"/><line x1="22" y1="22" x2="78" y2="78" stroke="${R}" stroke-width="9"/>`,
    noparar: `<circle cx="50" cy="50" r="42" fill="${A}" stroke="${R}" stroke-width="10"/><line x1="22" y1="22" x2="78" y2="78" stroke="${R}" stroke-width="9"/><line x1="78" y1="22" x2="22" y2="78" stroke="${R}" stroke-width="9"/>`,
    finprohib:
      `<circle cx="50" cy="50" r="43" fill="${W}" stroke="#444" stroke-width="3"/>` +
      [
        [22, 66, 66, 22],
        [27, 73, 73, 27],
        [33, 78, 78, 33],
        [39, 82, 82, 39],
      ]
        .map(
          ([a, b, c, d]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${N}" stroke-width="2.5"/>`
        )
        .join(''),
    oblig: obl(flecha(50, 80, 18, W, 9)),
    glorieta: obl(giratoria()),
    inter: pel(
      `<rect x="46" y="38" width="8" height="42" fill="${N}"/><rect x="31" y="58" width="38" height="4" fill="${N}"/>`
    ),
    semaf: pel(
      `<rect x="42" y="38" width="16" height="42" rx="3" fill="${N}"/><circle cx="50" cy="47" r="4.5" fill="${R}"/><circle cx="50" cy="59" r="4.5" fill="${Y}"/><circle cx="50" cy="71" r="4.5" fill="#2bb14c"/>`
    ),
    peat: pel(peaton(50, 66, N, 0.95)),
    pasopeat: ind(
      `<polygon points="50,14 88,82 12,82" fill="${W}"/>` +
        peaton(51, 62, N, 0.9) +
        `<rect x="30" y="76" width="40" height="3" fill="${N}"/>`
    ),
    curva: pel(
      `<path d="M44 80 L44 62 Q44 50 56 47" stroke="${N}" stroke-width="7" fill="none"/><polygon points="66,45 54,38 56,55" fill="${N}"/>`
    ),
    estrecha: pel(
      `<path d="M36 82 L36 68 L44 56 L44 40" stroke="${N}" stroke-width="5" fill="none"/><path d="M64 82 L64 68 L56 56 L56 40" stroke="${N}" stroke-width="5" fill="none"/>`
    ),
    bal3: baliza(3),
    bal2: baliza(2),
    bal1: baliza(1),
    nogirizq: pro(
      `<path d="M60 76 L60 46 Q60 36 50 36 L36 36" stroke="${N}" stroke-width="7" fill="none"/><polygon points="26,36 38,27 38,45" fill="${N}"/>` +
        barra
    ),
    nocambio: pro(
      `<path d="M62 76 L62 46 Q62 28 48 28 Q34 28 34 46 L34 54" stroke="${N}" stroke-width="7" fill="none"/><polygon points="34,66 25,52 43,52" fill="${N}"/>` +
        barra
    ),
  };
})();
// r5: flecha negra hacia abajo (los que vienen de frente, que tienen prioridad) a la izquierda y roja hacia arriba (tú, que cedes) a la derecha
SG.r5 =
  `<circle cx="50" cy="50" r="42" fill="#fff" stroke="#d7262e" stroke-width="10"/>` +
  `<line x1="38" y1="26" x2="38" y2="64" stroke="#1a1a1a" stroke-width="7"/><polygon points="38,76 29,62 47,62" fill="#1a1a1a"/>` +
  `<line x1="62" y1="74" x2="62" y2="36" stroke="#d7262e" stroke-width="7"/><polygon points="62,24 53,38 71,38" fill="#d7262e"/>`;
SG.r6 =
  `<rect x="6" y="6" width="88" height="88" rx="8" fill="#1d5fbf" stroke="#fff" stroke-width="3"/>` +
  `<line x1="36" y1="28" x2="36" y2="64" stroke="#d7262e" stroke-width="6"/><polygon points="36,76 28,62 44,62" fill="#d7262e"/>` +
  `<line x1="64" y1="74" x2="64" y2="36" stroke="#fff" stroke-width="8"/><polygon points="64,22 54,38 74,38" fill="#fff"/>`;
// Escenas dibujadas (no son señales): bordillos, pasillo de emergencia, cruce, baliza V-16
(() => {
  const gris = '#4a5160',
    blanco = '#fff',
    am = '#f5c400';
  const coche = (x, y, col, w = 12, h = 20) =>
    `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="3" fill="${col}"/><rect x="${x - w / 2 + 2}" y="${y - h / 2 + 3}" width="${w - 4}" height="5" rx="1.5" fill="#bfe3ff" opacity=".85"/>`;
  const acera = `<rect x="0" y="0" width="100" height="100" fill="${gris}"/><rect x="62" y="0" width="38" height="100" fill="#9aa1ad"/><rect x="60" y="0" width="3" height="100" fill="#d8dce3"/>`;
  SG.amacont =
    acera + `<rect x="55" y="0" width="4" height="100" fill="${am}"/>` + coche(40, 50, '#3b82f6', 16, 28);
  SG.amadisc =
    acera +
    [4, 30, 56, 82].map(y => `<rect x="55" y="${y}" width="4" height="14" fill="${am}"/>`).join('') +
    coche(40, 50, '#3b82f6', 16, 28);
  const carriles = n => {
    const w = 84 / n;
    let s = `<rect x="0" y="0" width="100" height="100" fill="${gris}"/><rect x="6" y="0" width="2" height="100" fill="${blanco}"/><rect x="92" y="0" width="2" height="100" fill="${blanco}"/>`;
    for (let i = 1; i < n; i++)
      s += [0, 26, 52, 78]
        .map(y => `<rect x="${7 + w * i - 1}" y="${y}" width="2" height="12" fill="${blanco}" opacity=".7"/>`)
        .join('');
    return { s, w };
  };
  {
    const { s, w } = carriles(2);
    const xi = 7 + w * 0.5 - 9,
      xd = 7 + w * 1.5 + 9;
    SG.pasillo2 =
      s +
      [22, 52, 82].map(y => coche(xi, y, '#3b82f6') + coche(xd, y, '#9ca3af')).join('') +
      `<path d="M50 96 L50 12" stroke="#ff5d5d" stroke-width="4" stroke-dasharray="6 5"/><polygon points="50,4 43,16 57,16" fill="#ff5d5d"/>`;
  }
  {
    const { s, w } = carriles(3);
    const x1 = 7 + w * 0.5 - 7,
      x2 = 7 + w * 1.5 + 7,
      x3 = 7 + w * 2.5 + 7;
    SG.pasillo3 =
      s +
      [22, 52, 82]
        .map(y => coche(x1, y, '#3b82f6', 11) + coche(x2, y, '#9ca3af', 11) + coche(x3, y, '#9ca3af', 11))
        .join('') +
      `<path d="M${7 + w} 96 L${7 + w} 12" stroke="#ff5d5d" stroke-width="4" stroke-dasharray="6 5"/><polygon points="${7 + w},4 ${7 + w - 7},16 ${7 + w + 7},16" fill="#ff5d5d"/>`;
  }
  SG.cruce =
    `<rect width="100" height="100" fill="#2f6b3a"/><rect x="36" y="0" width="28" height="100" fill="${gris}"/><rect x="0" y="36" width="100" height="28" fill="${gris}"/>` +
    coche(57, 82, '#3b82f6') +
    `<text x="57" y="99" text-anchor="middle" font-size="9" font-weight="800" fill="#fff" font-family="Arial">TÚ</text>` +
    `<g transform="rotate(-90 84 43)">${coche(84, 43, '#ef4444')}</g><path d="M74 43 L66 43" stroke="#ffd23f" stroke-width="3"/><polygon points="62,43 69,38 69,48" fill="#ffd23f"/>` +
    `<g transform="rotate(90 16 57)">${coche(16, 57, '#9ca3af')}</g>`;
  SG.v16 =
    `<rect width="100" height="100" rx="14" fill="#1b2335"/><rect x="34" y="52" width="32" height="30" rx="6" fill="#222"/><path d="M36 54 Q50 18 64 54 Z" fill="#ff9d00"/><circle cx="50" cy="44" r="7" fill="#ffe08a"/>` +
    [
      [-34, 20],
      [-22, 6],
      [22, 6],
      [34, 20],
      [0, 0],
    ]
      .map(
        ([dx, dy]) =>
          `<line x1="${50 + dx * 0.55}" y1="${30 + dy * 0.55}" x2="${50 + dx}" y2="${30 + dy - 14}" stroke="#ffb020" stroke-width="3" stroke-linecap="round"/>`
      )
      .join('') +
    `<text x="50" y="74" text-anchor="middle" font-size="12" font-weight="800" fill="#fff" font-family="Arial">V-16</text>`;
})();
const senalSVG = (k, cls = 'sg') =>
  SG[k] ? `<svg class="${cls}" viewBox="0 0 100 100" role="img">${SG[k]}</svg>` : '';
