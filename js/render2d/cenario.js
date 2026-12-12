// Cenário fixo do visual pixel: o chão em ladrilhos de 32 px e a decoração
// (mata nas laterais, portal no alto, muralha e portão embaixo). É desenhado
// uma vez por redimensionamento, em duas camadas: o fundo, que fica atrás de
// tudo, e a frente, com o que está ao sul do tabuleiro e passa na frente dos
// atores (a muralha cobre o inimigo que chega ao bastião).

const L = 32; // lado do ladrilho = uma casa do tabuleiro

/** Hash determinístico em [0, 1): a mata não muda de lugar ao redimensionar. */
function hash(i, j, sal) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(sal, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Manchas de mata fechada: ruído suavizado pelos vizinhos. */
function mancha(i, j) {
  const v = hash(i, j, 11) * 2 + hash(i + 1, j, 11) + hash(i - 1, j, 11) + hash(i, j + 1, 11) + hash(i, j - 1, 11);
  return v / 6 > 0.56;
}

function tipoChao(i, j, cols, rows, meio) {
  if (i >= 0 && i < cols && j >= 0 && j < rows) {
    if (j === 0) return 'terra';          // linha do portal, de onde saem as ondas
    if (j === rows - 1) return 'lajota';  // linha do bastião
    return 'campo';                       // casas de construir: o sulco marca a grade
  }
  if (j < 0 && j >= -2 && Math.abs(i - meio) <= 1) return 'terra';  // chão batido do portal
  if (j >= rows && i === meio) return 'lajota';                     // estrada que sai do portão
  const longe = i < -1 || i > cols || j < -1 || j > rows;
  return longe && mancha(i, j) ? 'mata' : 'grama';
}

function novaCamada(W, H) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  return { c, g };
}

function desenharEstatico(g, sp, x, y) {
  g.drawImage(sp.img, 0, 0, sp.w, sp.h, Math.round(x) - sp.ax, Math.round(y) - sp.ay, sp.w, sp.h);
}

/**
 * Monta as duas camadas para uma tela nativa W×H com o canto do tabuleiro em
 * (ox, oy). Devolve também onde ficaram o portal e a muralha.
 */
export function montarCenario(sprites, { W, H, ox, oy, cols, rows }) {
  const fundo = novaCamada(W, H), frente = novaCamada(W, H);
  const meio = Math.floor(cols / 2);
  const i0 = Math.floor(-ox / L) - 1, i1 = Math.ceil((W - ox) / L);
  const j0 = Math.floor(-oy / L) - 3, j1 = Math.ceil((H - oy) / L) + 3;

  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const sp = sprites['chao/' + tipoChao(i, j, cols, rows, meio)];
      const variantes = sp.anims.v.quadros;
      const v = Math.floor(hash(i, j, 3) * variantes);
      fundo.g.drawImage(sp.img, v * L, 0, L, L, ox + i * L, oy + j * L, L, L);
    }
  }

  const xMeio = ox + cols * L / 2;
  const yMuro = oy + rows * L + 22;
  const pecas = [];
  pecas.push({ sp: sprites['cenario/portal'], x: xMeio, y: oy + L / 2 });
  pecas.push({ sp: sprites['cenario/portao'], x: xMeio, y: yMuro });
  for (let i = i0; i <= i1; i++) {
    if (Math.abs(i - meio) <= 1) continue;  // o vão do portão
    pecas.push({ sp: sprites['cenario/muralha'], x: ox + (i + 0.5) * L, y: yMuro });
  }

  const arvores = ['natureza/Pine_A', 'natureza/Pine_B', 'natureza/Pine_C', 'natureza/Tree_A', 'natureza/Tree_A', 'natureza/Pine_B'];
  const miudas = ['natureza/Bushes_0', 'natureza/Bushes_0', 'natureza/Bush_Flowers', 'natureza/Flowers', 'natureza/Flowers', 'natureza/Mushroom'];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0 - 1; i <= i1 + 1; i++) {
      // Fica livre: o tabuleiro e uma casa em volta, a faixa da muralha, o
      // terreiro do portal e a estrada.
      if (i >= -1 && i <= cols && j >= -1 && j <= rows + 1) continue;
      if (Math.abs(i - meio) <= 2 && j < 0 && j >= -3) continue;
      if (Math.abs(i - meio) <= 1 && j > rows) continue;
      const r = hash(i, j, 1);
      let chave = null;
      if (r < 0.3) chave = arvores[Math.floor(hash(i, j, 2) * arvores.length)];
      else if (r < 0.31) chave = 'natureza/Dead_Tree';
      else if (r < 0.4) chave = miudas[Math.floor(hash(i, j, 2) * miudas.length)];
      else if (r < 0.43) chave = 'natureza/Rock_A';
      if (!chave) continue;
      pecas.push({
        sp: sprites[chave],
        x: ox + (i + 0.5) * L + Math.round((hash(i, j, 4) - 0.5) * 14),
        y: oy + (j + 0.5) * L + Math.round((hash(i, j, 5) - 0.5) * 10)
      });
    }
  }

  // De trás para a frente. O que está ao sul do tabuleiro vai para a camada
  // da frente, desenhada depois dos atores.
  pecas.sort((a, b) => a.y - b.y);
  const limite = oy + rows * L;
  for (const p of pecas) desenharEstatico(p.y > limite ? frente.g : fundo.g, p.sp, p.x, p.y);

  return { fundo: fundo.c, frente: frente.c, yMuro };
}
