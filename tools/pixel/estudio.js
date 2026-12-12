// -----------------------------------------------------------------------------
// Bastion Line — estúdio de pixel art: modelo 3D → sprite
//
// Renderiza um objeto three.js numa projeção oblíqua de RPG visto de cima e
// reduz a imagem a pixels da paleta:
//
//   1. câmera ortográfica olhando reto para baixo, com um cisalhamento na
//      matriz de projeção (matrizProjecao): a altura sobe na tela ky casas
//      por casa e a profundidade do chão encolhe para a. Com a = 1 o chão fica
//      sem distorção (a casa é um quadrado de PPU pixels), o que torres e
//      cenário usam; personagens usam a < 1 para mostrar mais a frente. A
//      inclinação lateral (kx) existe mas fica em 0: testada, fazia a figura
//      em pé parecer estar caindo;
//   2. luz ambiente fraca e um sol forte, de cima e da esquerda, em materiais
//      toon de três tons: o volume vira faixas, não degradê;
//   3. renderização a SS× a resolução final; cada pixel final é o voto de
//      maioria dos seus SS×SS subpixels já quantizados para a paleta. Sem
//      média: a borda entre duas cores escolhe uma delas em vez de criar uma
//      terceira cor borrada;
//   4. passada de profundidade: onde uma parte passa na frente de outra (o
//      braço diante do tronco), o pixel de trás escurece dois degraus. São as
//      linhas internas que separam as partes de um boneco de uma cor só;
//   5. contorno escuro de um pixel por fora da silhueta (contornar, que
//      bake.js aplica depois de juntar os quadros).
//
// O renderer 2D (js/render2d/) não importa este módulo: ele só desenha as
// folhas prontas, e a altura de voo usa a mesma conta com ky = 1.
// -----------------------------------------------------------------------------
import * as THREE from '../../vendor/three/three.module.min.js';
import { PALETA, CONTORNO, criarQuantizador } from './paleta.js';

/** Pixels por célula do tabuleiro (1 célula = 1 unidade de mundo). */
export const PPU = 32;

const ALTURA_CAMERA = 50;

/**
 * Matriz da projeção no espaço da câmera (que olha para baixo, com o norte
 * para cima da tela). Ponto de mundo (X, Y, Z) vai para a tela em
 * (X − kx·Y, a·Z − ky·Y), em células. Com a = 1 o chão fica sem distorção,
 * casando com a grade; com a < 1 o topo das coisas encolhe e a frente
 * aparece mais, como nos personagens dos RPGs de visão de cima. A
 * profundidade continua sendo a altura, o que mantém a oclusão correta para
 * qualquer uma dessas direções de projeção (todas descem do alto).
 */
export function matrizProjecao({ kx = 0, ky = 1, a = 1 }) {
  const H = ALTURA_CAMERA;
  return new THREE.Matrix4().set(
    1, 0, -kx, -kx * H,
    0, a, ky, ky * H,
    0, 0, 1, 0,
    0, 0, 0, 1
  );
}

/** Pixel do quadro onde cai o ponto de mundo (x, y, z), dado o pixel âncora do chão (0, 0, 0). */
export function projetarPonto(x, y, z, { kx = 0, ky = 1, a = 1 }, ax, ay) {
  return { px: ax + (x - kx * y) * PPU, py: ay + (a * z - ky * y) * PPU };
}

/** Giro (rotation.y) para cada direção: os modelos olham para +z, que é o sul (a frente da tela). */
export const GIRO = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };

export function criarEstudio({ ss = 6, cobertura = 0.4, limiarLinha = 0.12 } = {}) {
  const quantizar = criarQuantizador(PALETA);

  const canvasGL = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({
    canvas: canvasGL,
    antialias: false,              // o antisserrilhado aqui é o voto de maioria
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true
  });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const cena = new THREE.Scene();
  // Luz ambiente fraca e sol forte: o contraste entre a face iluminada e a da
  // sombra precisa atravessar dois ou três degraus da paleta, senão o volume
  // some e cada material vira uma mancha de uma cor só.
  cena.add(new THREE.HemisphereLight(0xe4e8ff, 0x3b3346, 0.7));
  const sol = new THREE.DirectionalLight(0xfff0d2, 3.0);
  sol.position.set(-3.2, 5, 2.4);  // de cima, da esquerda e um pouco da frente
  cena.add(sol);

  const camera = new THREE.OrthographicCamera();
  camera.position.set(0, ALTURA_CAMERA, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const orto = new THREE.Matrix4();

  // Três tons por material: sombra, meio e luz.
  const tons = new Uint8Array([70, 150, 255]);
  const gradiente = new THREE.DataTexture(tons, tons.length, 1, THREE.RedFormat);
  gradiente.minFilter = THREE.NearestFilter;
  gradiente.magFilter = THREE.NearestFilter;
  gradiente.generateMipmaps = false;
  gradiente.needsUpdate = true;

  const leitor = document.createElement('canvas');
  const lctx = leitor.getContext('2d', { willReadFrequently: true });
  const toonDe = new Map();
  const profundidadeDe = new Map();
  const escuro = tabelaEscurecer(2);

  // Passada de profundidade: a faixa de alturas do cenário (−1,5 a 6 células)
  // cabe nos 256 tons de cinza, ~0,03 célula por tom.
  const PERTO = ALTURA_CAMERA - 6, LONGE = ALTURA_CAMERA + 1.5;
  const limiarCinza = Math.round(limiarLinha / ((LONGE - PERTO) / 255));

  /** Troca os materiais por toon de três tons, preservando cor, textura e emissão. */
  function toonificar(raiz) {
    raiz.traverse(o => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      const converter = m => {
        if (!m || m.isMeshToonMaterial) return m;
        let t = toonDe.get(m);
        if (!t) {
          const recorte = m.transparent || m.alphaTest > 0;
          t = new THREE.MeshToonMaterial({
            color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
            map: m.map || null,
            gradientMap: gradiente,
            emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
            emissiveMap: m.emissiveMap || null,
            emissiveIntensity: m.emissiveIntensity === undefined ? 1 : m.emissiveIntensity,
            vertexColors: !!m.vertexColors,
            alphaTest: recorte ? 0.5 : 0,
            side: m.side,
            transparent: false
          });
          toonDe.set(m, t);
        }
        return t;
      };
      o.material = Array.isArray(o.material) ? o.material.map(converter) : converter(o.material);
    });
  }

  function materialProfundidade(m) {
    let d = profundidadeDe.get(m);
    if (!d) {
      d = new THREE.MeshDepthMaterial({
        depthPacking: THREE.BasicDepthPacking,
        // Folhas recortadas por textura: o recorte vale também na profundidade.
        map: m.alphaTest > 0 ? m.map : null,
        alphaTest: m.alphaTest,
        side: m.side
      });
      profundidadeDe.set(m, d);
    }
    return d;
  }

  function trocarParaProfundidade(raiz, ligar) {
    raiz.traverse(o => {
      if (!o.isMesh) return;
      if (ligar) {
        o.userData.materialCor = o.material;
        o.material = Array.isArray(o.material) ? o.material.map(materialProfundidade) : materialProfundidade(o.material);
      } else {
        o.material = o.userData.materialCor;
        delete o.userData.materialCor;
      }
    });
  }

  function ler(W, H) {
    leitor.width = W;
    leitor.height = H;
    lctx.clearRect(0, 0, W, H);
    lctx.drawImage(canvasGL, 0, 0);
    return lctx.getImageData(0, 0, W, H).data;
  }

  /**
   * Renderiza o objeto num quadro de w×h pixels finais cujo pixel (ax, ay) é o
   * chão sob a origem do objeto. Devolve índices da paleta (−1 = transparente),
   * já com as linhas internas onde uma parte passa na frente de outra.
   */
  function renderizar(objeto, { w, h, ax, ay }, projecao, { linhas = true } = {}) {
    const W = w * ss, H = h * ss;
    if (canvasGL.width !== W || canvasGL.height !== H) renderer.setSize(W, H, false);
    const proj = matrizProjecao(projecao);
    const esq = -ax / PPU, dir = (w - ax) / PPU, cima = ay / PPU, baixo = (ay - h) / PPU;

    cena.add(objeto);
    objeto.updateMatrixWorld(true);

    orto.makeOrthographic(esq, dir, cima, baixo, 0.1, 200);
    camera.projectionMatrix.multiplyMatrices(orto, proj);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.render(cena, camera);
    const cor = ler(W, H);

    let prof = null;
    if (linhas) {
      trocarParaProfundidade(objeto, true);
      orto.makeOrthographic(esq, dir, cima, baixo, PERTO, LONGE);
      camera.projectionMatrix.multiplyMatrices(orto, proj);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      renderer.render(cena, camera);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      prof = ler(W, H);
      trocarParaProfundidade(objeto, false);
    }
    cena.remove(objeto);

    const r = reduzir(cor, prof, w, h);
    return linhas ? linhasInternas(r.ind, r.prof, w, h) : r.ind;
  }

  /**
   * Voto de maioria: cada pixel final fica com a cor da paleta mais frequente
   * nos seus subpixels. A profundidade do pixel é a do subpixel mais próximo
   * da câmera: numa borda, a parte da frente é quem manda.
   */
  function reduzir(dados, prof, w, h) {
    const ind = new Int16Array(w * h).fill(-1);
    const profundidade = new Uint8Array(w * h);
    const votos = new Uint16Array(PALETA.length);
    const tocados = [];
    const W = w * ss;
    const minimo = Math.ceil(ss * ss * cobertura);
    for (let oy = 0; oy < h; oy++) {
      for (let ox = 0; ox < w; ox++) {
        let opacos = 0, perto = 0;
        tocados.length = 0;
        for (let sy = 0; sy < ss; sy++) {
          let i = ((oy * ss + sy) * W + ox * ss) * 4;
          for (let sx = 0; sx < ss; sx++, i += 4) {
            if (dados[i + 3] < 128) continue;
            const k = quantizar(dados[i], dados[i + 1], dados[i + 2]);
            if (votos[k]++ === 0) tocados.push(k);
            opacos++;
            // BasicDepthPacking grava 1 − z: cinza maior é mais perto.
            if (prof && prof[i] > perto) perto = prof[i];
          }
        }
        if (opacos >= minimo) {
          let melhor = -1, mais = 0;
          for (const k of tocados) if (votos[k] > mais) { mais = votos[k]; melhor = k; }
          ind[oy * w + ox] = melhor;
          profundidade[oy * w + ox] = perto;
        }
        for (const k of tocados) votos[k] = 0;
      }
    }
    return { ind, prof: profundidade };
  }

  /** Escurece o pixel que fica logo atrás de uma parte mais próxima: desenha o braço por cima do tronco. */
  function linhasInternas(ind, prof, w, h) {
    const saida = ind.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (ind[p] < 0) continue;
        const d = prof[p] + limiarCinza;
        if ((x > 0 && ind[p - 1] >= 0 && prof[p - 1] > d) ||
            (x < w - 1 && ind[p + 1] >= 0 && prof[p + 1] > d) ||
            (y > 0 && ind[p - w] >= 0 && prof[p - w] > d) ||
            (y < h - 1 && ind[p + w] >= 0 && prof[p + w] > d)) {
          saida[p] = escuro[ind[p]];
        }
      }
    }
    return saida;
  }

  function dispose() {
    gradiente.dispose();
    toonDe.forEach(m => m.dispose());
    profundidadeDe.forEach(m => m.dispose());
    renderer.dispose();
  }

  return { renderizar, toonificar, dispose };
}

/** Para cada cor, a mesma rampa n degraus abaixo (o contorno, se não houver rampa). */
export function tabelaEscurecer(n) {
  return PALETA.map(c => {
    if (c.rampa === 'contorno' || c.rampa === 'branco') return CONTORNO;
    const alvo = PALETA.findIndex(o => o.rampa === c.rampa && o.passo === Math.max(0, c.passo - n));
    return alvo >= 0 ? alvo : CONTORNO;
  });
}

/** Contorno de um pixel por fora da silhueta (vizinhança de 4). */
export function contornar(ind, w, h, cor = CONTORNO) {
  const saida = ind.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (ind[p] >= 0) continue;
      if ((x > 0 && ind[p - 1] >= 0) || (x < w - 1 && ind[p + 1] >= 0) ||
          (y > 0 && ind[p - w] >= 0) || (y < h - 1 && ind[p + w] >= 0)) {
        saida[p] = cor;
      }
    }
  }
  return saida;
}

/** Retângulo que contém todos os pixels opacos de todos os quadros (ou null). */
export function caixaUniao(quadros, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (const q of quadros) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (q[y * w + x] < 0) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Recorta um quadro de índices. */
export function recortar(q, w, caixa) {
  const saida = new Int16Array(caixa.w * caixa.h);
  for (let y = 0; y < caixa.h; y++) {
    for (let x = 0; x < caixa.w; x++) {
      saida[y * caixa.w + x] = q[(caixa.y + y) * w + caixa.x + x];
    }
  }
  return saida;
}

/** Pinta índices da paleta num ImageData (posição em pixels). */
export function pintar(imagem, q, w, h, dx, dy) {
  const d = imagem.data, W = imagem.width;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = q[y * w + x];
      if (k < 0) continue;
      const i = ((dy + y) * W + dx + x) * 4;
      const rgb = PALETA[k].rgb;
      d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255;
    }
  }
}
