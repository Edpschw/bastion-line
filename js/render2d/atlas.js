// Folhas de sprites do visual pixel: lê sprites/pixel/atlas.json, gerado por
// tools/pixel/exportar.mjs, e carrega cada PNG com o hash de conteúdo na URL
// (o cache do navegador nunca serve uma folha velha com um atlas novo).

const RAIZ = 'sprites/pixel/';

/** Carrega o atlas inteiro. Rejeita se faltar qualquer folha. */
export async function carregarAtlas() {
  const resposta = await fetch(RAIZ + 'atlas.json', { cache: 'no-cache' });
  if (!resposta.ok) throw new Error('atlas.json: HTTP ' + resposta.status);
  const atlas = await resposta.json();
  const sprites = {};
  await Promise.all(Object.entries(atlas.sprites).map(async ([chave, s]) => {
    const img = new Image();
    img.src = RAIZ + s.arquivo + (s.v ? '?v=' + s.v : '');
    await img.decode();
    sprites[chave] = medir(s, img);
  }));
  return { ppu: atlas.ppu, projecao: atlas.projecao, sprites };
}

/**
 * Acrescenta a cada animação a caixa dos pixels opacos, relativa à âncora:
 * a altura visível posiciona a barra de vida e a caixa serve ao clique.
 */
function medir(s, img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;

  const linhas = Math.round(img.height / s.h);
  const caixaLinha = [];
  for (let l = 0; l < linhas; l++) {
    let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
    for (let y = 0; y < s.h; y++) {
      const base = ((l * s.h + y) * c.width) * 4;
      for (let x = 0; x < c.width; x++) {
        if (d[base + x * 4 + 3] < 128) continue;
        const cx = x % s.w;
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    caixaLinha.push(x1 < 0 ? null : { x0: x0 - s.ax, y0: y0 - s.ay, x1: x1 + 1 - s.ax, y1: y1 + 1 - s.ay });
  }

  const anims = {};
  for (const [nome, a] of Object.entries(s.anims)) {
    let caixa = null;
    for (const linha of Object.values(a.dirs)) {
      const b = caixaLinha[linha];
      if (!b) continue;
      caixa = caixa
        ? { x0: Math.min(caixa.x0, b.x0), y0: Math.min(caixa.y0, b.y0), x1: Math.max(caixa.x1, b.x1), y1: Math.max(caixa.y1, b.y1) }
        : { ...b };
    }
    anims[nome] = { ...a, caixa: caixa || { x0: 0, y0: 0, x1: 0, y1: 0 } };
  }
  return { ...s, anims, img };
}

/**
 * Desenha um quadro com a âncora (pé no chão) em (x, y), em pixels nativos.
 * `escala` inteira amplia sem borrar; `img` troca a folha (ex.: tingida).
 */
export function desenharQuadro(ctx, sp, anim, dir, quadro, x, y, escala = 1, img = sp.img) {
  const a = sp.anims[anim];
  const linha = a.dirs[dir] !== undefined ? a.dirs[dir] : (a.dirs.s || 0);
  ctx.drawImage(img, quadro * sp.w, linha * sp.h, sp.w, sp.h,
    Math.round(x) - sp.ax * escala, Math.round(y) - sp.ay * escala, sp.w * escala, sp.h * escala);
}

const tingidas = new Map();

/**
 * A folha recolorida para outra cor, mantendo a luz e a sombra de cada pixel.
 * É o tapa-buraco dos inimigos que ainda não têm sprite próprio.
 */
export function folhaTingida(sp, cor) {
  const chave = sp.arquivo + '|' + cor;
  let c = tingidas.get(chave);
  if (!c) {
    c = document.createElement('canvas');
    c.width = sp.img.width;
    c.height = sp.img.height;
    const g = c.getContext('2d');
    g.drawImage(sp.img, 0, 0);
    g.globalCompositeOperation = 'color';
    g.fillStyle = cor;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(sp.img, 0, 0);
    tingidas.set(chave, c);
  }
  return c;
}
