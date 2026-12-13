const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
const data = html.slice(html.indexOf('var UNIT_BASE='), html.indexOf('var ENEMY_BASE='));

function sourceOf(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  const first = html.indexOf('{', start);
  let depth = 0;
  for (let i = first; i < html.length; i++) {
    if (html[i] === '{') depth++;
    if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error('Unclosed function: ' + name);
}

const context = vm.createContext({});
vm.runInContext(data + '\n' + ['getBaseStats', 'evolutionCost'].map(sourceOf).join('\n'), context);
const MAX = vm.runInContext('MAX_TOWER_LEVEL', context);
assert.equal(MAX, 5);
const dps = s => s.dmg * s.atkSpd * Math.max(1, s.multi || 1);
const HABILIDADES = ['armor','block','taunt','counter','multi','splash','berserk','crit','execute','bossBonus',
  'armorPierce','burn','deathBurst','burnBypass','chain','slowFactor','slowDur','stun','frozenBonus','attackerBonus',
  'heal','support','poison','armorBreak','summon','fragment','fastPriority','counterSplash'];

// O Mestre de Obras vive no UNIT_BASE para reaproveitar o combate, mas não é
// torre: tem escala própria de 3 estágios e 4 vocações, fora deste contrato.
const TOWER_TYPES = Object.keys(context.UNIT_BASE).filter(t => t !== 'builder');
assert.equal(TOWER_TYPES.length, 8);
for (const type of TOWER_TYPES) {
  const branches = Object.keys(context.BRANCHES[type]);
  assert.equal(branches.length, 2, type + ' has two branches');
  for (const branch of branches) {
    let anterior = null;
    for (let level = 1; level <= MAX; level++) {
      const u = { type, branch: level < 2 ? null : branch, level };
      const stats = context.getBaseStats(u);
      assert.ok(stats.hp > 0 && stats.dmg > 0 && stats.atkSpd > 0, `${type}/${branch} L${level}`);
      if (anterior) {
        assert.ok(stats.hp >= anterior.hp, `${type}/${branch} vida não cai no L${level}`);
        // Todo nível tem de valer a compra: mais dano por segundo, ou uma
        // habilidade que o anterior não tinha. Era o defeito dos 20 níveis.
        const nova = HABILIDADES.some(k => JSON.stringify(stats[k]) !== JSON.stringify(anterior[k]));
        assert.ok(dps(stats) > dps(anterior) * 1.15 || nova, `${type}/${branch} L${level} não muda nada`);
        assert.ok(context.evolutionCost({ ...u, level: level - 1 }, level, branch) > 0);
      }
      anterior = stats;
    }
    for (const nivel of [3, 4, 5]) {
      assert.equal(context.getBaseStats({ type, branch, level: nivel }).name,
        context.TOWER_LEVELS[type][branch][nivel].name);
    }
  }
}
for (const [level, max] of [[1,1],[2,2],[3,3],[4,5],[5,7]]) {
  const branch = level === 1 ? null : 'senhor';
  assert.equal(context.getBaseStats({type:'necro',branch,level}).summon.max, max);
}
assert.equal(context.UNIT_BASE.trap.walkable, true);
console.log('Tower progression: 8 types × 2 branches × 5 levels, todo nível muda a torre OK');
