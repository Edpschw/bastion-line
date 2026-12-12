#!/usr/bin/env node
// -----------------------------------------------------------------------------
// Bastion Line — exporta os sprites em pixel art para sprites/pixel/
//
//   node tools/pixel/exportar.mjs            assa tudo e grava PNG + atlas.json
//   node tools/pixel/exportar.mjs --previa D também grava em D uma prancha
//                                            ampliada (4×) de cada folha
//
// Sobe um servidor estático só em 127.0.0.1, abre tools/pixel/bake.html num
// Chrome sem janela (perfil temporário, WebGL por software) e recebe da página,
// por POST, os PNG já prontos. Não usa dependências: só Node e o Chrome
// instalado (ou o executável indicado em CHROME=...).
//
// Cada PNG entra no atlas com o hash do conteúdo, que o renderer 2D põe na
// query string: quem já jogou recebe a arte nova sem cache velho.
// -----------------------------------------------------------------------------
import http from 'node:http';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESTINO = path.join(RAIZ, 'sprites', 'pixel');
const PRAZO_MS = 180000;
const CHROMES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/opt/pw-browsers/chromium'
].filter(Boolean);

const args = process.argv.slice(2);
const iPrevia = args.indexOf('--previa');
const DIR_PREVIA = iPrevia >= 0 ? path.resolve(args[iPrevia + 1] || '.') : null;

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.css': 'text/css', '.woff2': 'font/woff2', '.bin': 'application/octet-stream'
};

/** Caminho de arquivo de sprite aceito: só subpastas e nomes simples, sempre .png. */
function arquivoValido(rel) {
  return typeof rel === 'string' && /^[a-z0-9_]+(\/[A-Za-z0-9_]+)*\.png$/.test(rel) && !rel.includes('..');
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    req.on('data', p => partes.push(p));
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    req.on('error', reject);
  });
}

async function gravar(resultado) {
  const { atlas, arquivos } = resultado;
  await fs.mkdir(DESTINO, { recursive: true });
  const novos = new Set();
  for (const a of arquivos) {
    if (!arquivoValido(a.arquivo)) throw new Error('Caminho de sprite recusado: ' + a.arquivo);
    const png = Buffer.from(a.png.replace(/^data:image\/png;base64,/, ''), 'base64');
    const alvo = path.join(DESTINO, a.arquivo);
    await fs.mkdir(path.dirname(alvo), { recursive: true });
    await fs.writeFile(alvo, png);
    novos.add(path.normalize(a.arquivo));
    const hash = crypto.createHash('sha1').update(png).digest('hex').slice(0, 10);
    for (const s of Object.values(atlas.sprites)) if (s.arquivo === a.arquivo) s.v = hash;
  }
  await fs.writeFile(path.join(DESTINO, 'atlas.json'), JSON.stringify(atlas, null, 1) + '\n');
  // PNG de receitas que saíram da lista não ficam esquecidos na pasta.
  const removidos = [];
  async function varrer(dir) {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { await varrer(p); continue; }
      const rel = path.relative(DESTINO, p);
      if (rel.endsWith('.png') && !novos.has(path.normalize(rel))) { await fs.unlink(p); removidos.push(rel); }
    }
  }
  await varrer(DESTINO);
  return { gravados: arquivos.length, removidos };
}

async function gravarPrevia(previas) {
  await fs.mkdir(DIR_PREVIA, { recursive: true });
  for (const p of previas) {
    const nome = p.chave.replace(/[^A-Za-z0-9_]+/g, '-') + '.png';
    await fs.writeFile(path.join(DIR_PREVIA, nome), Buffer.from(p.png.replace(/^data:image\/png;base64,/, ''), 'base64'));
  }
}

function servidor(aoTerminar) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'POST' && url.pathname === '/__pixel/resultado') {
        const resultado = JSON.parse(await lerCorpo(req));
        const info = await gravar(resultado);
        if (DIR_PREVIA && resultado.previas) await gravarPrevia(resultado.previas);
        res.writeHead(200).end('ok');
        aoTerminar(null, info);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/__pixel/erro') {
        const msg = await lerCorpo(req);
        res.writeHead(200).end('ok');
        aoTerminar(new Error('A página falhou:\n' + msg));
        return;
      }
      if (req.method !== 'GET') { res.writeHead(405).end(); return; }
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const alvo = path.resolve(RAIZ, rel);
      if (alvo !== RAIZ && !alvo.startsWith(RAIZ + path.sep)) { res.writeHead(403).end(); return; }
      const dados = await fs.readFile(alvo);
      res.writeHead(200, {
        'Content-Type': TIPOS[path.extname(alvo).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      res.end(dados);
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') { res.writeHead(404).end(); return; }
      res.writeHead(500).end(String(err));
      if (req.method === 'POST') aoTerminar(err);
    }
  });
}

async function main() {
  const chrome = CHROMES.find(c => fss.existsSync(c));
  if (!chrome) throw new Error('Chrome não encontrado. Indique o executável em CHROME=/caminho/do/chrome');

  let terminar;
  const fim = new Promise((resolve, reject) => {
    terminar = (err, info) => (err ? reject(err) : resolve(info));
  });
  const srv = servidor((err, info) => terminar(err, info));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const porta = srv.address().port;
  const perfil = await fs.mkdtemp(path.join(os.tmpdir(), 'bastion-pixel-'));
  const url = `http://127.0.0.1:${porta}/tools/pixel/bake.html?exportar=1${DIR_PREVIA ? '&previa=1' : ''}`;

  const proc = spawn(chrome, [
    '--headless=new',
    '--user-data-dir=' + perfil,
    '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
    // WebGL por software: o mesmo resultado em qualquer máquina, com ou sem GPU.
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    url
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', d => { stderr += d; });
  proc.on('exit', code => terminar(new Error('O Chrome fechou antes de terminar (código ' + code + ').\n' + stderr.slice(-2000))));

  const prazo = setTimeout(() => terminar(new Error('Tempo esgotado esperando a página assar os sprites.')), PRAZO_MS);
  try {
    const info = await fim;
    console.log(`Sprites gravados em ${path.relative(process.cwd(), DESTINO) || '.'}: ${info.gravados} folhas.`);
    if (info.removidos.length) console.log('Removidos (receita saiu da lista): ' + info.removidos.join(', '));
    if (DIR_PREVIA) console.log('Pranchas ampliadas em ' + DIR_PREVIA);
  } finally {
    clearTimeout(prazo);
    proc.removeAllListeners('exit');
    proc.kill();
    srv.close();
    await fs.rm(perfil, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch(err => { console.error(err.message || err); process.exit(1); });
