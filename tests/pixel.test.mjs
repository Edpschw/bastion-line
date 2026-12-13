// Visual pixel (protótipo, ?visual=pixel): paleta, projeção e coerência entre
// as receitas, o atlas exportado em sprites/pixel/ e o que js/render2d/ pede.
// Não renderiza nada: assar precisa de WebGL (node tools/pixel/exportar.mjs).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as THREE from '../vendor/three/three.module.min.js';
import { PALETA, CONTORNO, criarQuantizador, rgbParaOklab } from '../tools/pixel/paleta.js';
import { matrizProjecao, projetarPonto, PPU } from '../tools/pixel/estudio.js';
import { RECEITAS, RAIO_INIMIGO } from '../tools/pixel/receitas.js';
import { TOWER_BRANCHES, towerModelKey } from '../js/render3d/towerModels.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = arquivo => fs.readFile(path.join(root, arquivo), 'utf8');

// ---- paleta -----------------------------------------------------------------
assert.equal(PALETA.length, 72);
assert.equal(new Set(PALETA.map(c => c.hex)).size, PALETA.length, 'cores repetidas na paleta');
const quantizar = criarQuantizador(PALETA);
PALETA.forEach((c, i) => assert.equal(quantizar(c.rgb[0], c.rgb[1], c.rgb[2]), i, 'a cor não volta para si: ' + c.hex));
const luz = c => rgbParaOklab(c.rgb[0], c.rgb[1], c.rgb[2])[0];
assert.ok(PALETA.every((c, i) => i === CONTORNO || luz(c) > luz(PALETA[CONTORNO]) - 0.02), 'o contorno deve ser das cores mais escuras');

// ---- projeção -----------------------------------------------------------------
// A câmera de estudio.js (do alto, com o norte para cima) mais matrizProjecao
// tem de dar exatamente a conta documentada em projetarPonto.
const camera = new THREE.OrthographicCamera();
camera.position.set(0, 50, 0);
camera.up.set(0, 0, -1);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
for (const projecao of [{ kx: 0, ky: 1, a: 1 }, { kx: 0, ky: 1, a: 0.55 }, { kx: 0.5, ky: 0.8, a: 0.75 }]) {
  const m = matrizProjecao(projecao).multiply(camera.matrixWorldInverse);
  for (const [x, y, z] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, 1.7, -0.4]]) {
    const v = new THREE.Vector4(x, y, z, 1).applyMatrix4(m);
    const p = projetarPonto(x, y, z, projecao, 0, 0);
    assert.ok(Math.abs(v.x * PPU - p.px) < 1e-6 && Math.abs(-v.y * PPU - p.py) < 1e-6,
      `projeção ${JSON.stringify(projecao)} diverge em (${x}, ${y}, ${z})`);
  }
}
// O chão de torres e cenário não distorce: uma casa é um quadrado de PPU pixels.
const chao = projetarPonto(1, 0, 1, { kx: 0, ky: 1, a: 1 }, 0, 0);
assert.deepEqual([chao.px, chao.py], [PPU, PPU]);

// ---- atlas ----------------------------------------------------------------------
const atlas = JSON.parse(await ler('sprites/pixel/atlas.json'));
assert.equal(atlas.ppu, PPU);
for (const r of RECEITAS) {
  assert.ok(atlas.sprites[r.chave], 'receita sem sprite: ' + r.chave + ' (rode node tools/pixel/exportar.mjs)');
}

/** Largura e altura direto do cabeçalho IHDR do PNG. */
function dimensoes(png) {
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

const referenciados = new Set();
for (const [chave, s] of Object.entries(atlas.sprites)) {
  const png = await fs.readFile(path.join(root, 'sprites/pixel', s.arquivo));
  referenciados.add(s.arquivo);
  const anims = Object.values(s.anims);
  const colunas = Math.max(...anims.map(a => a.quadros));
  const linhas = Math.max(...anims.flatMap(a => Object.values(a.dirs))) + 1;
  assert.deepEqual(dimensoes(png), [colunas * s.w, linhas * s.h], 'folha com tamanho errado: ' + chave);
  assert.equal(s.v, crypto.createHash('sha1').update(png).digest('hex').slice(0, 10), 'hash desatualizado: ' + chave);
  for (const a of anims) assert.ok(a.quadros >= 1 && a.fps > 0, 'animação vazia em ' + chave);
}
async function pngs(pasta) {
  const saida = [];
  for (const e of await fs.readdir(path.join(root, 'sprites/pixel', pasta), { withFileTypes: true })) {
    const rel = pasta ? pasta + '/' + e.name : e.name;
    if (e.isDirectory()) saida.push(...await pngs(rel));
    else if (e.name.endsWith('.png')) saida.push(rel);
  }
  return saida;
}
for (const arquivo of await pngs('')) assert.ok(referenciados.has(arquivo), 'PNG órfão em sprites/pixel: ' + arquivo);

// ---- o que o renderer 2D pede -------------------------------------------------------
const DIRS = ['e', 'n', 's', 'w'];
function exigir(chave, anims, dirs = ['s']) {
  const s = atlas.sprites[chave];
  assert.ok(s, 'falta o sprite ' + chave);
  for (const nome of anims) {
    assert.ok(s.anims[nome], `${chave} sem a animação ${nome}`);
    assert.deepEqual(Object.keys(s.anims[nome].dirs).sort(), dirs, `${chave}/${nome}: direções erradas`);
  }
  return s;
}
for (const tipo of ['grama', 'mata', 'campo', 'terra', 'lajota']) {
  const s = exigir('chao/' + tipo, ['v']);
  assert.deepEqual([s.w, s.h, s.ax, s.ay], [32, 32, 0, 0], 'ladrilho fora do padrão: ' + tipo);
}
for (const peca of ['portal', 'portao', 'muralha']) exigir('cenario/' + peca, ['parado']);
assert.equal(atlas.sprites['cenario/muralha'].w, 32, 'a muralha se repete a cada casa: precisa de 32 px de largura');
exigir('inimigo/grunt', ['walk', 'attack', 'death'], DIRS);
assert.equal(atlas.sprites['inimigo/grunt'].anims.death.laco, false);
exigir('construtor/peao', ['idle', 'walk', 'attack', 'build'], DIRS);

const html = await ler('index.html');
const dados = vm.createContext({});
vm.runInContext(html.slice(html.indexOf('var UNIT_BASE='), html.indexOf('var ENEMY_BASE=')), dados);
// Toda forma de torre (base e 2 ramos × níveis 2 a 5) tem sprite próprio.
for (const tipo of Object.keys(dados.UNIT_BASE).filter(t => t !== 'builder')) {
  exigir('torre/' + towerModelKey(tipo, 1), ['parado']);
  for (const ramo of TOWER_BRANCHES[tipo]) {
    assert.ok(dados.BRANCHES[tipo][ramo], `ramo ${ramo} de ${tipo} não existe no jogo`);
    for (let nivel = 2; nivel <= 5; nivel++) exigir('torre/' + towerModelKey(tipo, nivel, ramo), ['parado']);
  }
}
// Todo inimigo do jogo tem sprite próprio, no tamanho do raio que o jogo usa.
vm.runInContext(html.slice(html.indexOf('var ENEMY_BASE='), html.indexOf('};', html.indexOf('var ENEMY_BASE=')) + 2), dados);
for (const [tipo, base] of Object.entries(dados.ENEMY_BASE)) {
  exigir('inimigo/' + tipo, ['walk', 'attack', 'death'], DIRS);
  assert.equal(RAIO_INIMIGO[tipo], base.r, `raio de ${tipo} no visual pixel difere do jogo`);
}
exigir('lacaio/esqueleto', ['walk', 'attack'], DIRS);
for (const ramo of Object.keys(dados.BRANCHES.builder)) {
  exigir('construtor/' + ramo, ['idle', 'walk', 'attack', 'build'], DIRS);
}
const cenario = await ler('js/render2d/cenario.js');
for (const [chave] of cenario.matchAll(/natureza\/[A-Za-z0-9_]+/g)) exigir(chave, ['parado']);

// ---- cache do navegador ---------------------------------------------------------------
// O carregador do index.html e os imports internos do renderer 2D usam a mesma
// versão: ao editar qualquer arquivo de js/render2d/, suba-a em todos.
const versao = html.match(/js\/render2d\/index\.js\?v=([\w-]+)/);
assert.ok(versao, 'index.html não carrega js/render2d/index.js?v=...');
const indice = await ler('js/render2d/index.js');
const internos = [...indice.matchAll(/from '\.\/[\w]+\.js\?v=([\w-]+)'/g)].map(m => m[1]);
assert.ok(internos.length >= 2);
assert.ok(internos.every(v => v === versao[1]), `versões divergentes: index.html usa ${versao[1]}, imports usam ${internos.join(', ')}`);

console.log(`Visual pixel: paleta de ${PALETA.length} cores, projeção, ${Object.keys(atlas.sprites).length} folhas e versão ${versao[1]} OK`);
