// Simulador: o jogo de verdade, sem tela, com estratégias fixas.
//
// Roda o <script> do index.html no Node com um DOM de mentira, relógio próprio
// e sorteio com semente, e joga partidas inteiras. O equilibrio.test.mjs usa
// isto para conferir a curva de dificuldade; para ajustar números, rode direto:
//
//   node tests/simulador.mjs                    todas as estratégias, sementes 1–5
//   node tests/simulador.mjs razoavel 1 2 3     uma estratégia, com o detalhe de
//                                               cada onda (vidas perdidas e torres
//                                               destruídas por tipo de inimigo)
//
// Para testar um número sem mexer no jogo, aponte BASTION_HTML para uma cópia
// do index.html com a mudança.
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const html = fs.readFileSync(process.env.BASTION_HTML || new URL('../index.html', import.meta.url), 'utf8');
const codigo = html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
const script = new vm.Script(codigo, { filename: 'index.html' });

function elementoFalso() {
  const alvo = function () {};
  return new Proxy(alvo, {
    get(t, k) {
      if (k === 'classList') return { add() {}, remove() {}, toggle() {}, contains() { return false; } };
      if (k === 'style' || k === 'dataset') return t[k] || (t[k] = {});
      if (k === 'children') return [];
      if (k === 'firstChild') return null;
      if (k in t) return t[k];
      if (k === Symbol.toPrimitive) return () => '';
      return elementoFalso();
    },
    set(t, k, v) { t[k] = v; return true; },
    apply() { return elementoFalso(); }
  });
}

function mulberry32(semente) {
  let s = semente >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Um jogo novo, isolado, com sorteio repetível. Devolve o que o index.html
 * entrega a window.__BASTION_TESTE__, mais st() (o estado), passo(dt) e agora().
 */
export function carregarJogo(semente = 1) {
  let agora = 0, api = null;
  const ctx = {
    document: {
      getElementById: () => elementoFalso(),
      createElement: () => elementoFalso(),
      createTextNode: () => elementoFalso(),
      querySelectorAll: () => [],
      body: elementoFalso()
    },
    performance: { now: () => agora },
    requestAnimationFrame: () => 0,
    setTimeout: () => 0,
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {},
    console,
    __BASTION_TESTE__: a => { api = a; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext('Math', ctx).random = mulberry32(semente);
  script.runInContext(ctx);
  if (!api) throw new Error('o index.html não chamou window.__BASTION_TESTE__');
  api.st = api.estado;
  api.passo = (dt = 0.05) => { agora += dt * 1000; api.update(dt, agora); };
  api.agora = () => agora;
  return api;
}

// ---------------------------------------------------------------------------
// Estratégias
// ---------------------------------------------------------------------------
const RAMO_PREFERIDO = {
  militia: ['guerreiro', 'guardiao'], archer: ['francoatiradora', 'patrulheira'],
  mage: ['arcanista', 'piromante'], frost: ['cristalina', 'eterna'],
  lightning: ['corrente', 'canhao'], nature: ['praga', 'bosque'],
  trap: ['explosiva', 'toxica'], necro: ['senhor', 'lich']
};
const RELIQUIAS = ['flechas', 'cristal', 'tesouro', 'nucleo', 'ferro', 'livro'];

// Serpentina: paredes nas linhas pares, passagem alternando de lado. Erguida
// do meio para as pontas, que é onde a trilha passa primeiro.
function serpentina() {
  const passagem = { 2: 6, 4: 0, 6: 6, 8: 0, 10: 6, 12: 0 };
  const plano = [];
  for (const r of [6, 8, 4, 10, 2, 12]) {
    for (const c of [3, 2, 4, 1, 5, 0, 6]) if (c !== passagem[r]) plano.push([r, c]);
  }
  return plano;
}
// Sem labirinto: torres dos dois lados da trilha reta, sem desviar nada.
function corredor() {
  const plano = [];
  for (let r = 2; r <= 12; r++) { plano.push([r, 2]); plano.push([r, 4]); }
  return plano;
}

/**
 * plano: casas na ordem de construção; tipos: torre de cada casa, em ciclo;
 * evolucao: quanto gastar em evolução para cada ouro gasto em obra.
 */
export const ESTRATEGIAS = {
  nada: null,
  razoavel: {
    plano: serpentina(),
    tipos: ['archer', 'mage', 'archer', 'frost', 'archer', 'lightning', 'mage', 'archer'],
    evolucao: 0.7
  },
  'so-arqueiras': { plano: serpentina(), tipos: ['archer'], evolucao: 0.7 },
  'sem-labirinto': { plano: corredor(), tipos: ['archer', 'mage', 'archer', 'lightning'], evolucao: 0.7 }
};

/**
 * Uma partida inteira. Constrói o plano na ordem, refaz o que cair, e gasta
 * em evolução até `evolucao` × o que gastou em obra, subindo sempre a torre de
 * menor nível. Escolhe a primeira relíquia da lista de preferência.
 *
 * Devolve, por onda: vidas perdidas e torres destruídas, cada uma por tipo de
 * inimigo, torres em campo, nível médio e vida total dos inimigos.
 */
export function jogar(nome, semente, ondas = 20, { semFim = false } = {}) {
  const api = carregarJogo(semente);
  const e = ESTRATEGIAS[nome];
  let obra = 0, evol = 0;

  function evoluir() {
    const st = api.st();
    const fila = st.units.filter(u => u.level < api.MAX_TOWER_LEVEL).sort((a, b) => a.level - b.level || a.id - b.id);
    const u = fila[0];
    if (!u) return false;
    const prox = u.level + 1;
    const ramo = prox === 2 ? RAMO_PREFERIDO[u.type][u.id % 2] : u.branch;
    const custo = api.evolutionCost(u, prox, ramo);
    if (st.gold < custo) return false;
    const ouroAntes = st.gold;
    api.evolveUnit(u, ramo);
    evol += ouroAntes - api.st().gold;
    return true;
  }
  function agir() {
    const st = api.st();
    if (st.relicOffer) api.takeRelic(RELIQUIAS.find(k => st.relicOffer.includes(k)));
    if (!e) return;
    for (let guarda = 0; guarda < 60; guarda++) {
      let proxima = null;
      for (let i = 0; i < e.plano.length; i++) {
        const [r, c] = e.plano[i];
        if (st.grid[r][c]) continue;
        const tipo = e.tipos[i % e.tipos.length];
        if (api.buildProblem(r, c, tipo)) continue;
        proxima = { r, c, tipo };
        break;
      }
      const querEvoluir = !proxima || evol < e.evolucao * obra;
      if (querEvoluir && evoluir()) continue;
      if (!proxima) return;
      const custo = api.UNIT_BASE[proxima.tipo].cost;
      if (api.st().gold < custo) return;
      api.orderBuild(proxima.r, proxima.c, proxima.tipo);
      obra += custo;
    }
  }

  const registro = [];
  let atual = null;
  function novaOnda(w) {
    atual = { onda: w, perdidas: 0, vazou: {}, destruidas: {}, hp: 0, tipos: {} };
  }
  novaOnda(1);
  const vistos = new Set();
  let t = 0;
  // Para na derrota, na vitória da campanha ou ao passar de `ondas`. Com
  // semFim, a vitória segue para o modo sem fim (para medir a sobra de força).
  const jogando = () => {
    const f = api.st().phase;
    if (f === 'victory' && semFim) { api.continueEndless(); return true; }
    return f !== 'over' && f !== 'victory';
  };
  while (jogando() && api.st().wave <= ondas && t < 240 * ondas) {
    agir();
    const antes = api.st();
    const vivos = antes.enemies.slice();
    const alvoDe = new Map();
    for (const en of vivos) if (en.target && en.target.id != null) alvoDe.set(en.target, en.type);
    const torres = antes.units.slice();
    const ondaAntes = antes.wave, vidasAntes = antes.lives;
    api.passo();
    t += 0.05;
    const st = api.st();
    atual.perdidas += vidasAntes - st.lives;
    for (const en of vivos) if (en.leaked) atual.vazou[en.type] = (atual.vazou[en.type] || 0) + en.leak;
    for (const u of torres) {
      if (u.hp <= 0 && !st.units.includes(u)) {
        const quem = alvoDe.get(u) || '?';
        atual.destruidas[quem] = (atual.destruidas[quem] || 0) + 1;
      }
    }
    for (const en of st.enemies) {
      if (vistos.has(en.id)) continue;
      vistos.add(en.id);
      atual.hp += en.maxHp;
      atual.tipos[en.type] = (atual.tipos[en.type] || 0) + 1;
    }
    if (st.wave !== ondaAntes || st.phase === 'over' || st.phase === 'victory') {
      atual.vidas = st.lives;
      atual.torres = st.units.length;
      atual.nivel = +(st.units.reduce((s, u) => s + u.level, 0) / Math.max(1, st.units.length)).toFixed(1);
      atual.ouro = st.gold;
      registro.push(atual);
      novaOnda(st.wave);
    }
  }
  const st = api.st();
  return { nome, semente, venceu: st.phase === 'victory' || (semFim && st.wave > CAMPAIGN_ONDAS) || (st.phase !== 'over' && st.wave > ondas),
    fase: st.phase, onda: st.wave, vidas: st.lives, ondas: registro };
}

/** Até que onda a estratégia aguenta: a campanha e depois o modo sem fim. */
export function resistencia(nome, semente, teto = 45) {
  const r = jogar(nome, semente, teto, { semFim: true });
  return r.fase === 'over' ? r.onda : teto + 1;
}
const CAMPAIGN_ONDAS = 20;

// ---------------------------------------------------------------------------
// Linha de comando
// ---------------------------------------------------------------------------
function resumo(rs) {
  return rs.map(r => r.venceu ? 'venceu (' + r.vidas + ' vidas)' : 'caiu na ' + r.onda).join(' · ');
}
function contagem(o) {
  return Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(', ');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [nome, ...resto] = process.argv.slice(2);
  const sementes = resto.length ? resto.map(Number) : [1, 2, 3, 4, 5];
  if (!nome) {
    for (const n of Object.keys(ESTRATEGIAS)) console.log(n.padEnd(14) + resumo(sementes.map(s => jogar(n, s))));
  } else {
    if (!(nome in ESTRATEGIAS)) throw new Error('estratégia desconhecida: ' + nome + ' (há: ' + Object.keys(ESTRATEGIAS).join(', ') + ')');
    for (const s of sementes) {
      const r = jogar(nome, s);
      console.log('\n' + nome + ', semente ' + s + ': ' + resumo([r]));
      for (const o of r.ondas) {
        console.log('  onda ' + String(o.onda).padStart(2) + '  vidas ' + String(o.vidas).padStart(2) +
          '  torres ' + String(o.torres).padStart(2) + ' (nível ' + o.nivel + ')  ouro ' + String(o.ouro).padStart(4) +
          '  hp ' + String(o.hp).padStart(5) + '  [' + contagem(o.tipos) + ']' +
          (o.perdidas ? '  vazou: ' + contagem(o.vazou) : '') +
          (Object.keys(o.destruidas).length ? '  derrubou: ' + contagem(o.destruidas) : ''));
      }
    }
  }
}
