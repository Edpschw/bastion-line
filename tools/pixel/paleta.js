// -----------------------------------------------------------------------------
// Bastion Line — paleta única do visual em pixel art
//
// Toda cor de sprite e de chão sai daqui. É a paleta fixa que dá unidade ao
// jogo: modelos de autores diferentes (KayKit, Quaternius, torres próprias)
// passam a falar a mesma língua quando cada pixel cai na cor mais próxima.
//
// As rampas são geradas em OKLCH, com a técnica clássica de pixel art de
// deslocar o matiz ao longo da rampa: sombras puxam para o frio (azul/roxo),
// luzes puxam para o quente (amarelo). Mexer numa rampa aqui muda todos os
// sprites na próxima exportação (node tools/pixel/exportar.mjs).
//
// Módulo puro (sem DOM nem three.js): roda no navegador e no Node (testes).
// -----------------------------------------------------------------------------

// nome, matiz central (graus), croma de pico, deslocamento de matiz na ponta
// escura e na ponta clara, e as luminosidades OKLab de cada passo.
const RAMPAS = [
  { nome: 'pedra',    h: 255, c: 0.020, escuro: 15,  claro: -160, L: [0.20, 0.30, 0.41, 0.52, 0.63, 0.75, 0.87] },
  { nome: 'areia',    h: 85,  c: 0.036, escuro: -40, claro: 10,   L: [0.32, 0.44, 0.56, 0.68, 0.80, 0.90] },
  { nome: 'terra',    h: 55,  c: 0.075, escuro: -25, claro: 20,   L: [0.24, 0.33, 0.43, 0.53, 0.64, 0.75] },
  { nome: 'madeira',  h: 62,  c: 0.110, escuro: -30, claro: 20,   L: [0.30, 0.41, 0.52, 0.63, 0.74] },
  { nome: 'pele',     h: 60,  c: 0.085, escuro: -25, claro: 15,   L: [0.42, 0.54, 0.65, 0.75, 0.84, 0.91] },
  { nome: 'verde',    h: 140, c: 0.120, escuro: 30,  claro: -30,  L: [0.22, 0.31, 0.41, 0.51, 0.61, 0.72, 0.83] },
  { nome: 'oliva',    h: 118, c: 0.100, escuro: 25,  claro: -20,  L: [0.28, 0.38, 0.49, 0.60, 0.71, 0.82] },
  { nome: 'vermelho', h: 28,  c: 0.160, escuro: -15, claro: 25,   L: [0.28, 0.38, 0.49, 0.60, 0.71] },
  { nome: 'ouro',     h: 85,  c: 0.140, escuro: -35, claro: 12,   L: [0.42, 0.55, 0.68, 0.80, 0.90] },
  { nome: 'azul',     h: 255, c: 0.120, escuro: 20,  claro: -35,  L: [0.25, 0.35, 0.46, 0.58, 0.70, 0.82] },
  { nome: 'gelo',     h: 210, c: 0.075, escuro: 30,  claro: -10,  L: [0.55, 0.68, 0.80, 0.90, 0.96] },
  { nome: 'roxo',     h: 305, c: 0.130, escuro: -15, claro: 20,   L: [0.25, 0.35, 0.46, 0.58, 0.70, 0.82] }
];

// Cores avulsas: o contorno escuro dos sprites e o branco das faíscas.
const AVULSAS = [
  { nome: 'contorno', hex: '#17121d' },
  { nome: 'branco',   hex: '#f6f1e6' }
];

// ---- conversões de cor ------------------------------------------------------
function srgbParaLinear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearParaSrgb(c) {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, v)) * 255);
}

/** sRGB 0–255 → OKLab [L, a, b]. */
export function rgbParaOklab(r, g, b) {
  const lr = srgbParaLinear(r), lg = srgbParaLinear(g), lb = srgbParaLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  ];
}

/** OKLab → sRGB linear (pode sair do intervalo 0–1, quem chama confere). */
function oklabParaLinear(L, a, b) {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ];
}

/** OKLCH → sRGB 0–255, reduzindo o croma até a cor caber no gamut. */
function oklchParaRgb(L, C, hGraus) {
  const h = hGraus * Math.PI / 180;
  let c = C;
  for (let i = 0; i < 24; i++) {
    const lin = oklabParaLinear(L, c * Math.cos(h), c * Math.sin(h));
    if (lin.every(v => v >= -0.0005 && v <= 1.0005)) return lin.map(linearParaSrgb);
    c *= 0.9;
  }
  return oklabParaLinear(L, 0, 0).map(linearParaSrgb);
}

function hexParaRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbParaHex(rgb) {
  return '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
}

// ---- montagem da paleta -----------------------------------------------------
function montar() {
  const cores = [];
  for (const r of RAMPAS) {
    const n = r.L.length;
    r.L.forEach((L, i) => {
      const t = n > 1 ? i / (n - 1) : 0;
      const h = r.h + r.escuro + (r.claro - r.escuro) * t;
      // O croma é máximo nos meios-tons e cai nas pontas: sombra muito
      // saturada vira mancha, e luz muito saturada vira néon.
      const queda = Math.pow(Math.abs(t - 0.55) / 0.55, 1.5);
      const rgb = oklchParaRgb(L, r.c * (1 - 0.55 * queda), h);
      cores.push({ hex: rgbParaHex(rgb), rgb, rampa: r.nome, passo: i });
    });
  }
  for (const a of AVULSAS) {
    cores.push({ hex: a.hex, rgb: hexParaRgb(a.hex), rampa: a.nome, passo: 0 });
  }
  // Duas rampas podem coincidir num passo depois do corte de gamut: a cor
  // repetida só atrapalharia a escolha da mais próxima.
  const vistas = new Set();
  const unicas = cores.filter(c => !vistas.has(c.hex) && vistas.add(c.hex));
  unicas.forEach(c => { c.lab = rgbParaOklab(c.rgb[0], c.rgb[1], c.rgb[2]); });
  return unicas;
}

export const PALETA = montar();

/** Índice da cor de uma rampa, por nome e passo (passo negativo conta do fim). */
export function cor(rampa, passo) {
  const da = PALETA.filter(c => c.rampa === rampa);
  if (!da.length) throw new Error('Rampa desconhecida: ' + rampa);
  const p = passo < 0 ? da.length + passo : passo;
  const c = da[Math.max(0, Math.min(da.length - 1, p))];
  return PALETA.indexOf(c);
}

export const CONTORNO = cor('contorno', 0);

/**
 * Quantizador para a paleta: devolve o índice da cor mais próxima em OKLab.
 * A luminosidade pesa mais que o matiz, porque é ela que desenha o volume
 * numa figura de 30 pixels. O cache (6 bits por canal) torna a busca barata
 * nos milhões de subpixels de uma exportação.
 */
export function criarQuantizador(paleta = PALETA) {
  const cache = new Int16Array(1 << 18).fill(-1);
  const PESO_L = 1.35;
  return function quantizar(r, g, b) {
    const chave = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    const salvo = cache[chave];
    if (salvo >= 0) return salvo;
    const [L, A, B] = rgbParaOklab(r, g, b);
    let melhor = 0, menor = Infinity;
    for (let i = 0; i < paleta.length; i++) {
      const p = paleta[i].lab;
      const dl = (L - p[0]) * PESO_L, da = A - p[1], db = B - p[2];
      const d = dl * dl + da * da + db * db;
      if (d < menor) { menor = d; melhor = i; }
    }
    cache[chave] = melhor;
    return melhor;
  };
}
