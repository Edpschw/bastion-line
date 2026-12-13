// Equilíbrio e regras de construção, com o jogo de verdade e sem tela.
//
// Usa o simulador (tests/simulador.mjs), que roda o <script> do index.html no
// Node com sorteio de semente fixa. Confere duas coisas:
//   1. regras: fila de obras, trilha que desvia, obra que fecharia o caminho
//      recusada, inimigo que nunca atravessa torre, Milícia que alcança a
//      trilha, ruínas, teto de reforços dos chefes, piso da armadura;
//   2. campanha e informação: as 20 ondas são as mesmas em toda partida, a
//      prévia é exatamente a onda que vem, vencer a 20 encerra a campanha (e o
//      modo sem fim continua dali), e toda habilidade de inimigo tem descrição
//      na ficha;
//   3. curva de dificuldade: não construir perde cedo, uma estratégia razoável
//      vence a campanha, e o labirinto rende mais que um corredor reto.
//
// Uso: node tests/equilibrio.test.mjs
// Para ver onda a onda: node tests/simulador.mjs razoavel 1
import assert from 'node:assert/strict';
import { carregarJogo, jogar, resistencia } from './simulador.mjs';

const casa = (api, p) => [Math.floor(p.y / api.CELL), Math.floor(p.x / api.CELL)];
/** Anda até o Mestre de Obras esvaziar a fila (ou o tempo acabar). */
function esperarObras(api, limite = 30) {
  for (let t = 0; t < limite && api.st().orders.length; t += 0.05) api.passo();
}

// ---------------------------------------------------------------------------
// 1. Construção e rota
// ---------------------------------------------------------------------------
{
  const api = carregarJogo(1);
  const { COLS, ROWS, PORTAL_COL } = api;

  // Tabuleiro vazio: a trilha desce reta do portal ao bastião.
  const reta = api.routePoints().map(p => casa(api, p));
  assert.equal(reta.length, ROWS);
  assert.ok(reta.every(([r, c], i) => r === i && c === PORTAL_COL), 'trilha reta no tabuleiro vazio');

  // O pedido cobra na hora, reserva a casa e desvia a trilha antes da torre existir.
  const ouro = api.st().gold;
  assert.ok(api.orderBuild(5, PORTAL_COL, 'archer'));
  assert.equal(api.st().gold, ouro - api.UNIT_BASE.archer.cost);
  assert.equal(api.st().orders.length, 1);
  assert.ok(api.st().grid[5][PORTAL_COL].pending, 'casa reservada como canteiro');
  assert.ok(!api.routePoints().some(p => casa(api, p).join() === [5, PORTAL_COL].join()), 'trilha desvia do canteiro');

  // Vários pedidos de uma vez: a fila não recusa ordem por estar ocupado.
  api.darOuro(60);
  assert.ok(api.orderBuild(7, 1, 'archer'));
  assert.ok(api.orderBuild(9, 5, 'mage'));
  assert.equal(api.st().orders.length, 3);
  esperarObras(api);
  assert.equal(api.st().orders.length, 0, 'o Mestre de Obras ergueu a fila inteira');
  assert.equal(api.st().units.length, 3);

  // Cancelar um canteiro devolve tudo e reabre a casa.
  api.darOuro(100);
  assert.ok(api.orderBuild(3, 3, 'frost'));
  const antes = api.st().gold;
  api.cancelOrder(api.st().orders[0]);
  assert.equal(api.st().gold, antes + api.UNIT_BASE.frost.cost);
  assert.equal(api.st().grid[3][3], null);

  // Não dá para fechar a rota: numa linha, a última casa livre é recusada.
  api.darOuro(500);
  for (let c = 0; c < COLS - 1; c++) assert.ok(api.orderBuild(11, c, 'militia'), 'linha 11, casa ' + c);
  assert.match(api.buildProblem(11, COLS - 1, 'militia'), /fecharia a rota/);
  assert.equal(api.orderBuild(11, COLS - 1, 'militia'), false);
  // ...mas a armadilha não bloqueia e cabe ali.
  assert.equal(api.buildProblem(11, COLS - 1, 'trap'), '');
  console.log('Construção: fila, reserva, cancelamento e bloqueio da rota OK');
}

{
  // Inimigo em marcha troca de caminho quando uma torre fecha o seu, e nunca
  // pisa numa casa de torre. Torres erguidas na frente dele, onda após onda.
  // Inimigos imortais, para a onda durar o teste inteiro.
  const api = carregarJogo(7);
  api.darOuro(2000);
  api.startWave(api.agora());
  let violacoes = 0, erguidas = 0, desvios = 0;
  for (let i = 0; i < 20 * 60; i++) {
    api.passo();
    const st = api.st();
    for (const e of st.enemies) {
      if (e.flying || e.hp <= 0) continue;
      e.hp = e.maxHp = 1e6;
      const [r, c] = casa(api, e);
      const o = st.grid[r] && st.grid[r][c];
      if (o && !o.pending && !o.walkable) violacoes++;
      // A cada segundo, tenta erguer uma torre duas casas à frente de alguém.
      if (i % 20 === 0) {
        const alvo = e.path[e.wpIndex + 1];
        if (!alvo) continue;
        const [ar, ac] = casa(api, alvo);
        if (!api.buildProblem(ar, ac, 'militia') && api.orderBuild(ar, ac, 'militia')) {
          erguidas++;
          if (!e.path.some(p => casa(api, p).join() === [ar, ac].join())) desvios++;
        }
      }
    }
  }
  assert.ok(erguidas >= 5, 'ergueu torres na frente dos inimigos (' + erguidas + ')');
  assert.equal(desvios, erguidas, 'quem estava na frente trocou de caminho');
  assert.equal(violacoes, 0, 'nenhum inimigo atravessou torre');
  console.log('Rota: ' + erguidas + ' torres erguidas na frente de inimigos, todos desviaram OK');
}

{
  // A Milícia é corpo a corpo: encostada na trilha, ela tem de acertar.
  const api = carregarJogo(3);
  assert.ok(api.orderBuild(6, api.PORTAL_COL - 1, 'militia'));
  esperarObras(api);
  const milicia = api.st().units[0];
  let acertos = 0;
  api.startWave(api.agora());
  for (let i = 0; i < 20 * 90 && api.st().phase === 'wave'; i++) {
    const antes = new Map(api.st().enemies.map(e => [e.id, e.hp]));
    api.passo();
    for (const e of api.st().enemies) if (e.lastHitBy === milicia && antes.get(e.id) > e.hp) acertos++;
  }
  assert.ok(acertos >= 3, 'a Milícia acertou ' + acertos + ' vezes');
  console.log('Milícia ao lado da trilha: ' + acertos + ' acertos OK');
}

{
  // O último inimigo da onda do chefe vaza e leva a última vida: a onda não
  // conta como vencida nem abre relíquia (antes, as duas coisas aconteciam).
  const api = carregarJogo(2);
  api.darVidas(1000);
  for (let w = 1; w <= 4; w++) {
    api.startWave(api.agora());
    while (api.st().phase === 'wave') api.passo();
  }
  assert.equal(api.st().wave, 5);
  api.startWave(api.agora());
  let armado = false;
  while (api.st().phase === 'wave') {
    const st = api.st();
    // Sobrou só o fim da onda: as vidas passam a ser exatamente o que ele tira.
    if (!armado && st.faltamNascer === 0 && st.enemies.length <= 2) {
      api.darVidas(st.enemies.reduce((s, e) => s + e.leak, 0) - st.lives);
      armado = true;
    }
    api.passo();
  }
  assert.equal(api.st().phase, 'over');
  assert.equal(api.st().wave, 5, 'a onda da derrota continua a 5');
  assert.equal(api.st().relicOffer, null, 'sem relíquia depois da derrota');
  console.log('Derrota na onda 5: contador e relíquia OK');
}

{
  // Torre derrubada vira ruína: sai de combate, segura a casa (a rota não
  // muda) e volta no mesmo nível, com a vida cheia, quando a onda acaba.
  const api = carregarJogo(4);
  api.darOuro(500);
  assert.ok(api.orderBuild(5, api.PORTAL_COL, 'archer'));
  esperarObras(api);
  const u = api.st().units[0];
  while (u.level < 3) api.evolveUnit(u, 'patrulheira');
  const rotaAntes = api.routePoints().length;
  api.startWave(api.agora());
  api.passo();
  u.hp = 1;
  api.st().enemies[0].hp = 1e6;
  // Um atacante ao lado da torre: o golpe a derruba.
  const orc = api.st().enemies[0];
  orc.attacker = { dmg: 3, range: 54, atkSpd: 0.6 };
  orc.x = u.x - 54; orc.y = u.y; orc.atkCd = 0; orc.target = null;
  api.passo();
  const st = api.st();
  assert.ok(u.ruin && st.ruins.includes(u) && !st.units.includes(u), 'virou ruína');
  assert.equal(st.grid[u.row][u.col], u, 'a ruína segura a casa');
  assert.equal(api.routePoints().length, rotaAntes, 'a rota não mudou');
  assert.match(api.buildProblem(u.row, u.col, 'archer'), /ocupado/);
  for (const e of st.enemies) e.hp = 0;
  while (api.st().phase === 'wave') { for (const e of api.st().enemies) e.hp = 0; api.passo(); }
  assert.ok(api.st().units.includes(u) && !u.ruin, 'voltou no fim da onda');
  assert.equal(u.level, 3);
  assert.equal(u.hp, u.maxHp);
  console.log('Ruína: segura a casa e volta no nível 3 OK');
}

{
  // O Senhor da Guerra convoca no máximo 4 orcs, por mais que dure.
  const api = carregarJogo(5);
  api.darVidas(1000);
  for (let w = 1; w <= 4; w++) { api.startWave(api.agora()); while (api.st().phase === 'wave') api.passo(); }
  api.startWave(api.agora());
  let chefe = null, orcs = 0;
  const vistos = new Set();
  while (api.st().phase === 'wave') {
    for (const e of api.st().enemies) {
      if (vistos.has(e.id)) continue;
      vistos.add(e.id);
      if (e.type === 'warlord') { chefe = e; e.hp = e.maxHp = 1e6; }
      else if (e.type === 'orc' && chefe) orcs++;
    }
    if (chefe && chefe.hp > 0) chefe.hp = 1e6;
    api.passo();
  }
  assert.ok(chefe, 'o chefe apareceu');
  assert.ok(orcs <= api.ENEMY_BASE.warlord.spawns.max, 'reforços: ' + orcs);
  console.log('Senhor da Guerra: ' + orcs + ' orcs convocados, dentro do teto OK');
}

{
  // Piso da armadura: a Arqueira tira pelo menos um quarto do golpe do Golem.
  const api = carregarJogo(6);
  api.darOuro(100);
  assert.ok(api.orderBuild(6, 2, 'archer'));
  esperarObras(api);
  const u = api.st().units[0];
  const golem = { hp: 1000, maxHp: 1000, armor: api.ENEMY_BASE.golem.armor, status: {}, fx: {}, x: u.x, y: u.y };
  api.hitEnemy(u, golem, 1, api.agora());
  assert.ok(1000 - golem.hp >= Math.round(u.dmg * 0.25), 'dano ' + (1000 - golem.hp) + ' de ' + u.dmg);
  console.log('Arqueira contra Golem: ' + (1000 - golem.hp) + ' de dano por golpe OK');
}

// ---------------------------------------------------------------------------
// 2. Campanha, prévia e ficha
// ---------------------------------------------------------------------------
{
  // Campanha fixa: outra semente, as mesmas 20 ondas.
  const a = carregarJogo(1), b = carregarJogo(7);
  assert.equal(a.CAMPAIGN.length, a.CAMPAIGN_WAVES);
  for (let w = 1; w <= a.CAMPAIGN_WAVES; w++) {
    const tipos = api => api.generateWave(w).entries.map(e => e.type + '@' + Math.round(e.t)).join(',');
    assert.equal(tipos(a), tipos(b), 'onda ' + w + ' igual em qualquer partida');
  }
  const final = a.generateWave(a.CAMPAIGN_WAVES);
  assert.ok(final.final && final.chefes.length === 2, 'a onda 20 é o assalto final, com dois chefes');

  // A prévia é a onda que vem: o que nasce é o que estava anunciado.
  const api = carregarJogo(3);
  const previa = api.st().nextWave;
  assert.ok(previa && previa.entries.length, 'prévia pronta antes da primeira onda');
  api.startWave(api.agora());
  assert.equal(api.st().currentWave, previa, 'a onda que começa é a da prévia');
  while (api.st().faltamNascer > 0) api.passo();
  const nascidos = api.st().enemies.map(e => e.type).sort().join(',');
  const anunciados = previa.entries.map(e => e.type).sort().join(',');
  assert.equal(nascidos, anunciados, 'nasceram os inimigos anunciados');
  console.log('Campanha fixa e prévia fiel OK');
}

{
  // Ficha: toda habilidade de ENEMY_BASE tem um selo explicado. Campo novo sem
  // descrição falha aqui, em vez de virar regra invisível.
  const api = carregarJogo(1);
  const STATS = ['hp', 'speed', 'bounty', 'leak', 'color', 'r'];
  const SELO = { boss: 'chefe', flying: 'voa', armor: 'armadura', attacker: 'ataca torres', splitInto: 'divide-se',
    regen: 'regenera', immune: 'imune', aura: 'maldição', cloak: 'oculto', spawns: 'convoca',
    rally: 'grito de guerra', reroute: 'troca de coluna', raise: 'ressuscita' };
  for (const [tipo, base] of Object.entries(api.ENEMY_BASE)) {
    const selos = api.enemyTraits(tipo).map(t => t.tag);
    for (const [k, v] of Object.entries(base)) {
      if (STATS.includes(k) || !v) continue;
      assert.ok(k in SELO, tipo + ': habilidade "' + k + '" sem descrição na ficha (enemyTraits)');
      assert.ok(selos.some(s => s.startsWith(SELO[k])), tipo + ': falta o selo "' + SELO[k] + '" (tem ' + selos.join(', ') + ')');
    }
    for (const t of api.enemyTraits(tipo)) assert.ok(!/undefined|NaN/.test(t.txt), tipo + ': ' + t.txt);
  }
  console.log('Ficha dos inimigos: ' + Object.keys(api.ENEMY_BASE).length + ' tipos, toda habilidade descrita OK');
}

// ---------------------------------------------------------------------------
// 3. Curva de dificuldade
// ---------------------------------------------------------------------------
const SEMENTES = [1, 2, 3, 4, 5];
const res = {};
for (const nome of ['nada', 'razoavel', 'sem-labirinto', 'so-arqueiras']) {
  res[nome] = SEMENTES.map(s => jogar(nome, s));
  console.log(nome.padEnd(14) + res[nome].map(r => r.venceu ? 'venceu (' + r.vidas + ' vidas)' : 'caiu na ' + r.onda).join(' · '));
}
const vidas = nome => res[nome].reduce((s, r) => s + (r.venceu ? r.vidas : 0), 0);

for (const r of res.nada) assert.ok(!r.venceu && r.onda <= 3, 'sem torres perde até a onda 3 (semente ' + r.semente + ': onda ' + r.onda + ')');
for (const r of res.razoavel) {
  assert.ok(r.venceu, 'a estratégia razoável vence as 20 ondas (semente ' + r.semente + ': caiu na ' + r.onda + ')');
  assert.equal(r.fase, 'victory', 'vencer a onda 20 encerra a campanha');
}
for (const r of res.razoavel) {
  const chefe = r.ondas.find(o => o.onda === 5);
  assert.ok(chefe.perdidas <= 5, 'o primeiro chefe não é uma parede (semente ' + r.semente + ': perdeu ' + chefe.perdidas + ')');
}
// O labirinto tem de valer a pena: mesma verba, menos vidas perdidas.
assert.ok(vidas('razoavel') > vidas('sem-labirinto') + 20, 'labirinto ' + vidas('razoavel') + ' vidas × corredor reto ' + vidas('sem-labirinto'));
// Misturar torres não pode render menos que uma torre só.
assert.ok(vidas('razoavel') >= vidas('so-arqueiras'), 'torres variadas ' + vidas('razoavel') + ' vidas × só arqueiras ' + vidas('so-arqueiras'));
console.log('Curva de dificuldade OK');

// As duas vencem a campanha com todas as vidas, e as vidas param de separar.
// A sobra de força aparece no modo sem fim: até onde cada uma aguenta. Antes,
// só arqueiras ia tão longe quanto a mistura, porque os níveis da Patrulheira
// (até 4 flechas por disparo) rendiam mais por ouro que uma torre nova.
{
  const TETO = 90;
  const media = nome => [1, 2, 3].map(s => resistencia(nome, s, TETO)).reduce((a, b) => a + b) / 3;
  const mista = media('razoavel'), arqueiras = media('so-arqueiras');
  console.log('Resistência no modo sem fim: mistura ' + mista.toFixed(1) + ' · só arqueiras ' + arqueiras.toFixed(1));
  assert.ok(mista >= arqueiras + 5, 'a mistura aguenta mais que só arqueiras (' + mista.toFixed(1) + ' × ' + arqueiras.toFixed(1) + ')');
}

{
  // Depois da vitória, o modo sem fim segue da onda 21, com relíquia do chefe da 20.
  const api = carregarJogo(1);
  const st0 = api.st();
  assert.equal(st0.mode, 'campanha');
  // Atalho: pula para a onda 20 já vencida.
  for (let w = 1; w <= api.CAMPAIGN_WAVES; w++) {
    api.startWave(api.agora());
    for (let i = 0; i < 4000 && api.st().phase === 'wave'; i++) {
      for (const e of api.st().enemies) e.hp = 0;
      api.passo();
    }
    if (api.st().relicOffer) api.takeRelic(api.st().relicOffer[0]);
  }
  assert.equal(api.st().phase, 'victory', 'campanha vencida depois da onda 20');
  api.continueEndless();
  const st = api.st();
  assert.equal(st.mode, 'semfim');
  assert.equal(st.phase, 'build');
  assert.equal(st.wave, api.CAMPAIGN_WAVES + 1);
  assert.ok(st.nextWave && st.relicOffer, 'onda 21 na prévia e relíquia do chefe da 20');
  console.log('Vitória e modo sem fim OK');
}
