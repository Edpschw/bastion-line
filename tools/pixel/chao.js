// -----------------------------------------------------------------------------
// Bastion Line — ladrilhos de chão em pixel art (procedurais)
//
// O chão não vem de modelo 3D: textura fotográfica reduzida a 32 pixels vira
// ruído. Aqui cada ladrilho é desenhado direto na paleta, com sementes fixas
// (o resultado é o mesmo a cada exportação) e ruído que dá a volta nas bordas,
// para os ladrilhos emendarem sem costura.
// -----------------------------------------------------------------------------
import { cor } from './paleta.js';

const T = 32; // lado do ladrilho, igual ao PPU

/** PRNG determinístico (mulberry32), o mesmo do renderer 3D. */
export function rng(semente) {
  let a = semente >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ruído de valor com volta nas bordas: grade de n×n pontos, interpolação suave. */
function ruido(aleatorio, n) {
  const g = Array.from({ length: n * n }, () => aleatorio());
  const suave = t => t * t * (3 - 2 * t);
  return function (x, y) {
    const fx = (x / T) * n, fy = (y / T) * n;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = suave(fx - x0), ty = suave(fy - y0);
    const v = (i, j) => g[((j % n + n) % n) * n + ((i % n + n) % n)];
    const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx;
    const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  };
}

function novo(preenchimento) {
  return new Int16Array(T * T).fill(preenchimento);
}

function pos(x, y) {
  return ((y % T + T) % T) * T + ((x % T + T) % T);
}

/** Tufos de capim: um pixel claro na ponta, um escuro na raiz. */
function tufos(q, aleatorio, quantos, claro, escuro) {
  for (let i = 0; i < quantos; i++) {
    const x = Math.floor(aleatorio() * T), y = Math.floor(aleatorio() * T);
    q[pos(x, y)] = claro;
    q[pos(x, y + 1)] = escuro;
    if (aleatorio() < 0.5) { q[pos(x - 1, y + 1)] = claro; q[pos(x - 1, y + 2)] = escuro; }
    else { q[pos(x + 1, y + 1)] = claro; q[pos(x + 1, y + 2)] = escuro; }
  }
}

/**
 * Grama: um tom de base com manchas de um tom vizinho, sombra rara, salpicos e
 * tufos. Manchas dos três tons em proporções parecidas viram camuflagem, que
 * briga com os bonecos por cima; por isso a base domina.
 */
function grama(semente, tons, opcoes = {}) {
  const a = rng(semente);
  const grande = ruido(a, 4), fino = ruido(a, 8);
  const { escuro = 0.26, claro = 0.68, salpicos = 10, tufos: nTufos = 6 } = opcoes;
  const q = novo(tons[1]);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const v = grande(x, y) * 0.6 + fino(x, y) * 0.4;
      q[y * T + x] = v < escuro ? tons[0] : v > claro ? tons[2] : tons[1];
    }
  }
  for (let i = 0; i < salpicos; i++) q[pos(Math.floor(a() * T), Math.floor(a() * T))] = a() < 0.6 ? tons[0] : tons[2];
  tufos(q, a, nTufos, tons[3], tons[0]);
  return q;
}

/** Campo de construção: grama mais clara e mais calma, com o sulco da grade nas bordas de cima e da esquerda. */
function campo(semente) {
  const q = grama(semente, [cor('oliva', 2), cor('oliva', 3), cor('oliva', 4), cor('oliva', 5)],
    { escuro: 0.18, claro: 0.7, salpicos: 6, tufos: 3 });
  const sulco = cor('oliva', 1), luz = cor('oliva', 4);
  for (let i = 0; i < T; i++) {
    q[pos(i, 0)] = sulco;
    q[pos(0, i)] = sulco;
    // Borda viva logo depois do sulco: dá a sensação de canteiro rebaixado.
    if (i > 0) { q[pos(i, 1)] = luz; q[pos(1, i)] = luz; }
  }
  return q;
}

/** Terra batida com pedrinhas: a faixa do portal. */
function terra(semente) {
  const a = rng(semente);
  const grande = ruido(a, 4), fino = ruido(a, 8);
  const tons = [cor('terra', 2), cor('terra', 3), cor('terra', 4)];
  const q = novo(tons[1]);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const v = grande(x, y) * 0.6 + fino(x, y) * 0.4;
      q[y * T + x] = v < 0.28 ? tons[0] : v > 0.7 ? tons[2] : tons[1];
    }
  }
  for (let i = 0; i < 8; i++) q[pos(Math.floor(a() * T), Math.floor(a() * T))] = tons[0];
  const pedra = [cor('pedra', 3), cor('pedra', 4), cor('pedra', 2)];
  for (let i = 0; i < 3; i++) {
    const x = Math.floor(a() * T), y = Math.floor(a() * T);
    q[pos(x, y)] = pedra[1];
    q[pos(x + 1, y)] = pedra[0];
    q[pos(x, y + 1)] = pedra[2];
    q[pos(x + 1, y + 1)] = pedra[2];
  }
  return q;
}

/** Lajotas de pedra 2×2 por ladrilho: o pátio do bastião. */
function lajota(semente) {
  const a = rng(semente);
  const rejunte = cor('pedra', 1), sombra = cor('pedra', 2);
  const corpo = [cor('pedra', 3), cor('pedra', 4)], luz = cor('pedra', 5);
  const q = novo(rejunte);
  const L = T / 2;
  for (let by = 0; by < 2; by++) {
    for (let bx = 0; bx < 2; bx++) {
      const base = corpo[a() < 0.5 ? 0 : 1];
      for (let y = 1; y < L; y++) {
        for (let x = 1; x < L; x++) {
          let k = base;
          if (y === 1 || x === 1) k = luz;
          else if (y === L - 1 || x === L - 1) k = sombra;
          else if (a() < 0.06) k = sombra;
          q[(by * L + y) * T + bx * L + x] = k;
        }
      }
    }
  }
  return q;
}

/**
 * Todos os ladrilhos: nome → variações (cada uma, 32×32 índices da paleta).
 * O renderer escolhe a variação de cada casa por uma conta fixa com a posição.
 */
export function gerarChao() {
  const verde = [cor('verde', 2), cor('verde', 3), cor('verde', 4), cor('verde', 5)];
  const escura = [cor('verde', 1), cor('verde', 2), cor('verde', 3), cor('verde', 4)];
  return {
    grama: [11, 12, 13, 14].map(s => grama(s, verde)),
    mata: [21, 22, 23].map(s => grama(s, escura, { tufos: 3 })),
    campo: [31, 32, 33, 34].map(campo),
    terra: [41, 42, 43].map(terra),
    lajota: [51, 52, 53].map(lajota)
  };
}

export const LADO_LADRILHO = T;
