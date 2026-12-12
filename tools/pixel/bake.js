// -----------------------------------------------------------------------------
// Bastion Line — assa todas as receitas em folhas de sprites
//
// Roda no navegador (precisa de WebGL). tools/pixel/bake.html mostra o
// resultado; tools/pixel/exportar.mjs abre a mesma página num Chrome sem janela
// e grava os PNG e o atlas.json em sprites/pixel/.
//
// Os personagens passam por js/render3d/characters.js: mesmo arquivo, mesmo
// tingimento e mesmos nomes de clipe que o jogo 3D usa, para os dois visuais
// não divergirem.
// -----------------------------------------------------------------------------
import * as THREE from '../../vendor/three/three.module.min.js';
import { GLTFLoader } from '../../vendor/three/GLTFLoader.js';
import { preloadCharacters, characterReady, createCharacter } from '../../js/render3d/characters.js?v=siege-art-6';
import { criarEstudio, contornar, caixaUniao, recortar, pintar, GIRO, PPU } from './estudio.js';
import { PALETA } from './paleta.js';
import { gerarChao, LADO_LADRILHO } from './chao.js';
import { RECEITAS, PROJECAO } from './receitas.js';

const RAIZ = new URL('../../', import.meta.url);
const carregador = new GLTFLoader();

function esperar(ms) { return new Promise(r => setTimeout(r, ms)); }

async function personagemPronto(chave) {
  preloadCharacters([chave]);
  for (let i = 0; i < 600; i++) {
    if (characterReady(chave)) return;
    await esperar(50);
  }
  throw new Error('Personagem não carregou: ' + chave);
}

async function carregarGLB(caminho) {
  return (await carregador.loadAsync(new URL(caminho, RAIZ).href)).scene;
}

/** Natureza vem em centímetros, Z para cima e com deslocamento de catálogo: normaliza pela altura. */
async function natureza(receita) {
  const cena = await carregarGLB(receita.glb);
  cena.updateMatrixWorld(true);
  const raiz = cena.children[0];
  const variantes = raiz && !raiz.isMesh && raiz.children.length ? raiz.children : [raiz || cena];
  const variante = variantes[receita.variante || 0];
  const caixa = new THREE.Box3().setFromObject(variante);
  const centro = caixa.getCenter(new THREE.Vector3());
  const escala = receita.altura / Math.max(0.001, caixa.max.y - caixa.min.y);
  const copia = variante.clone(true);
  copia.matrixAutoUpdate = false;
  copia.matrix.copy(variante.matrixWorld);
  const suporte = new THREE.Group();
  suporte.scale.setScalar(escala);
  suporte.position.set(-centro.x * escala, -caixa.min.y * escala, -centro.z * escala);
  suporte.add(copia);
  return suporte;
}

function quadroDaCaixa(c) {
  return {
    w: Math.round((c.esq + c.dir) * PPU),
    h: Math.round((c.cima + c.baixo) * PPU),
    ax: Math.round(c.esq * PPU),
    ay: Math.round(c.cima * PPU)
  };
}

/** Renderiza as linhas (animação × direção) de uma receita: cada uma, uma lista de quadros. */
async function renderizarLinhas(receita, estudio, quadro) {
  const linhas = [];
  const projecao = receita.projecao || PROJECAO;
  const opcoes = { linhas: receita.linhas !== false };
  if (receita.tipo === 'personagem') {
    await personagemPronto(receita.personagem);
    for (const anim of receita.anims) {
      for (const dir of anim.dirs) {
        // Instância nova por linha: o clipe começa do zero, sem mistura com o anterior.
        const ch = createCharacter(receita.personagem, {
          height: receita.altura, tint: receita.tint, tintStrength: receita.tintStrength
        });
        if (!ch.has(anim.estado)) throw new Error(receita.chave + ': sem clipe para "' + anim.estado + '"');
        estudio.toonificar(ch.root);
        ch.root.rotation.y = GIRO[dir];
        ch.play(anim.estado, { fade: 0, once: !anim.laco });
        const dur = ch.duration(anim.estado);
        // Laço: quadros espaçados pelo ciclo inteiro (o último não repete o primeiro).
        // Uma vez só (morte): do início ao fim, terminando na pose final.
        const passo = anim.laco ? dur / anim.quadros : dur / Math.max(1, anim.quadros - 1);
        const quadros = [];
        for (let i = 0; i < anim.quadros; i++) {
          ch.update(i === 0 ? 0 : passo);
          quadros.push(estudio.renderizar(ch.root, quadro, projecao, opcoes));
        }
        ch.dispose();
        linhas.push({ anim, dir, quadros });
      }
    }
    return linhas;
  }

  let objeto;
  if (receita.tipo === 'glb') objeto = await carregarGLB(receita.glb);
  else if (receita.tipo === 'natureza') objeto = await natureza(receita);
  else if (receita.tipo === 'montagem') objeto = receita.montar();
  else throw new Error('Tipo de receita desconhecido: ' + receita.tipo);
  estudio.toonificar(objeto);
  if (receita.giro || receita.escala) {
    // Girar a peça mostra duas faces (uma na luz, outra na sombra) em vez de
    // uma fachada chapada: é o que dá volume a uma torre de base quadrada.
    const suporte = new THREE.Group();
    suporte.add(objeto);
    suporte.rotation.y = receita.giro || 0;
    suporte.scale.setScalar(receita.escala || 1);
    objeto = suporte;
  }
  const anim = { nome: 'parado', quadros: 1, fps: 1, laco: true, dirs: ['s'] };
  linhas.push({ anim, dir: 's', quadros: [estudio.renderizar(objeto, quadro, projecao, opcoes)] });
  return linhas;
}

/** Monta a folha: uma linha por animação × direção, um quadro por coluna. */
function montarFolha(receita, linhas, quadro) {
  let todos = linhas.flatMap(l => l.quadros);
  if (receita.contorno !== false) {
    linhas.forEach(l => { l.quadros = l.quadros.map(q => contornar(q, quadro.w, quadro.h)); });
    todos = linhas.flatMap(l => l.quadros);
  }
  let caixa = caixaUniao(todos, quadro.w, quadro.h);
  if (!caixa) throw new Error(receita.chave + ': nada foi desenhado (confira a caixa e a escala)');
  // Pedaço que emenda com o vizinho (muralha) não pode perder a largura de
  // uma célula: corta só em cima e embaixo, e a célula vai inteira.
  if (receita.emenda) {
    caixa = { x: quadro.ax - PPU / 2, y: caixa.y, w: PPU, h: caixa.h };
  }
  const w = caixa.w, h = caixa.h;
  const colunas = Math.max(...linhas.map(l => l.quadros.length));
  const canvas = document.createElement('canvas');
  canvas.width = colunas * w;
  canvas.height = linhas.length * h;
  const ctx = canvas.getContext('2d');
  const imagem = ctx.createImageData(canvas.width, canvas.height);
  const anims = {};
  linhas.forEach((l, linha) => {
    l.quadros.forEach((q, i) => pintar(imagem, recortar(q, quadro.w, caixa), w, h, i * w, linha * h));
    const a = anims[l.anim.nome] || (anims[l.anim.nome] = {
      quadros: l.anim.quadros, fps: l.anim.fps, laco: l.anim.laco, dirs: {}
    });
    a.dirs[l.dir] = linha;
  });
  ctx.putImageData(imagem, 0, 0);
  return {
    chave: receita.chave, arquivo: receita.arquivo, canvas,
    meta: { w, h, ax: quadro.ax - caixa.x, ay: quadro.ay - caixa.y, anims }
  };
}

/** Ladrilhos de chão: uma folha por tipo, uma variação por coluna. */
function folhasDeChao() {
  const T = LADO_LADRILHO;
  return Object.entries(gerarChao()).map(([nome, variantes]) => {
    const canvas = document.createElement('canvas');
    canvas.width = variantes.length * T;
    canvas.height = T;
    const ctx = canvas.getContext('2d');
    const imagem = ctx.createImageData(canvas.width, T);
    variantes.forEach((q, i) => pintar(imagem, q, T, T, i * T, 0));
    ctx.putImageData(imagem, 0, 0);
    return {
      chave: 'chao/' + nome, arquivo: 'chao/' + nome + '.png', canvas,
      meta: { w: T, h: T, ax: 0, ay: 0, anims: { v: { quadros: variantes.length, fps: 1, laco: true, dirs: { s: 0 } } } }
    };
  });
}

/**
 * Assa tudo. `aviso` recebe o progresso em texto. Devolve as folhas (com o
 * canvas de cada uma) e o atlas que o renderer 2D lê.
 */
export async function assarTudo(aviso = () => {}, { so } = {}) {
  const estudio = criarEstudio();
  const folhas = [];
  const receitas = so ? RECEITAS.filter(r => so.includes(r.chave)) : RECEITAS;
  for (const r of receitas) {
    aviso('Assando ' + r.chave + '…');
    const quadro = quadroDaCaixa(r.caixa);
    const linhas = await renderizarLinhas(r, estudio, quadro);
    folhas.push(montarFolha(r, linhas, quadro));
  }
  folhas.push(...folhasDeChao());
  estudio.dispose();
  const atlas = {
    versao: 1,
    ppu: PPU,
    projecao: PROJECAO,
    paleta: PALETA.map(c => c.hex),
    sprites: Object.fromEntries(folhas.map(f => [f.chave, Object.assign({ arquivo: f.arquivo }, f.meta)]))
  };
  aviso('Pronto: ' + folhas.length + ' folhas.');
  return { folhas, atlas };
}
