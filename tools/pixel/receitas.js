// -----------------------------------------------------------------------------
// Bastion Line — receitas de sprites em pixel art
//
// Cada receita diz o que assar, em que tamanho (em células) e com quais
// animações. Acrescentar uma torre, um inimigo ou uma árvore é uma linha aqui
// e uma nova exportação (node tools/pixel/exportar.mjs).
//
// `caixa` é a área renderizada em volta do pé do modelo, em células (esquerda,
// direita, acima e abaixo da origem); o excesso transparente é cortado depois.
// -----------------------------------------------------------------------------
import * as THREE from '../../vendor/three/three.module.min.js';
import { ENEMY_CAST, MINION_CAST, builderCast } from '../../js/render3d/characters.js?v=siege-art-6';
import { TOWER_BRANCHES, towerModelKey } from '../../js/render3d/towerModels.js';

/**
 * Projeção do visual pixel (ver matrizProjecao em estudio.js): a altura sobe
 * ky células na tela por célula de altura, recuando kx para a esquerda; a
 * profundidade do chão encolhe para a. Torres e cenário usam a = 1, para o pé
 * casar com a grade. Inclinar para o lado (kx > 0) foi testado e descartado: a
 * figura em pé parece estar caindo.
 */
export const PROJECAO = { kx: 0, ky: 1, a: 1 };

// Personagens: o topo encolhe e a frente aparece, como nos RPGs de visão de
// cima. Com a = 1 o Mestre de Obras virava um tampo de cabelo visto do alto.
const PROJECAO_PERSONAGEM = { kx: 0, ky: 1, a: 0.55 };

// Torres giradas 45°: de frente, uma torre de base quadrada vira uma fachada
// chapada (parecia um armário); na diagonal, mostra uma face na luz e outra na
// sombra. Giradas, a base vira um losango mais largo que a casa: a escala 0,8
// devolve a largura a ~1 célula, para torres vizinhas não se atropelarem.
const TORRE = {
  caixa: { esq: 1.6, dir: 1.6, cima: 3.4, baixo: 1.0 },
  giro: Math.PI / 4, escala: 0.8,
  projecao: { kx: 0, ky: 1, a: 0.75 }
};

// Árvores e moitas com o mesmo achatamento das torres: copa vista de lado, não de cima.
const PROJECAO_NATUREZA = { kx: 0, ky: 1, a: 0.75 };

const DIRS = ['s', 'e', 'n', 'w'];

const CAIXA_PERSONAGEM = { esq: 1.6, dir: 1.6, cima: 2.6, baixo: 1.4 };
const CAIXA_ARVORE = { esq: 2.6, dir: 1.8, cima: 3.8, baixo: 1.0 };
const CAIXA_MIUDA = { esq: 1.4, dir: 1.2, cima: 1.6, baixo: 0.8 };

// Altura dos personagens em células. O goblin repete a conta do 3D (altura do
// elenco × UNIT_SCALE × escala pelo raio); o Mestre de Obras fica menor que no
// 3D, onde ele é exagerado para ser lido de longe: aqui uma figura de ~1 casa
// já se destaca, como nos RPGs de visão de cima.
const UNIT_SCALE = 1.2;
const escalaPeloRaio = r => Math.max(0.74, (r / 54) / 0.22);
const ALTURA_GOBLIN = 0.78 * UNIT_SCALE * escalaPeloRaio(11);
const ALTURA_CONSTRUTOR = 1.1;

// Raio de cada inimigo (ENEMY_BASE[].r no index.html): o 3D escala o modelo por
// ele, e o pixel repete a conta para cada criatura ter o tamanho que tem lá.
// O teste do visual pixel confere estes números contra o jogo.
export const RAIO_INIMIGO = {
  grunt: 11, raider: 9, wolf: 10, brute: 14, orc: 14, reaver: 15, troll: 15, golem: 16,
  shaman: 12, assassin: 11, swarmling: 7, harpy: 10, warlord: 19, boss: 20, deathking: 20
};

/** Caixa de render que acompanha o tamanho da criatura (o excesso é cortado). */
function caixaPara(altura) {
  const k = Math.max(1, altura / ALTURA_GOBLIN);
  const c = CAIXA_PERSONAGEM;
  return { esq: c.esq * k, dir: c.dir * k, cima: c.cima * k, baixo: c.baixo * Math.min(k, 1.6) };
}

/** Um inimigo: o modelo, a cor e o tamanho do elenco 3D (ENEMY_CAST). */
function receitaInimigo(tipo) {
  const elenco = ENEMY_CAST[tipo];
  const altura = elenco.height * UNIT_SCALE * escalaPeloRaio(RAIO_INIMIGO[tipo]);
  return {
    chave: 'inimigo/' + tipo, arquivo: 'inimigos/' + tipo + '.png', tipo: 'personagem',
    personagem: elenco.key, tint: elenco.tint, tintStrength: elenco.tintStrength,
    altura, caixa: caixaPara(altura), projecao: PROJECAO_PERSONAGEM,
    anims: [
      { nome: 'walk', estado: elenco.run ? 'run' : 'walk', quadros: 6, fps: elenco.run ? 11 : 9, laco: true, dirs: DIRS },
      { nome: 'attack', estado: 'attack', quadros: 6, fps: 10, laco: true, dirs: DIRS },
      { nome: 'death', estado: 'death', quadros: 6, fps: 9, laco: false, dirs: DIRS }
    ]
  };
}

/** O Mestre de Obras de cada vocação (builderCast), com o ataque de cada uma. */
function receitaVocacao(ramo) {
  const forma = builderCast(2, ramo);
  return {
    chave: 'construtor/' + ramo, arquivo: 'construtor/' + ramo + '.png', tipo: 'personagem',
    personagem: forma.key, tint: forma.tint, tintStrength: forma.tintStrength,
    altura: ALTURA_CONSTRUTOR, caixa: CAIXA_PERSONAGEM, projecao: PROJECAO_PERSONAGEM,
    anims: [
      { nome: 'idle', estado: 'idle', quadros: 4, fps: 4, laco: true, dirs: DIRS },
      { nome: 'walk', estado: 'walk', quadros: 6, fps: 10, laco: true, dirs: DIRS },
      { nome: 'attack', estado: forma.attack, quadros: 6, fps: 10, laco: true, dirs: DIRS },
      { nome: 'build', estado: 'build', quadros: 6, fps: 10, laco: true, dirs: DIRS }
    ]
  };
}

// As formas evoluídas são mais altas que a base: a caixa delas sobe mais.
const TORRE_EVOLUIDA = { ...TORRE, caixa: { ...TORRE.caixa, esq: 1.8, dir: 1.8, cima: 4.4 } };

/** Todas as formas de torre: base (nível 1) e 2 ramos × níveis 2 a 5. */
function receitasTorres() {
  const lista = [];
  for (const [tipo, ramos] of Object.entries(TOWER_BRANCHES)) {
    for (const [nivel, ramo] of [[1, null], ...ramos.flatMap(r => [2, 3, 4, 5].map(n => [n, r]))]) {
      const nome = towerModelKey(tipo, nivel, ramo);
      lista.push({
        chave: 'torre/' + nome, arquivo: 'torres/' + nome + '.png', tipo: 'glb',
        glb: 'assets/towers/detailed/' + nome + '.glb', ...(nivel === 1 ? TORRE : TORRE_EVOLUIDA)
      });
    }
  }
  return lista;
}

export const RECEITAS = [
  // ---- personagens ----------------------------------------------------------
  ...Object.keys(ENEMY_CAST).map(receitaInimigo),
  {
    chave: 'lacaio/esqueleto', arquivo: 'lacaio/esqueleto.png', tipo: 'personagem',
    personagem: MINION_CAST.key, altura: MINION_CAST.height * UNIT_SCALE * escalaPeloRaio(11),
    caixa: CAIXA_PERSONAGEM, projecao: PROJECAO_PERSONAGEM,
    anims: [
      { nome: 'walk', estado: 'walk', quadros: 6, fps: 9, laco: true, dirs: DIRS },
      { nome: 'attack', estado: 'attack', quadros: 6, fps: 10, laco: true, dirs: DIRS }
    ]
  },
  {
    chave: 'construtor/peao', arquivo: 'construtor/peao.png', tipo: 'personagem',
    personagem: 'barbarian', altura: ALTURA_CONSTRUTOR, caixa: CAIXA_PERSONAGEM, projecao: PROJECAO_PERSONAGEM,
    anims: [
      { nome: 'idle', estado: 'idle', quadros: 4, fps: 4, laco: true, dirs: DIRS },
      { nome: 'walk', estado: 'walk', quadros: 6, fps: 10, laco: true, dirs: DIRS },
      { nome: 'attack', estado: 'attack', quadros: 6, fps: 10, laco: true, dirs: DIRS },
      { nome: 'build', estado: 'build', quadros: 6, fps: 10, laco: true, dirs: DIRS }
    ]
  },
  ...['cavaleiro', 'paladino', 'feiticeiro', 'naturalista'].map(receitaVocacao),

  // ---- torres (1 célula = 1 unidade): as 72 formas dos modelos 3D -------------
  ...receitasTorres(),

  // ---- natureza (Quaternius, CC0), normalizada pela altura ------------------
  // Ficaram de fora: Bush_A (outonal, vira uma mancha vermelha), a segunda
  // moita de Bushes (bolha lisa), Grass (some na grama) e Stump_Moss (borrão).
  { chave: 'natureza/Pine_A', arquivo: 'natureza/Pine_A.png', tipo: 'natureza', glb: 'assets/nature/Pine_A.glb', projecao: PROJECAO_NATUREZA, altura: 2.4, caixa: CAIXA_ARVORE },
  { chave: 'natureza/Pine_C', arquivo: 'natureza/Pine_C.png', tipo: 'natureza', glb: 'assets/nature/Pine_C.glb', projecao: PROJECAO_NATUREZA, altura: 2.0, caixa: CAIXA_ARVORE },
  { chave: 'natureza/Tree_A', arquivo: 'natureza/Tree_A.png', tipo: 'natureza', glb: 'assets/nature/Tree_A.glb', projecao: PROJECAO_NATUREZA, altura: 2.2, caixa: CAIXA_ARVORE },
  { chave: 'natureza/Pine_B', arquivo: 'natureza/Pine_B.png', tipo: 'natureza', glb: 'assets/nature/Pine_B.glb', projecao: PROJECAO_NATUREZA, altura: 2.2, caixa: CAIXA_ARVORE },
  { chave: 'natureza/Bushes_0', arquivo: 'natureza/Bushes_0.png', tipo: 'natureza', glb: 'assets/nature/Bushes.glb', variante: 0, projecao: PROJECAO_NATUREZA, altura: 0.6, caixa: CAIXA_MIUDA },
  { chave: 'natureza/Bush_Flowers', arquivo: 'natureza/Bush_Flowers.png', tipo: 'natureza', glb: 'assets/nature/Bush_Flowers.glb', projecao: PROJECAO_NATUREZA, altura: 0.6, caixa: CAIXA_MIUDA },
  { chave: 'natureza/Flowers', arquivo: 'natureza/Flowers.png', tipo: 'natureza', glb: 'assets/nature/Flowers.glb', projecao: PROJECAO_NATUREZA, altura: 0.3, caixa: CAIXA_MIUDA },
  { chave: 'natureza/Mushroom', arquivo: 'natureza/Mushroom.png', tipo: 'natureza', glb: 'assets/nature/Mushroom.glb', projecao: PROJECAO_NATUREZA, altura: 0.25, caixa: CAIXA_MIUDA },
  { chave: 'natureza/Dead_Tree', arquivo: 'natureza/Dead_Tree.png', tipo: 'natureza', glb: 'assets/nature/Dead_Tree.glb', projecao: PROJECAO_NATUREZA, altura: 1.8, caixa: CAIXA_ARVORE },
  { chave: 'natureza/Rock_A', arquivo: 'natureza/Rock_A.png', tipo: 'natureza', glb: 'assets/nature/Rock_A.glb', projecao: PROJECAO_NATUREZA, altura: 0.5, caixa: CAIXA_MIUDA },

  // ---- cenário montado com peças simples ------------------------------------
  // A muralha se repete lado a lado pela largura da tela: sem contorno, para as
  // emendas entre um pedaço e outro não virarem riscos pretos.
  {
    chave: 'cenario/muralha', arquivo: 'cenario/muralha.png', tipo: 'montagem',
    montar: muralha, caixa: { esq: 1.2, dir: 0.7, cima: 1.8, baixo: 0.6 }, contorno: false, emenda: true
  },
  {
    chave: 'cenario/portao', arquivo: 'cenario/portao.png', tipo: 'montagem',
    montar: portao, caixa: { esq: 2.8, dir: 2.0, cima: 3.0, baixo: 0.9 }
  },
  {
    chave: 'cenario/portal', arquivo: 'cenario/portal.png', tipo: 'montagem',
    montar: portal, caixa: { esq: 2.4, dir: 1.8, cima: 3.0, baixo: 0.9 }
  }
];

// -----------------------------------------------------------------------------
// Peças de cenário
// -----------------------------------------------------------------------------
const PEDRAS = [0x8d8f86, 0x7d8079, 0x9c9a8e];

function caixa(w, h, d, cor, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: cor }));
  m.position.set(x, y + h / 2, z);
  return m;
}

/** Fiadas de blocos de pedra com rejunte: o padrão se repete a cada célula. */
function blocos(g, x0, x1, y0, y1, z, profundidade, semente) {
  const fiada = 0.2;
  let s = semente;
  const sorteio = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  g.add(caixa(x1 - x0, y1 - y0, profundidade - 0.04, 0x4b4f4c, (x0 + x1) / 2, y0, z));
  for (let y = y0, linha = 0; y < y1 - 0.01; y += fiada, linha++) {
    const alto = Math.min(fiada, y1 - y);
    const passo = 0.5, desloc = linha % 2 ? 0.25 : 0;
    for (let x = x0 - desloc; x < x1 - 0.01; x += passo) {
      const a = Math.max(x, x0), b = Math.min(x + passo, x1);
      if (b - a < 0.05) continue;
      g.add(caixa(b - a - 0.035, alto - 0.035, profundidade, PEDRAS[Math.floor(sorteio() * PEDRAS.length)], (a + b) / 2, y + 0.0175, z));
    }
  }
}

/** Um pedaço de muralha de uma célula, com duas ameias. Emenda com o vizinho. */
function muralha() {
  const g = new THREE.Group();
  blocos(g, -0.5, 0.5, 0, 0.8, 0, 0.5, 7);
  g.add(caixa(1, 0.06, 0.52, 0x6f726b, 0, 0.8, 0));            // passadiço
  for (const x of [-0.25, 0.25]) g.add(caixa(0.25, 0.22, 0.2, PEDRAS[0], x, 0.86, 0.15));
  return g;
}

/** Portão do bastião: duas torres quadradas e o arco com a porta de madeira. */
function portao() {
  const g = new THREE.Group();
  for (const lado of [-1, 1]) {
    const x = lado * 1.05;
    blocos(g, x - 0.45, x + 0.45, 0, 1.4, 0.1, 0.8, lado > 0 ? 3 : 5);
    g.add(caixa(0.96, 0.08, 0.86, 0x6f726b, x, 1.4, 0.1));
    for (const dx of [-0.32, 0, 0.32]) g.add(caixa(0.2, 0.22, 0.2, PEDRAS[2], x + dx, 1.48, 0.43));
    // Estandarte vermelho pendurado na frente da torre.
    g.add(caixa(0.34, 0.6, 0.03, 0xa8322a, x, 0.62, 0.52));
    g.add(caixa(0.12, 0.12, 0.035, 0xd8b04c, x, 0.88, 0.53));
  }
  blocos(g, -0.6, 0.6, 0.75, 1.15, 0, 0.6, 11);
  g.add(caixa(1.2, 0.06, 0.62, 0x6f726b, 0, 1.15, 0));
  for (const dx of [-0.4, 0, 0.4]) g.add(caixa(0.2, 0.2, 0.2, PEDRAS[1], dx, 1.21, 0.2));
  // Vão do portão com a porta de tábuas.
  g.add(caixa(1.2, 0.75, 0.3, 0x2c2a2b, 0, 0, -0.1));
  g.add(caixa(0.9, 0.72, 0.06, 0x6b4428, 0, 0, 0.05));
  for (const dx of [-0.3, -0.1, 0.1, 0.3]) g.add(caixa(0.025, 0.7, 0.07, 0x3d2718, dx, 0.01, 0.06));
  g.add(caixa(0.9, 0.06, 0.08, 0x3a3d40, 0, 0.5, 0.07));
  g.add(caixa(0.9, 0.06, 0.08, 0x3a3d40, 0, 0.18, 0.07));
  return g;
}

/** Textura do vórtice: braços em espiral, escuros na borda e claros no miolo. */
function texturaVortice() {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  const escuro = [42, 18, 70], claro = [236, 200, 255];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const dx = (i - n / 2 + 0.5) / (n / 2), dy = (j - n / 2 + 0.5) / (n / 2);
      const r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
      const braco = 0.5 + 0.5 * Math.sin(ang * 3 + r * 9);
      const t = Math.max(0, Math.min(1, (1 - r) * 0.9 + braco * 0.45 - 0.15));
      const k = (j * n + i) * 4;
      for (let q = 0; q < 3; q++) img.data[k + q] = Math.round(escuro[q] + (claro[q] - escuro[q]) * t);
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Portal dos invasores: arco de pedra em ruína com o vórtice roxo no vão. */
function portal() {
  const g = new THREE.Group();
  const R = 0.72, base = 0.95;
  for (const lado of [-1, 1]) {
    blocos(g, lado * R - 0.17, lado * R + 0.17, 0, base, 0, 0.38, lado > 0 ? 17 : 19);
    g.add(caixa(0.46, 0.12, 0.48, 0x6f726b, lado * R, 0, 0));
  }
  // Aduelas em semicírculo; falta uma do lado direito (o arco está em ruína).
  const nAduelas = 7;
  for (let i = 0; i < nAduelas; i++) {
    if (i === 5) continue;
    const ang = Math.PI * (i + 0.5) / nAduelas;
    const pedra = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.38),
      new THREE.MeshStandardMaterial({ color: PEDRAS[i % PEDRAS.length] }));
    pedra.position.set(-Math.cos(ang) * R, base + Math.sin(ang) * R, 0);
    pedra.rotation.z = ang - Math.PI / 2;
    g.add(pedra);
  }
  g.add(caixa(0.26, 0.2, 0.3, PEDRAS[0], 0.62, 0, 0.42));         // a aduela caída
  g.add(caixa(0.18, 0.14, 0.2, PEDRAS[2], -0.4, 0, 0.5));
  const vortice = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 40),
    new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: texturaVortice() })
  );
  vortice.scale.set(1.1, 1.75, 1);
  vortice.position.set(0, base * 0.98, 0);
  g.add(vortice);
  return g;
}
