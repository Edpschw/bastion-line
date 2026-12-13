# Bastion Line

Tower defense de faixa vertical: os invasores atravessam um campo 7×14 do portal
até o bastião, e você ergue torres pelo caminho para segurá-los.

Jogue abrindo `index.html` — é um único arquivo estático, sem build.

## Sistemas de jogo

| Sistema | Onde | Nota |
|---|---|---|
| **Status** | `applyStatus` / `tickStatus` | `e.status[tipo] = {fim, poder, stacks, fonte}`. `refresh` renova e mantém o mais forte; `add` empilha até um teto. Produtores hoje: Gélida (slow), Piromante (burn). `stun`, `poison`, `bleed` e `armorBreak` já funcionam, à espera das torres que os produzem. |
| **Terra / ar** | `canHit`, `UNIT_BASE[].targets` | Voadores traçam rota reta e ignoram o labirinto. A Milícia é corpo a corpo e não alcança o ar — a loja e a ficha da torre dizem isso, porque é regra de balanceamento e não pode ser invisível. |
| **Inimigos atacantes** | `ENEMY_BASE[].attacker` | Só criaturas marcadas param a marcha para destruir torres. O resto corre para o bastião. A torre derrubada vira ruína (`destroyUnit`): sai de combate, mas continua ocupando a casa e bloqueando a rota, e volta inteira, com nível e ramo, no fim da onda (`restoreRuins`). Sobreviventes são reparadas entre ondas. A pressão vale dentro da onda, sem virar bola de neve. |
| **Rota e labirinto** | `buildField`, `pathCells`, `refreshRoutes` | Os inimigos de terra seguem o caminho mais curto do portal (coluna 3) ao bastião, contornando torres. Toda obra pronta ou removida recalcula a rota de quem já está andando. `buildProblem()` recusa obra que fecharia a passagem, prenderia um inimigo ou cairia em cima dele. A trilha aparece no chão, com a rota nova em verde quando a obra em vista a muda e em vermelho quando a fecharia. Armadilha não bloqueia. |
| **Fila de obras** | `orderBuild`, `cancelOrder` | O pedido cobra o ouro na hora e reserva a casa; o Mestre de Obras atende em ordem de chegada. Cancelar devolve tudo. O canteiro aparece como a torre translúcida, mais firme conforme a obra avança. |
| **Criaturas** | `ENEMY_BASE` | Cada uma carrega uma função estratégica (GDD §18), declarada como dado e não como código especial: `flying`, `attacker`, `splitInto`, `regen`, `immune`, `aura`. Tipo novo precisa de modelo em `ENEMY_BUILDERS` (`js/render3d/actors.js`), senão aparece como goblin. |
| **Composição de ondas** | `WAVE_THEMES` | Receitas com pesos e onda mínima, em vez de um tipo em destaque mais goblins. É o que permite expressar "incursão aérea" ou "coluna blindada". |
| **Campanha** | `CAMPAIGN`, `generateWave`, `winCampaign` | 20 ondas fixas, iguais em toda partida: a receita de cada onda está em `CAMPAIGN` e a composição sai de um sorteio com semente própria por onda. Chefes nas ondas 5, 10 e 15, e a 20 é o assalto final com dois chefes. Vencer a 20 abre a tela de vitória, com estrelas pelas vidas (3 com todas, 2 com 12 ou mais, 1 com menos) e recorde em `localStorage` (`bastionline_campanha`). Dali dá para seguir no modo sem fim, com o sorteio antigo, a partir da onda 21. |
| **Prévia da onda** | `nextWave`, `refreshWavePreview` | A próxima onda é montada já na construção, e a barra de fase mostra retrato e quantidade de cada tipo, com o chefe destacado e o selo "novo" na estreia de cada criatura. Durante a onda, a barra mostra quantos de cada ainda vão sair do portal. Estreia e chefe também aparecem em aviso. |
| **Ficha do inimigo** | `enemyTraits`, `enemyCounters`, `refreshEnemyPanel` | Clicar num retrato da prévia ou num inimigo no tabuleiro abre a ficha: vida (ao vivo, se estiver em campo), armadura, velocidade, ouro, vidas que tira, cada habilidade explicada com os números do jogo e o que funciona contra ele. A ficha lê os mesmos dados das regras. Habilidade nova em `ENEMY_BASE` precisa de uma linha em `enemyTraits()`, e o teste falha sem ela. |

### Torres

As oito do GDD têm 5 níveis, e cada nível é uma forma 3D (básica, evoluída,
avançada, épica e suprema). O nível 2 escolhe um dos dois ramos; os níveis 3, 4
e 5 trazem habilidades novas e também melhoram vida, dano, alcance e cadência.
`TOWER_LEVELS` guarda as habilidades e `getBaseStats()` calcula os atributos. A
arte 3D usa paletas e silhuetas distintas por ramo, inspiradas no plano visual
da conversa.

Antes eram 20 níveis: os marcos 5, 10, 15 e 20 e, entre eles, 15 compras de
"Aprimorar" com ganho pequeno. Os 5 níveis de hoje têm os atributos e as
habilidades daqueles marcos. `tests/tower-levels.test.js` cobra que todo nível
dê mais de 15% de dano por segundo ou uma habilidade nova.

| Torre | Função | Ramos |
|---|---|---|
| Milícia | corpo a corpo, só terra | Guardião / Guerreiro |
| Arqueira | dano físico a distância | Patrulheira / Franco-atiradora |
| Mago | dano em área | Piromante (queima) / Arcanista |
| Gélida | lentidão | Eterna / Cristalina |
| **Bobina** | dano elétrico | Corrente (salta entre inimigos) / Canhão (alvo único, atordoa) |
| **Druida** | suporte | Guardiã do Bosque (cura torres) / Praga (veneno e quebra de armadura) |
| **Armadilha** | controle de rota | Tóxica / Explosiva |
| **Necromante** | invocação | Lich (magia) / Senhor da Morte (exército) |

Duas delas fogem do molde:

- A **Armadilha** é `walkable`: ocupa a célula mas não fecha a rota. É o que
  separa armadilha de muro — o inimigo passa por cima, e é aí que ela dispara.
  Como nunca bloqueia, construí-la jamais arrisca fechar o caminho.
- O **Necromante** ergue esqueletos, a única entidade que anda, briga e morre
  sem ser torre nem inimigo. Ficam presos a uma coleira em volta da torre: são
  linha de frente, não um segundo exército solto. Inimigos atacantes os incluem
  na busca de alvo, que é o que os faz valer a pena. O abate conta como
  veterania de quem os ergueu.

Aplicar um acerto passa por `hitEnemy()`: a cadeia de raios precisa repetir um
acerto por completo — armadura, perda de força por salto, todo efeito embutido —
e duplicar isso era como as duas versões iriam divergir.

A Armadilha continua `walkable` em todos os níveis. O Senhor da Morte sustenta
1/2/3/5/7 esqueletos nos níveis 1 a 5 (mais um com a relíquia Livro).

### Elenco

| Criatura | Função | Como se distingue de cima |
|---|---|---|
| Goblin / Batedor | básico / rápido | pequeno, cabeça clara |
| Lobo | extremamente rápido, em matilha | único quadrúpede: silhueta horizontal |
| Gosma → Gosminha | divide-se ao morrer | gel translúcido que saltita |
| Orc | muita vida, ataca torres | massa e tronco curvado |
| Cavaleiro Esqueleto | armadura, ataca torres | osso e aço, capa |
| Troll | regenera fora de combate | alto, corcunda, braços até o chão |
| Golem | armadura alta, imune a slow, ataca torres | blocos empilhados, fendas acesas |
| Xamã | amaldiçoa torres por perto | manto cônico, anel roxo no chão |
| Harpia | voadora barata | asas longas, sombra deslocada |
| Dragão de Cristal | chefe voador | maior, asas batendo |

### Relíquias

Seis bênçãos globais (GDD §23). A cada onda de chefe vencida o jogo oferece três
ainda não tomadas, e o relógio da construção fica suspenso enquanto a escolha
está aberta — recompensa não pode custar tempo de preparo.

| Relíquia | Efeito |
|---|---|
| Flechas Ardentes | +20% de dano das torres físicas (Milícia, Arqueira, Armadilha) |
| Cristal Arcano | +15% de dano mágico (Mago, Gélida, Bobina, Druida, Necromante) |
| Núcleo Gélido | +15% de duração da lentidão |
| Livro do Necromante | +1 esqueleto invocado |
| Tesouro do Rei | +10% de ouro recebido |
| Coração de Ferro | +20% de vida da Milícia |

Não são casos especiais espalhados pelo código: viram multiplicadores que os
cálculos existentes consultam, e por isso uma relíquia nova é uma linha em
`RELICS` mais um caso em `relicMult()`. Todo ouro passa por `ganharOuro()`, para
o Tesouro do Rei valer em abate, renda passiva, bônus de onda e chamada
antecipada — sem isso ele pegaria só em algumas fontes.

### Chefes

Um a cada cinco ondas, em rodízio fixo, para o jogador poder se preparar.
Cada um carrega uma mecânica própria — chefe não é inimigo comum com a vida
inflada (GDD §20).

| Chefe | Ondas | Mecânica |
|---|---|---|
| Senhor da Guerra | 5, 20, 35… | convoca orcs e **acelera os aliados por perto** |
| Dragão Ancião | 10, 25… | voa, **troca de coluna no meio da travessia**, imune a fogo |
| Rei da Morte | 15, 30… | convoca cavaleiros, enfraquece torres e **ergue de volta o que você já matou** |

A ressurreição lê uma lista curta de caídos (`fallen`, no máximo 12) e devolve o
inimigo com metade da vida e 40% do ouro — senão o Rei vira fonte infinita de
renda em vez de ameaça.

### Ocultação

O **Assassino** alterna entre oculto e visível. Enquanto oculto nenhuma torre
consegue mirá-lo, então ele só leva dano em janelas — o que favorece cadência
alta sobre golpe pesado. A **Armadilha** é a exceção: dispara por contato e não
por mira (`ignoresCloak`), o que a torna o contra-ataque específico dele.

O Xamã não bate em torre: a maldição é um efeito de presença recalculado por
frame, então sai de cena e o efeito some junto — não precisa de status com
duração. O anel no chão desenha o alcance verdadeiro da aura.

Ao vender uma torre use sempre `removeUnit()`; a derrubada em combate passa por
`destroyUnit()`. As duas chamam `leaveCombat()`: quem a estivesse atacando
precisa soltar o alvo, senão o inimigo fica parado batendo num fantasma que
nunca morre. Só `removeUnit()` libera a casa e recalcula a rota; a ruína segue
bloqueando.

### Equilíbrio

As constantes ficam juntas no bloco de dados de `index.html`, cada uma com
comentário do porquê:

| Constante | Valor | Efeito |
|---|---|---|
| `WAVE_HP`, `WAVE_HP2`, `BOSS_HP` | 0,2 · 0,08 · 0,55 | vida dos inimigos cresce em curva quadrática (onda 20 ≈ ×33); chefe com 55% disso |
| `BRANCH_CARRY`, `BRANCH_HP` | 1,75 · 1,45 | o dano dos ramos é a tabela × 1,75; a vida nunca cai abaixo de 1,45 × a da torre base |
| `TIER3_GROWTH` | +37,5% / +75% de vida, +32,5% / +65% de dano | o que os níveis 4 e 5 somam à forma avançada, além das habilidades |
| `LEVEL_COST` | 2,7 · 6,4 · 17 · 21,4 × o preço base | custo dos níveis 2 a 5 (mais o tier2/tier3 do ramo nos níveis 2 e 3); evoluir rende menos por ouro que torre nova, para o labirinto valer a pena |
| `MAGIC_ARMOR`, `ARMOR_FLOOR` | 0,5 · 0,25 | dano mágico enxerga metade da armadura; nenhum acerto passa abaixo de 25% do bruto |
| alcance corpo a corpo | 62–68 | maior que a distância da casa vizinha até o meio do corredor, senão a Milícia não acerta quem passa ao lado |
| `spawns.max` dos chefes | 4 e 3 | teto de invocações por chefe |

O simulador (`tests/simulador.mjs`) roda o jogo em Node, sem tela, com sorteio
fixo, e joga estratégias prontas: `nada`, `razoavel` (serpentina com torres
variadas e evolução), `so-arqueiras` e `sem-labirinto` (corredor). `node
tests/simulador.mjs` resume todas em várias sementes; `node tests/simulador.mjs
razoavel 1 2` mostra onda a onda. `resistencia()` joga a campanha e segue no
modo sem fim até cair, para comparar estratégias que vencem a campanha com todas
as vidas. `BASTION_HTML` aponta para uma cópia
modificada do jogo, para testar um ajuste antes de aplicá-lo.

`node tests/equilibrio.test.mjs` transforma isso em meta: não construir nada
perde até a onda 3, a estratégia razoável vence a campanha em todas as sementes
e perde no máximo 5 vidas na onda 5, o labirinto rende bem mais vidas que o
corredor, e misturar torres rende mais que usar só arqueiras: as duas vencem a
campanha com as 20 vidas, então a comparação é até onde cada uma aguenta no modo
sem fim (a mistura passa da onda 90; só arqueiras cai perto da 80). O mesmo teste
cobre as regras de fila, rota, ruína, derrota e invocação, a campanha fixa (a
mesma em qualquer semente), a prévia fiel (nasce o que foi anunciado), a vitória
com o modo sem fim e a ficha de todo inimigo.

A ordem dos temas da campanha foi escolhida com o simulador. Os chefes vêm com
tropa leve: o Rei da Morte com orcs ressuscitava a tropa que derrubava torres e
nenhuma estratégia passava da onda 15, e os lobos junto do primeiro chefe eram
um pico que nenhuma defesa mista segurava. Hoje a estratégia razoável vence com
as 20 vidas, mas com torres caindo em várias ondas, e o corredor cai na 16.

Achados do simulador:

- Num tabuleiro de 7 colunas, com o alcance atual das torres, o corredor chega
  perto do labirinto. O labirinto compensa com folga, mas essa margem depende do
  alcance e do tamanho do tabuleiro.
- Só arqueiras ia tão longe quanto a mistura de torres. A suspeita era a
  Franco-atiradora (perfura armadura e tem o maior alcance), mas o simulador
  apontou a Patrulheira: com 2, 3 e 4 flechas por disparo nos níveis 3 a 5,
  cada evolução dela rendia mais dano por ouro que erguer uma torre nova. A
  Vendaval (nível 3) caiu de 11 para 9 de dano por flecha; tirar perfuração da
  Franco-atiradora quase não mudou nada.
- Ao trocar os 20 níveis por 5 com a soma antiga dos preços, o corredor passou
  a vencer a campanha: sem os passos fracos de "Aprimorar", todo ouro de
  evolução rende. Por isso os níveis ficaram mais caros (1,3× a soma antiga no
  nível 2 e 1,6× nos níveis 3 a 5).
- O robô ergue torres na hora e não erra, e o labirinto dele passa da onda 90 no
  modo sem fim, tanto com 5 quanto com os antigos 20 níveis. Para uma pessoa a
  campanha é bem mais dura.

## Como o jogo é desenhado

O visual principal é **pixel art visto de cima**, em `js/render2d/` (ver
[Visual pixel](#visual-pixel)): mais legível no celular, e o tabuleiro inteiro
cabe na tela. Com `?visual=3d` no endereço entra o renderer **3D** (WebGL via
three.js, em `js/render3d/`), com a mesma interface; sem módulos ES ou WebGL, o
tabuleiro dá lugar a um aviso explicando o que falta. `?visual=pixel` continua
aceito, para os endereços antigos. Os dois usam os mesmos modelos: os sprites
do pixel são assados a partir dos GLB do 3D.

O **núcleo do jogo vive em `index.html`** e roda inteiramente em coordenadas
lógicas 2D (pixels, tabuleiro de 378×756). Ele não sabe que existe 3D: expõe
`window.BastionLine` e o renderer apenas *lê* esse estado a cada frame. Isso
mantém regras e apresentação separadas.

```
index.html  ──readState()──▶  js/render3d/index.js  ──▶  cena three.js
     ▲                                 │
     └──── screenToLogical() ◀─────────┘   (raycast: tela → célula)
```

### Arquivos do renderer 3D

| Arquivo | Responsabilidade |
|---|---|
| `core.js` | paleta, cache de geometrias/materiais, conversão de coordenadas |
| `siegeWorld.js` | céu, luzes, terreno contínuo, floresta, acampamentos, portal e bastião |
| `towerModels.js` | GLB sob demanda, cache, clones, pivôs e descarte de recursos |
| `towerArchitecture.js` | oito estruturas procedurais próprias usadas durante carregamento ou falha de um GLB |
| `actors.js` | ocupantes, inimigos, Mestre de Obras e animações |
| `fx.js` | projéteis, impactos e partículas (pools pré-alocados) |
| `overlay.js` | barras de vida, dano e galões, em canvas 2D por cima da cena |
| `marcas.js` | trilha dos inimigos no chão, casa marcada e entulho das ruínas |
| `index.js` | câmera, sincronização com o estado do jogo e entrada |

As torres usam **72 modelos GLB detalhados**, versionados em
`assets/towers/detailed/`: oito bases e 16 ramos nos marcos 5, 10, 15 e 20.
O loader carrega cada variante sob demanda, compartilha geometria/material e
mantém a torre procedural visível enquanto o arquivo carrega ou se a rede falhar.
Mira e recuo movem apenas o equipamento; os disparos partem do marcador
`muzzle`, e as barras de vida acompanham a altura real. Inimigos e cenário
continuam procedurais.
O visual de campanha usa pedra esculpida, madeira escura, bronze, tecido e cores
de ramo em silhuetas distintas. O terreno é contínuo, com a grade jogável
gravada no chão, portão em ruínas, bastião fortificado, acampamentos, bosque e
estandartes. A interface tem linguagem de mesa de comando. Para comparar as
cinco formas de cada especialização, abra `tests/tower-gallery.html`.

### Câmera

Calcada na de *Warcraft III*, cujos padrões são ângulo de ataque **304**, campo
de visão **70** e distância ao alvo **1650** (≈ 12,9 tiles de 128 unidades). Em
WC3, 360° é a horizontal e 270° aponta direto para baixo — então 304° equivale a
**56° acima do horizonte**, que é a inclinação usada aqui.

O que dá o "olhar de RTS" não é a inclinação, e sim o **campo de visão largo com
a câmera perto**: a perspectiva diverge e o tabuleiro deixa de parecer maquete.
`fitCamera()` faz busca binária pela distância que enquadra o tabuleiro na tela
atual, e chega sozinha a ~10 células — mesma ordem de grandeza do WC3.

### Controles de câmera

No arranjo que Warcraft III e Age of Empires usam: **a roda dá zoom**, e quem
anda pelo mapa são teclas e arrasto.

| Gesto | Ação |
|---|---|
| Roda do mouse / pinça | zoom, mantendo sob o cursor o ponto que já estava lá (como o AoE) |
| WASD | mover (as setas são do Mestre de Obras) |
| Arrastar com botão direito ou do meio | mover |
| Dois dedos | mover e dar zoom |
| `Home` | reenquadrar o tabuleiro inteiro |
| `+` / `−` | zoom pelo teclado |

Para construir, clique numa casa vazia e escolha a torre na loja ou pelas
teclas 1 a 8. Com uma torre escolhida antes (tecla ou carta sem casa marcada),
cada clique faz um pedido, até `Esc` ou o botão direito. Clicar num canteiro
abre a ficha dele, com o botão de cancelar, que devolve o ouro.

As **setas** andam livremente com o Mestre de Obras pelo tabuleiro. Enquanto
estão apertadas a fila de obras espera; soltou, ele volta a ela. Obra já
começada não é largada no meio.

O WC3 clássico vai de 1250 a 1650 de distância — só 0,76× para dentro, e o
padrão já é o mais afastado. Aqui a visão inicial também é a mais afastada, mas
a faixa é mais generosa à moda do AoE. O limite de afastamento não é um número
escolhido a dedo: é a distância em que o tabuleiro inteiro cabe, dividida pela
da janela padrão, o que mantém o limite certo em qualquer proporção de tela.

Não há rolagem de borda, que os dois jogos têm. Neles a interface é uma barra
sólida que barra o ponteiro; aqui os painéis flutuam sobre o tabuleiro, e a
câmera sairia andando toda vez que o jogador fosse até a loja.

O botão direito serve a duas coisas: parado, cancela a construção; arrastando, é
câmera. No Chrome o `contextmenu` dispara no *pressionar*, antes de existir
qualquer arrasto, então o menu é sempre engolido e quem decide é o soltar — o
renderer avisa o jogo via `cancelPlacing()`.

### Desempenho

A cena mede o tempo médio de frame e desce de degrau sozinha quando o aparelho
não sustenta ~18 fps: primeiro reduz resolução e mapa de sombra, depois desliga
as sombras. Só desce, nunca sobe — voltar atrás causaria oscilação visível.

### Visual pixel

É o visual que o `index.html` carrega por padrão (`js/render2d/`). Começou como
protótipo para avaliar um visual de RPG em pixel art visto de cima e virou o
principal em 2026-12. A arte é própria: não copia sprites,
mapa nem identidade de nenhum jogo. A regra é a mesma do 3D: o renderer 2D tem a
interface dele (`mount`, `render`, `resize`, `screenToLogical`, `dispose`) e só
lê `readState()`.

Os sprites saem dos próprios modelos 3D, pelo pipeline de `tools/pixel/`:

1. `receitas.js` lista o que assar: personagem (animações em 4 direções), GLB de
   torre, peça de natureza ou montagem feita de caixas (muralha, portão, portal).
2. `estudio.js` renderiza cada quadro com uma câmera ortográfica de cima e um
   cisalhamento na projeção: a altura sobe na tela, e o chão de torres e
   cenário não distorce. A luz é toon de três tons, a renderização é a 6× a
   resolução final, e cada pixel final é o voto de maioria dos subpixels já
   reduzidos à paleta fixa de `paleta.js` (72 cores em rampas OKLCH). Uma
   passada de profundidade escurece a borda de trás onde uma parte passa na
   frente de outra, e um contorno escuro fecha a silhueta. As torres saem
   giradas 45°, para mostrarem duas faces em vez de uma fachada chapada.
3. `chao.js` desenha os ladrilhos de 32 px direto na paleta: textura fotográfica
   reduzida a 32 px vira ruído.
4. `node tools/pixel/exportar.mjs` abre `tools/pixel/bake.html` num Chrome sem
   janela (precisa do Google Chrome instalado) e grava os PNG e o `atlas.json`
   em `sprites/pixel/`, com o hash de cada folha. O renderer põe o hash na URL,
   então não há versão de sprite para subir à mão. `--previa DIR` grava também
   pranchas ampliadas 4× para conferir. Para só olhar, sirva por HTTP e abra
   `tools/pixel/bake.html?zoom=3` (`&so=chave1,chave2` filtra as receitas).

O renderer desenha numa tela de 32 px por casa e amplia por um fator inteiro,
sem suavização. Quando o inteiro desperdiçaria espaço demais, usa um
fracionário: em tela de alta densidade, direto (cada pixel da arte varia no
máximo 1 pixel físico); em tela comum, amplia por inteiro e reduz com filtro,
para todos os pixels terem o mesmo tamanho.

Todos os personagens e torres têm sprite próprio, gerado das receitas:

- os 15 inimigos, com o modelo, a cor e o tamanho do elenco 3D (`ENEMY_CAST`,
  escalado pelo raio de cada um, como no 3D): os chefes saem grandes do
  próprio modelo, não ampliados;
- o esqueleto do Necromante e o Mestre de Obras em cada vocação;
- as 72 formas de torre (base mais 2 ramos × níveis 2 a 5).

Se faltar um sprite, o renderer cai no Goblin recolorido ou na torre base com
pontos de nível. `node tests/pixel.test.mjs` cobra que nenhum falte e que o raio
de cada inimigo no pipeline seja o do jogo. Para converter um modelo novo,
acrescente a receita e rode o exportador (cerca de 2 minutos).

## Dependências

- [three.js](https://threejs.org) r169, versionado em `vendor/three/` (MIT).
  Está no repositório de propósito: o jogo é publicado como HTML estático e não
  deve depender de CDN em tempo de execução. Ver `vendor/three/README.md`.

## Outros diretórios

- `sprites/` — ilustrações pintadas (geradas pelo Codex, 200 px, fundo transparente):
  `enemies/` (um retrato por tipo: o rosto do aviso de onda),
  `towers/` (ícones do menu de construção e do painel de seleção) e `builder/`
  (Peão e as 4 vocações). Os originais em alta resolução ficam em `art-src/`,
  fora do git; para trocar uma imagem, gere em alta, guarde lá e reduza com
  `sips -Z 200`.
- `assets/characters/` — personagens animados (esqueleto + clipes), todos CC0:
  `kaykit/` (Kay Lousberg, Adventurers e Skeletons; licenças junto) e `quaternius/`
  (origem em `SOURCES.txt`). Os KayKit foram enxugados para só os clipes usados com
  `scripts/strip_glb_anims.py`; os originais completos ficam em `art-src/`. O elenco
  (qual modelo veste cada inimigo e cada vocação) fica em `js/render3d/characters.js`.
- `assets/terrain/` — texturas pintadas do terreno (geradas pelo Codex, contínuas).
- `assets/nature/` — árvores, arbustos, pedras e flores estilizados (Quaternius, CC0;
  origem em `SOURCES.txt`), com as texturas embutidas reduzidas para 512 px por
  `scripts/shrink_glb_textures.py`. Os originais ficam em `art-src/`.
- `sprites/pixel/` — folhas de sprites e `atlas.json` do visual pixel, gerados por
  `node tools/pixel/exportar.mjs` (não edite à mão). O pipeline fica em `tools/pixel/`.
- `godot/` — protótipo paralelo em Godot 4.7, seguindo o mesmo GDD.
- `godot-web/` — build web do protótipo Godot.
- `Fantasy_Tower_Defense_GDD_Claude.md` — documento de design.

### Verificar os modelos detalhados

Execute `node tests/tower-levels.test.js` e `node tests/tower-models.test.mjs`
(o equilíbrio tem teste próprio, descrito em "Equilíbrio").
O segundo teste carrega os 72 GLB e cobre mapeamento, pivôs, prévia de
construção, falha de download, descarte durante carregamento e cache.
Use um servidor HTTP local e abra `tests/tower-gallery.html` para inspecionar
as cinco formas visuais. A galeria informa quantos GLB foram carregados.

`node tests/pixel.test.mjs` cobre o visual pixel: a paleta, a matriz de
projeção contra a fórmula documentada, o atlas exportado contra as receitas
(tamanho das folhas, hash, PNG órfão) e contra o que `js/render2d/` pede, e a
versão de cache do renderer 2D.
