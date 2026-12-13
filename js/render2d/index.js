// Renderer em pixel art (protótipo), ligado por ?visual=pixel no endereço.
// Tem a mesma interface do renderer 3D (mount, render, resize,
// screenToLogical, dispose) e, como ele, só lê o estado do jogo: nenhuma regra
// mora aqui. Os sprites saem dos próprios modelos 3D pelo pipeline de
// tools/pixel/ e ficam em sprites/pixel/.
//
// A arte é desenhada numa tela nativa de 32 px por casa e ampliada por um
// fator inteiro, sem suavização: todo pixel da arte vira um quadrado igual.

import { carregarAtlas, desenharQuadro, folhaTingida } from './atlas.js?v=pixel-4';
import { montarCenario } from './cenario.js?v=pixel-4';

const L = 32;                       // pixels nativos por casa
const VOO = 1.15;                   // altura de voo, em casas (a mesma do 3D)
const MARGEM_H = 16, MARGEM_V = 24; // folga mínima em volta do tabuleiro
const CONTORNO = '#17121d';
const DICA = 'clique numa casa ou 1–8: construir · setas: andar com o Mestre de Obras · visual pixel em teste: tire ?visual=pixel do endereço para voltar ao 3D';

function hash01(n) {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 2654435761);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const limitar = (v, a, b) => Math.max(a, Math.min(b, v));

/** Direção de 4 lados com histerese: só troca de eixo quando o outro domina com folga. */
function direcaoDe(dx, dy, atual) {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax + ay < 1e-6) return atual;
  const eraHorizontal = atual === 'e' || atual === 'w';
  const horizontal = eraHorizontal ? ax * 1.3 >= ay : ax > ay * 1.3;
  return horizontal ? (dx >= 0 ? 'e' : 'w') : (dy >= 0 ? 's' : 'n');
}

// ---------------------------------------------------------------------------
// Primitivas em pixels inteiros (nada de antisserrilhado na tela nativa)
// ---------------------------------------------------------------------------
function pixel(g, x, y) { g.fillRect(Math.round(x), Math.round(y), 1, 1); }

function linhaPixel(g, x0, y0, x1, y1) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let n = 0; n < 2000; n++) {
    g.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/** Contorno de círculo pelo ponto médio; `tracejado` pula trechos de 4 pixels. */
function circuloPixel(g, cx, cy, r, tracejado) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
  let x = r, y = 0, err = 1 - r, passo = 0;
  while (x >= y) {
    if (!tracejado || ((passo >> 2) & 1) === 0) {
      g.fillRect(cx + x, cy + y, 1, 1); g.fillRect(cx + y, cy + x, 1, 1);
      g.fillRect(cx - y, cy + x, 1, 1); g.fillRect(cx - x, cy + y, 1, 1);
      g.fillRect(cx - x, cy - y, 1, 1); g.fillRect(cx - y, cy - x, 1, 1);
      g.fillRect(cx + y, cy - x, 1, 1); g.fillRect(cx + x, cy - y, 1, 1);
    }
    passo++;
    y++;
    if (err < 0) err += 2 * y + 1;
    else { x--; err += 2 * (y - x) + 1; }
  }
}

function discoPixel(g, cx, cy, r) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
  for (let y = -r; y <= r; y++) {
    const meia = Math.floor(Math.sqrt(r * r - y * y));
    g.fillRect(cx - meia, cy + y, meia * 2 + 1, 1);
  }
}

function elipsePixel(g, cx, cy, rx, ry) {
  const n = Math.ceil((rx + ry) * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pixel(g, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
  }
}

const sombras = new Map();
/** Sombra no chão: elipse cheia, pré-desenhada por tamanho. */
function sombra(rx, ry) {
  const chave = rx + 'x' + ry;
  let c = sombras.get(chave);
  if (!c) {
    c = document.createElement('canvas');
    c.width = rx * 2 + 1;
    c.height = ry * 2 + 1;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(16, 12, 22, 0.34)';
    for (let y = -ry; y <= ry; y++) {
      const meia = Math.round(rx * Math.sqrt(1 - (y / ry) * (y / ry)));
      g.fillRect(rx - meia, y + ry, meia * 2 + 1, 1);
    }
    sombras.set(chave, c);
  }
  return c;
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------
function createRenderer2D(atlas) {
  const S = atlas.sprites;
  let host = null, game = null;
  let tela = null, ctx = null;      // canvas visível, em pixels do dispositivo
  let nativo = null, g = null;      // canvas na resolução da arte
  let escala = 1, W = 0, H = 0, ox = 0, oy = 0, k = 1;
  let pre = null, pctx = null, preEscala = 0;   // degrau inteiro da ampliação suave
  let cenario = null, observador = null, estado = null;
  let tAnterior = 0;

  const vistos = new WeakSet();     // efeitos já processados
  const inimigos = new Map();       // id → memória (direção, relógio da animação, último lugar)
  const morrendo = [];              // inimigos mortos tocando a animação de morte
  const lacaios = new Map();        // id → memória dos lacaios do Necromante
  const construtor = { dir: 's', ataqueDesde: -1, ataqueAte: -1, dirAtaque: 's' };

  const px = x => ox + x * k;
  const py = y => oy + y * k;
  const caminhavel = u => !!(game.UNIT_BASE[u.type] && game.UNIT_BASE[u.type].walkable);
  // Cada forma de torre tem sprite próprio (as 72 dos modelos 3D); falta algum,
  // usa a base do tipo.
  const NIVEL_ARQUIVO = ['', 'L01', 'L05', 'L10', 'L15', 'L20'];
  const spriteTorre = u => {
    const tier = u.tier || 1;
    const propria = tier > 1 && u.branch ? S['torre/' + u.type + '__' + u.branch + '__' + NIVEL_ARQUIVO[tier]] : null;
    return propria || S['torre/' + u.type + '__base__L01'] || null;
  };
  // O Mestre de Obras muda de corpo com a vocação, como no 3D (builderCast).
  const spriteConstrutor = b => (b && b.tier >= 2 && b.branch && S['construtor/' + b.branch]) || S['construtor/peao'];
  const centroCasa = u => ({ x: ox + (u.col + 0.5) * L, y: oy + (u.row + 0.5) * L });

  function mount(el, gameApi) {
    host = el;
    game = gameApi;
    k = L / game.CELL;
    tela = document.createElement('canvas');
    tela.className = 'layer2d';
    tela.style.cssText = 'position:absolute;inset:0;display:block;width:100%;height:100%;image-rendering:pixelated';
    host.appendChild(tela);
    ctx = tela.getContext('2d');
    nativo = document.createElement('canvas');
    g = nativo.getContext('2d');
    // O núcleo muda o padding do palco logo depois do mount: o observador
    // pega essa e qualquer outra mudança de tamanho.
    observador = new ResizeObserver(() => resize());
    observador.observe(host);
    resize();
  }

  function resize() {
    if (!host || !tela) return;
    const dpr = window.devicePixelRatio || 1;
    const dw = Math.max(1, Math.round(host.clientWidth * dpr));
    const dh = Math.max(1, Math.round(host.clientHeight * dpr));
    const tabW = game.COLS * L, tabH = game.ROWS * L;
    // A maior ampliação inteira em que o tabuleiro inteiro cabe com folga. Se
    // o inteiro desperdiça muito, vale a fracionária: em tela de alta
    // densidade, cada pixel da arte varia no máximo 1 pixel físico, o que a
    // 2× ou mais não se vê; em tela comum, ver preEscala logo abaixo.
    const ideal = Math.min(dw / (tabW + MARGEM_H), dh / (tabH + MARGEM_V));
    let nova = Math.max(1, Math.floor(ideal));
    if (ideal > 1 && nova / ideal < 0.85) nova = Math.floor(ideal * 4) / 4;
    if (cenario && dw === tela.width && dh === tela.height && nova === escala) return;
    tela.width = dw;
    tela.height = dh;
    escala = nova;
    // Ampliação fracionária em tela comum (1×): um pixel da arte com 1 ou 2
    // pixels físicos salta à vista. Então amplia por inteiro, sem filtro, e
    // reduz com filtro até o tamanho certo: a borda amacia meio pixel, mas
    // todos os pixels ficam do mesmo tamanho.
    preEscala = (escala % 1 !== 0 && dpr < 2) ? Math.ceil(escala) : 0;
    W = Math.ceil(dw / escala);
    H = Math.ceil(dh / escala);
    nativo.width = W;
    nativo.height = H;
    ox = Math.floor((W - tabW) / 2);
    // Sobra mais em cima, onde fica o portal; embaixo, a muralha.
    const sobra = H - tabH;
    oy = sobra - Math.round(sobra * 0.4);
    g.imageSmoothingEnabled = false;
    if (preEscala) {
      pre = pre || document.createElement('canvas');
      pre.width = W * preEscala;
      pre.height = H * preEscala;
      pctx = pre.getContext('2d');
      pctx.imageSmoothingEnabled = false;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
    } else {
      pre = pctx = null;
      ctx.imageSmoothingEnabled = false;
    }
    cenario = montarCenario(S, { W, H, ox, oy, cols: game.COLS, rows: game.ROWS });
  }

  // -------------------------------------------------------------------------
  // Memória entre quadros: direção, animação de morte, ataques
  // -------------------------------------------------------------------------
  function processarEfeitos(s, t) {
    for (const f of s.attackFX) {
      if (vistos.has(f)) continue;
      vistos.add(f);
      if (f.kind !== 'shot') continue;
      if (f.unitType && f.unitType.indexOf('builder') === 0) {
        const a = S['construtor/peao'].anims.attack;
        construtor.ataqueDesde = t;
        construtor.ataqueAte = t + a.quadros / a.fps;
        construtor.dirAtaque = direcaoDe(f.x2 - f.x1, f.y2 - f.y1, construtor.dir);
        continue;
      }
      for (const m of s.minions) {
        if (m.x !== f.x1 || m.y !== f.y1) continue;
        const mem = lacaios.get(m.id);
        if (mem) {
          mem.ataqueDesde = t;
          mem.dir = direcaoDe(f.x2 - f.x1, f.y2 - f.y1, mem.dir);
        }
      }
    }
  }

  function acompanharInimigos(s, t, dt) {
    const presentes = new Set();
    for (const e of s.enemies) {
      presentes.add(e.id);
      let mem = inimigos.get(e.id);
      if (!mem) {
        mem = { id: e.id, dir: 's', relogio: hash01(e.id) * 6, quadro: 0 };
        inimigos.set(e.id, mem);
      }
      const alvo = e.path && e.path[e.wpIndex];
      if (alvo) mem.dir = direcaoDe(alvo.x - e.x, alvo.y - e.y, mem.dir);
      mem.x = e.x; mem.y = e.y; mem.tipo = e.type; mem.cor = e.color;
      mem.boss = !!e.boss; mem.r = e.r;
      const base = game.ENEMY_BASE[e.type];
      const lento = e.fx && e.fx.slowed ? 0.5 : 1;
      const passo = (e.fx && e.fx.fighting) ? 1 : limitar(((base && base.speed) || 44) / 44, 0.6, 2.2);
      if (!(e.fx && e.fx.stunned)) mem.relogio += dt * passo * lento;
    }
    for (const [id, mem] of inimigos) {
      if (presentes.has(id)) continue;
      inimigos.delete(id);
      // Sumiu perto do bastião: entrou pelo portão, não morreu.
      if (mem.y > (game.ROWS - 1.5) * game.CELL) continue;
      morrendo.push({ ...mem, t0: t });
    }
    for (let i = morrendo.length - 1; i >= 0; i--) {
      if (t - morrendo[i].t0 > 1.3) morrendo.splice(i, 1);
    }
  }

  function acompanharLacaios(s, dt) {
    const presentes = new Set();
    for (const m of s.minions) {
      presentes.add(m.id);
      let mem = lacaios.get(m.id);
      if (!mem) {
        mem = { dir: 's', x: m.x, y: m.y, relogio: hash01(m.id) * 6, andando: false, ataqueDesde: -1 };
        lacaios.set(m.id, mem);
      }
      const dx = m.x - mem.x, dy = m.y - mem.y;
      mem.andando = dx * dx + dy * dy > 0.01;
      if (mem.andando) mem.dir = direcaoDe(dx, dy, mem.dir);
      mem.relogio += dt;
      mem.x = m.x;
      mem.y = m.y;
    }
    for (const id of lacaios.keys()) if (!presentes.has(id)) lacaios.delete(id);
  }

  // -------------------------------------------------------------------------
  // Desenho
  // -------------------------------------------------------------------------
  function alcance(cx, cy, r) {
    g.fillStyle = 'rgba(255, 246, 214, 0.07)';
    discoPixel(g, cx, cy, r);
    g.fillStyle = 'rgba(255, 240, 200, 0.75)';
    circuloPixel(g, cx, cy, r, true);
  }

  /**
   * Trilha dos inimigos: divisas de 3 pixels que correm do portal ao bastião.
   * A rota anda só na horizontal e na vertical, então a divisa tem 4 lados.
   */
  function desenharTrilha(pontos, cor, alfa, t) {
    if (!pontos || pontos.length < 2) return;
    const PASSO = 11;
    g.globalAlpha = alfa;
    let fase = (t * 18) % PASSO;
    for (let i = 0; i + 1 < pontos.length; i++) {
      const ax = px(pontos[i].x), ay = py(pontos[i].y);
      const bx = px(pontos[i + 1].x), by = py(pontos[i + 1].y);
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-6) continue;
      const dx = Math.round((bx - ax) / len), dy = Math.round((by - ay) / len);
      let d = fase;
      for (; d < len; d += PASSO) {
        const x = Math.round(ax + dx * d), y = Math.round(ay + dy * d);
        for (let j = 0; j < 3; j++) {
          // ponta à frente, braços para trás e para os lados
          g.fillStyle = CONTORNO;
          g.fillRect(x - dx * j - dy * j, y - dy * j + dx * j + 1, 1, 1);
          g.fillRect(x - dx * j + dy * j, y - dy * j - dx * j + 1, 1, 1);
          g.fillStyle = cor;
          g.fillRect(x - dx * j - dy * j, y - dy * j + dx * j, 1, 1);
          g.fillRect(x - dx * j + dy * j, y - dy * j - dx * j, 1, 1);
        }
      }
      fase = d - len;
    }
    g.globalAlpha = 1;
  }

  /** Entulho de torre caída: pedras na cor dela, escurecidas. */
  function desenharRuina(u) {
    const c = centroCasa(u);
    const pedras = [[-8, 2, 6, 4], [1, 4, 7, 3], [-3, -3, 6, 4], [5, -2, 4, 3], [-10, -4, 4, 3]];
    for (const [x, y, l, a] of pedras) {
      g.fillStyle = CONTORNO;
      g.fillRect(c.x + x - 1, c.y + y - 1, l + 2, a + 2);
    }
    for (const [x, y, l, a] of pedras) {
      g.fillStyle = '#5d5560';
      g.fillRect(c.x + x, c.y + y, l, a);
      g.fillStyle = '#8b8389';
      g.fillRect(c.x + x, c.y + y, l, 1);
      g.fillStyle = u.color || '#8a8a8a';
      g.globalAlpha = 0.3;
      g.fillRect(c.x + x, c.y + y + 1, l, 1);
      g.globalAlpha = 1;
    }
  }

  function desenharIndicadores(s, t) {
    const bc = s.buildCell;
    if (bc) {
      // Casa marcada para construir: cantoneiras que piscam.
      const x = ox + bc.col * L, y = oy + bc.row * L, a = 5;
      g.globalAlpha = 0.65 + Math.sin(t * 6) * 0.3;
      g.fillStyle = '#f2c15a';
      for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + L - 1, y, -1, 1], [x, y + L - 1, 1, -1], [x + L - 1, y + L - 1, -1, -1]]) {
        g.fillRect(sx > 0 ? cx : cx - a + 1, cy, a, 1);
        g.fillRect(cx, sy > 0 ? cy : cy - a + 1, 1, a);
      }
      g.globalAlpha = 1;
    }
    const hc = s.hoverCell;
    if (s.placing && hc) {
      const ocupada = s.grid[hc.row] && s.grid[hc.row][hc.col];
      // O jogo diz se a obra é possível (rota, inimigos); sem resposta, a casa livre basta.
      const livre = s.hoverValid != null ? s.hoverValid : hc.row > 0 && hc.row < game.ROWS - 1 && !ocupada;
      const x = ox + hc.col * L, y = oy + hc.row * L;
      g.fillStyle = livre ? 'rgba(150, 230, 120, 0.22)' : 'rgba(230, 90, 70, 0.3)';
      g.fillRect(x, y, L, L);
      g.fillStyle = livre ? '#b9f08a' : '#f07a5a';
      g.fillRect(x, y, L, 1); g.fillRect(x, y + L - 1, L, 1);
      g.fillRect(x, y, 1, L); g.fillRect(x + L - 1, y, 1, L);
      const base = game.UNIT_BASE[s.placing];
      if (livre && base) alcance(x + L / 2, y + L / 2, base.range * k);
    }
    // Inimigo com a ficha aberta: elipse vermelha sob os pés.
    const alvo = s.selectedEnemy;
    if (alvo) {
      const grande = alvo.boss ? 2 : 1;
      g.fillStyle = '#e0604f';
      elipsePixel(g, px(alvo.x), py(alvo.y) + 1, 9 * grande, 4 * grande);
    }
    const sel = s.selectedUnit;
    if (!sel) return;
    if (sel.type === 'builder') {
      g.fillStyle = '#f2c15a';
      elipsePixel(g, px(sel.x), py(sel.y) + 1, 9, 4);
      if (sel.range) alcance(px(sel.x), py(sel.y), sel.range * k);
    } else {
      const c = centroCasa(sel);
      g.fillStyle = '#f2c15a';
      elipsePixel(g, c.x, c.y + 2, 16, 10);
      if (sel.range) alcance(c.x, c.y, sel.range * k);
    }
  }

  function desenharTorre(u, alfa) {
    const c = centroCasa(u);
    const sp = spriteTorre(u);
    g.globalAlpha = alfa;
    if (sp) desenharQuadro(g, sp, 'parado', 's', 0, c.x, c.y);
    else {
      // Torre sem sprite ainda: um bloco na cor dela.
      g.fillStyle = CONTORNO;
      g.fillRect(c.x - 9, c.y - 20, 18, 26);
      g.fillStyle = u.color || '#8a8a8a';
      g.fillRect(c.x - 8, c.y - 19, 16, 24);
    }
    g.globalAlpha = 1;
    // Só se faltar o sprite da forma (cai na base), o nível aparece em pontos.
    if (u.tier > 1 && sp && sp.arquivo === 'torres/' + u.type + '__base__L01.png') {
      const topo = c.y + sp.anims.parado.caixa.y0 - 5;
      const n = u.tier - 1, x0 = Math.round(c.x - (n * 4 - 1) / 2);
      for (let i = 0; i < n; i++) {
        g.fillStyle = CONTORNO;
        g.fillRect(x0 + i * 4 - 1, topo - 1, 4, 4);
        g.fillStyle = '#f2c15a';
        g.fillRect(x0 + i * 4, topo, 2, 2);
      }
    }
  }

  function folhaInimigo(tipo, cor) {
    const proprio = S['inimigo/' + tipo];
    if (proprio) return { sp: proprio, img: proprio.img, esc: 1, proprio: true };
    // Sem sprite próprio ainda: o goblin, recolorido para a cor do tipo.
    const goblin = S['inimigo/grunt'];
    return { sp: goblin, img: folhaTingida(goblin, cor || '#6a8a3a'), esc: 1 };
  }

  function desenharInimigo(e, mem, alturaVoo) {
    const f = folhaInimigo(e.type, e.color);
    const esc = e.boss && !f.proprio ? 2 : f.esc;
    const lutando = e.fx && e.fx.fighting;
    const anim = lutando ? 'attack' : 'walk';
    const a = f.sp.anims[anim];
    const q = Math.floor(mem.relogio * a.fps) % a.quadros;
    const x = px(e.x), y = py(e.y) - alturaVoo;
    if (e.fx && e.fx.cloaked) g.globalAlpha = 0.35;
    desenharQuadro(g, f.sp, anim, mem.dir, q, x, y, esc, f.img);
    g.globalAlpha = 1;
    return { x, topo: y + a.caixa.y0 * esc, esc };
  }

  function desenharMorte(m, t) {
    const f = folhaInimigo(m.tipo, m.cor);
    const esc = m.boss && !f.proprio ? 2 : f.esc;
    const a = f.sp.anims.death;
    const q = Math.min(a.quadros - 1, Math.floor((t - m.t0) * a.fps));
    const resto = t - m.t0 - 0.75;
    g.globalAlpha = resto > 0 ? Math.max(0, 1 - resto / 0.55) : 1;
    desenharQuadro(g, f.sp, 'death', m.dir, q, px(m.x), py(m.y), esc, f.img);
    g.globalAlpha = 1;
  }

  function desenharConstrutor(b, t) {
    const sp = spriteConstrutor(b);
    let anim = 'idle', dir = construtor.dir, desde = 0;
    if (t < construtor.ataqueAte) {
      anim = 'attack';
      dir = construtor.dirAtaque;
      desde = construtor.ataqueDesde;
    } else if (b.state === 'walking') {
      anim = 'walk';
      if (b.manualMove) {
        if (b.faceX || b.faceY) dir = direcaoDe(b.faceX, b.faceY, construtor.dir);
      } else if (b.targetCol !== undefined && b.targetCol !== null) {
        dir = direcaoDe((b.targetCol + 0.5) * game.CELL - b.x, (b.targetRow + 0.5) * game.CELL - b.y, construtor.dir);
      }
    } else if (b.state === 'building') {
      anim = 'build';
      dir = 's';
    }
    construtor.dir = dir;
    const a = sp.anims[anim];
    const q = Math.floor((t - desde) * a.fps) % a.quadros;
    desenharQuadro(g, sp, anim, dir, q, px(b.x), py(b.y));
  }

  function desenharLacaio(m, t) {
    const mem = lacaios.get(m.id);
    if (!mem) return;
    const goblin = S['lacaio/esqueleto'] || S['inimigo/grunt'];
    const img = S['lacaio/esqueleto'] ? goblin.img : folhaTingida(goblin, '#d9d3b9');   // esqueleto do Necromante
    let anim = 'walk', q = 0;
    if (t - mem.ataqueDesde < 0.6) {
      anim = 'attack';
      q = Math.min(goblin.anims.attack.quadros - 1, Math.floor((t - mem.ataqueDesde) * goblin.anims.attack.fps));
    } else if (mem.andando) {
      q = Math.floor(mem.relogio * goblin.anims.walk.fps) % goblin.anims.walk.quadros;
    }
    desenharQuadro(g, goblin, anim, mem.dir, q, px(m.x), py(m.y), 1, img);
  }

  function desenharStatus(e, x, topo, t) {
    const fx = e.fx || {};
    if (fx.stunned) {
      g.fillStyle = '#ffe27a';
      const a = t * 6;
      pixel(g, x + Math.cos(a) * 4, topo - 3 + Math.sin(a) * 1.5);
      pixel(g, x - Math.cos(a) * 4, topo - 3 - Math.sin(a) * 1.5);
    }
    if (fx.burning) {
      const piscar = Math.floor(t * 12);
      for (let i = 0; i < 3; i++) {
        g.fillStyle = (piscar + i) % 2 ? '#ffb43a' : '#ff6a2a';
        pixel(g, x - 3 + ((piscar * 7 + i * 5) % 7), topo + 8 + ((piscar + i * 3) % 6));
      }
    }
    if (fx.poisoned) {
      g.fillStyle = '#9be35a';
      pixel(g, x + 4, topo + 6 - ((t * 10) % 6));
    }
    if (fx.healing) {
      g.fillStyle = '#9be35a';
      g.fillRect(Math.round(x) - 1, Math.round(topo) - 6, 3, 1);
      g.fillRect(Math.round(x), Math.round(topo) - 7, 1, 3);
    }
    if (fx.slowed) {
      g.fillStyle = '#bfeaff';
      pixel(g, x - 5, topo + 14);
      pixel(g, x + 5, topo + 12);
    }
  }

  function barraVida(cx, topo, larg, frac, cor) {
    const x = Math.round(cx - larg / 2), y = Math.round(topo);
    g.fillStyle = CONTORNO;
    g.fillRect(x - 1, y - 1, larg + 2, 4);
    g.fillStyle = '#3a2a2e';
    g.fillRect(x, y, larg, 2);
    g.fillStyle = cor || (frac > 0.6 ? '#7fd35a' : frac > 0.3 ? '#f2c15a' : '#e5533d');
    g.fillRect(x, y, Math.max(1, Math.round(larg * frac)), 2);
  }

  // ---- efeitos ------------------------------------------------------------
  function origemDoDisparo(s, f) {
    if (f.unitType && f.unitType.indexOf('builder') === 0) return { x: px(f.x1), y: py(f.y1) - 14 };
    for (const u of s.units) {
      if (u.x !== f.x1 || u.y !== f.y1) continue;
      const c = centroCasa(u), sp = spriteTorre(u);
      return { x: c.x, y: c.y + (sp ? sp.anims.parado.caixa.y0 + 6 : -20) };
    }
    return { x: px(f.x1), y: py(f.y1) - 10 };   // elo da corrente, lacaio
  }

  function alvoDoDisparo(s, f) {
    let alto = 10;
    for (const e of s.enemies) {
      if (e.flying && Math.abs(e.x - f.x2) < 8 && Math.abs(e.y - f.y2) < 8) { alto += VOO * L; break; }
    }
    return { x: px(f.x2), y: py(f.y2) - alto };
  }

  function desenharDisparo(s, f, p) {
    const tipo = f.unitType || '';
    const o = origemDoDisparo(s, f), d = alvoDoDisparo(s, f);
    const vx = d.x - o.x, vy = d.y - o.y, dist = Math.hypot(vx, vy) || 1;
    const ux = vx / dist, uy = vy / dist;
    const x = o.x + vx * p, y = o.y + vy * p;
    if (tipo === 'lightning') {
      // Raio: zigue-zague novo a cada quadro, do começo ao fim da vida.
      const n = Math.max(2, Math.round(dist / 9));
      let ax = o.x, ay = o.y;
      for (let i = 1; i <= n; i++) {
        const tt = i / n, desvio = i === n ? 0 : (Math.random() - 0.5) * 7;
        const bx = o.x + vx * tt - uy * desvio, by = o.y + vy * tt + ux * desvio;
        g.fillStyle = f.color || '#50b6dd';
        linhaPixel(g, ax + 1, ay, bx + 1, by);
        g.fillStyle = '#eefaff';
        linhaPixel(g, ax, ay, bx, by);
        ax = bx; ay = by;
      }
      return;
    }
    if (tipo === 'archer') {
      g.fillStyle = '#6b4a2c';
      linhaPixel(g, x - ux * 5, y - uy * 5, x - ux, y - uy);
      g.fillStyle = '#f6f1e6';
      pixel(g, x, y);
      return;
    }
    if (tipo === 'mage' || tipo === 'necro' || tipo === 'frost' || tipo === 'nature') {
      const cores = {
        mage: ['#7775bd', '#d9d4ff'], necro: ['#8a5ab8', '#f0dcff'],
        frost: ['#5fa8c4', '#e6f8ff'], nature: ['#4c8a2e', '#c7f08c']
      }[tipo];
      g.fillStyle = cores[0];
      pixel(g, x - ux * 3, y - uy * 3);
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
      g.fillStyle = cores[1];
      pixel(g, x, y);
      return;
    }
    if (tipo === 'trap') {
      // Estacas que saltam da armadilha.
      g.fillStyle = '#d8cfb4';
      const sobe = Math.round(Math.sin(p * Math.PI) * 5);
      for (let i = -1; i <= 1; i++) g.fillRect(Math.round(o.x) + i * 4, Math.round(o.y) + 8 - sobe, 1, sobe + 1);
      return;
    }
    // Corpo a corpo (milícia, Mestre de Obras, lacaios): um talho no alvo.
    if (p < 0.7) {
      g.fillStyle = '#f6f1e6';
      const r = 4, giro = -0.9 + p * 1.8;
      linhaPixel(g, d.x + Math.cos(giro) * r, d.y + Math.sin(giro) * r - 2, d.x - Math.cos(giro) * r, d.y - Math.sin(giro) * r - 2);
    }
  }

  function desenharEstouro(f, p, cor, raio, n) {
    const cx = px(f.x1), cy = py(f.y1) - 8;
    g.globalAlpha = 1 - p;
    g.fillStyle = cor;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + hash01(i * 7 + 3) * 0.6;
      const r = p * raio;
      const tam = p < 0.5 ? 2 : 1;
      g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.8), tam, tam);
    }
    g.globalAlpha = 1;
  }

  function desenharEfeitos(s) {
    for (const f of s.attackFX) {
      const p = limitar(1 - Math.max(0, f.life) / (f.maxLife || 1), 0, 1);
      if (f.kind === 'shot') desenharDisparo(s, f, p);
      else if (f.kind === 'impact') {
        g.globalAlpha = 1 - p;
        g.fillStyle = f.color || '#ffffff';
        circuloPixel(g, px(f.x1), py(f.y1) - 10, 2 + p * 4, false);
        g.globalAlpha = 1;
      } else if (f.kind === 'death') {
        desenharEstouro(f, p, f.color || '#e8e2c9', Math.max(7, (f.splashR || 12) * k * 0.8), 9);
      } else if (f.kind === 'build') {
        desenharEstouro(f, p, '#d9c79a', 10, 8);
        desenharEstouro(f, p * 0.7, f.color || '#f2c15a', 7, 5);
      }
    }
  }

  function desenharTextos(s) {
    const tam = Math.max(10, Math.round(7 * escala));
    ctx.font = '700 ' + tam + 'px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, Math.round(escala * 0.9));
    for (const f of s.floatingTexts) {
      ctx.globalAlpha = limitar(f.life / 0.35, 0, 1);
      const x = Math.round(px(f.x) * escala), y = Math.round((py(f.y) - 22) * escala);
      ctx.strokeStyle = CONTORNO;
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = f.color || '#ffffff';
      ctx.fillText(f.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  // -------------------------------------------------------------------------
  // Quadro
  // -------------------------------------------------------------------------
  function render(s, now) {
    if (!cenario) return;
    estado = s;
    const t = now / 1000;
    const dt = tAnterior ? limitar(t - tAnterior, 0, 0.1) : 0;
    tAnterior = t;
    processarEfeitos(s, t);
    acompanharInimigos(s, t, dt);
    acompanharLacaios(s, dt);

    g.globalAlpha = 1;
    g.drawImage(cenario.fundo, 0, 0);
    // Trilha: a atual (vermelha se a obra em vista a fecharia, apagada se há
    // trilha nova para mostrar ou se a onda está correndo) e a nova, em verde.
    const emOnda = s.phase === 'wave';
    desenharTrilha(s.route, s.routeBlocked ? '#e0604f' : '#f2c15a',
      s.routeBlocked ? 0.95 : s.routePreview ? 0.3 : emOnda ? 0.35 : 0.8, t);
    if (s.routePreview) desenharTrilha(s.routePreview, '#9fe07a', 0.95, t);
    for (const u of s.ruins || []) desenharRuina(u);
    desenharIndicadores(s, t);

    // Chão: armadilhas (passa-se por cima delas) e as sombras de quem anda.
    const fila = [];
    for (const u of s.units) {
      if (caminhavel(u)) desenharTorre(u, 1);
      else fila.push({ y: centroCasa(u).y, ordem: 0, u });
    }
    const placaSombra = (x, y, rx, ry) => g.drawImage(sombra(rx, ry), Math.round(x) - rx, Math.round(y) - ry);
    for (const e of s.enemies) {
      const grande = e.boss ? 2 : 1;
      placaSombra(px(e.x), py(e.y), 7 * grande, 3 * grande);
      if (!e.flying) fila.push({ y: py(e.y), ordem: 1, e });
    }
    for (const m of s.minions) {
      placaSombra(px(m.x), py(m.y), 6, 2);
      fila.push({ y: py(m.y), ordem: 1, m });
    }
    for (const m of morrendo) fila.push({ y: py(m.y), ordem: 1, morto: m });
    if (s.builder) {
      placaSombra(px(s.builder.x), py(s.builder.y), 8, 3);
      fila.push({ y: py(s.builder.y), ordem: 2, b: s.builder });
    }
    const hc = s.hoverCell;
    if (s.placing && hc && hc.row > 0 && hc.row < game.ROWS - 1 && !(s.grid[hc.row] && s.grid[hc.row][hc.col])) {
      const fantasma = { type: s.placing, row: hc.row, col: hc.col, tier: 1 };
      if (caminhavel(fantasma)) desenharTorre(fantasma, 0.55);
      else fila.push({ y: oy + (hc.row + 0.5) * L, ordem: 0, u: fantasma, alfa: 0.55 });
    }

    // Canteiros: a torre translúcida, mais firme conforme a obra avança.
    for (const o of s.orders || []) {
      const fantasma = { type: o.type, row: o.row, col: o.col, tier: 1, color: o.color };
      const alfa = 0.3 + 0.45 * (o.progress || 0);
      if (caminhavel(fantasma)) desenharTorre(fantasma, alfa);
      else fila.push({ y: oy + (o.row + 0.5) * L, ordem: 0, u: fantasma, alfa, obra: o });
    }

    // Atores de trás para a frente.
    fila.sort((a, b) => a.y - b.y || a.ordem - b.ordem);
    const barras = [];
    for (const item of fila) {
      if (item.u) {
        desenharTorre(item.u, item.alfa || 1);
        if (item.obra && item.obra.progress > 0) {
          const c = centroCasa(item.u);
          barras.push([c.x, c.y + 8, 16, item.obra.progress, '#f2c15a']);
        }
        const u = item.u;
        if (!item.alfa && u.maxHp && u.hp < u.maxHp) {
          const sp = spriteTorre(u), c = centroCasa(u);
          barras.push([c.x, c.y + (sp ? sp.anims.parado.caixa.y0 : -24) - 5, 16, u.hp / u.maxHp]);
        }
      } else if (item.e) {
        const e = item.e, mem = inimigos.get(e.id);
        if (!mem) continue;
        const r = desenharInimigo(e, mem, 0);
        desenharStatus(e, r.x, r.topo, t);
        if (e.boss || e.hp < e.maxHp) barras.push([r.x, r.topo - 4, e.boss ? 24 : 12, e.hp / e.maxHp]);
      } else if (item.m) {
        desenharLacaio(item.m, t);
        const m = item.m;
        if (m.hp < m.maxHp) barras.push([px(m.x), py(m.y) - 26, 10, m.hp / m.maxHp]);
      } else if (item.morto) desenharMorte(item.morto, t);
      else if (item.b) desenharConstrutor(item.b, t);
    }

    g.drawImage(cenario.frente, 0, 0);

    // Quem voa passa por cima de tudo, até da muralha.
    for (const e of s.enemies) {
      if (!e.flying) continue;
      const mem = inimigos.get(e.id);
      if (!mem) continue;
      const r = desenharInimigo(e, mem, VOO * L);
      desenharStatus(e, r.x, r.topo, t);
      if (e.boss || e.hp < e.maxHp) barras.push([r.x, r.topo - 4, e.boss ? 24 : 12, e.hp / e.maxHp]);
    }

    desenharEfeitos(s);
    for (const b of barras) barraVida(b[0], b[1], b[2], b[3], b[4]);

    if (preEscala) {
      pctx.drawImage(nativo, 0, 0, W * preEscala, H * preEscala);
      ctx.drawImage(pre, 0, 0, W * escala, H * escala);
    } else {
      ctx.drawImage(nativo, 0, 0, W * escala, H * escala);
    }
    desenharTextos(s);
  }

  // -------------------------------------------------------------------------
  // Entrada: tela -> coordenadas lógicas
  // -------------------------------------------------------------------------
  function pegarSprite(nx, ny) {
    let melhor = null, melhorY = -Infinity;
    const testar = (caixa, x, y, alvo) => {
      if (nx >= x + caixa.x0 && nx < x + caixa.x1 && ny >= y + caixa.y0 && ny < y + caixa.y1 && y > melhorY) {
        melhor = alvo;
        melhorY = y;
      }
    };
    for (const u of estado.units) {
      const sp = spriteTorre(u);
      if (!sp || caminhavel(u)) continue;
      const c = centroCasa(u);
      testar(sp.anims.parado.caixa, c.x, c.y, { x: u.x, y: u.y });
    }
    const b = estado.builder;
    if (b) testar(spriteConstrutor(b).anims.idle.caixa, px(b.x), py(b.y), { x: b.x, y: b.y });
    return melhor;
  }

  function screenToLogical(clientX, clientY) {
    if (!tela) return null;
    const rect = tela.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const nx = (clientX - rect.left) * (tela.width / rect.width) / escala;
    const ny = (clientY - rect.top) * (tela.height / rect.height) / escala;
    // Clicar na parte alta de uma torre (que invade a casa de cima) vale pela
    // torre. Com uma torre na mão, vale o chão, para mirar a casa certa.
    if (estado && !estado.placing) {
      const alvo = pegarSprite(nx, ny);
      if (alvo) return alvo;
    }
    return { x: (nx - ox) / k, y: (ny - oy) / k };
  }

  function dispose() {
    if (observador) observador.disconnect();
    if (tela && tela.parentNode) tela.parentNode.removeChild(tela);
    observador = null;
    tela = ctx = nativo = g = pre = pctx = null;
    cenario = null;
    host = null;
  }

  return { mount, render, resize, screenToLogical, dispose, hint: DICA };
}

// -----------------------------------------------------------------------------
// Auto-anexo, como o renderer 3D: carrega as folhas e se pendura no núcleo.
// -----------------------------------------------------------------------------
async function boot() {
  const game = window.BastionLine;
  if (!game || !game.attachRenderer) {
    console.error('[Bastion Line] núcleo do jogo não encontrado.');
    return;
  }
  let atlas;
  try {
    atlas = await carregarAtlas();
  } catch (err) {
    console.error('[Bastion Line] sprites do visual pixel indisponíveis:', err);
    const el = document.getElementById('bootMsg');
    if (el) {
      el.textContent = 'Não deu para carregar os sprites do visual pixel. Tire ?visual=pixel do endereço para jogar em 3D.';
      el.classList.add('is-error');
    }
    return;
  }
  if (game.attachRenderer(createRenderer2D(atlas))) console.info('[Bastion Line] renderer pixel ativo (protótipo).');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

export { createRenderer2D };
