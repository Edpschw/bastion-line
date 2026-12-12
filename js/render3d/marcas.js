// Marcas no chão do tabuleiro 3D: a trilha dos inimigos, a casa marcada para
// construir, o anel do inimigo com a ficha aberta e o entulho das torres em
// ruínas. Só lê o estado do jogo.
//
// A trilha é uma fila de setas achatadas que correm do portal ao bastião.
// Com uma obra em vista, a trilha nova aparece em verde por cima da atual
// (apagada); se a obra fecharia a rota, a atual fica vermelha.
import { THREE } from './core.js?v=siege-art-6';

const PASSO = 0.42;            // distância entre setas, em casas
const MAX_SETAS = 220;         // trilha máxima no 7×14 cabe com folga
const ALTURA = 0.036;          // acima do chão, abaixo do realce da casa

const COR_TRILHA = 0xf2c15a;
const COR_PREVIA = 0x9fe07a;
const COR_FECHADA = 0xe0604f;

function geometriaSeta() {
  // Divisa (">") deitada, apontando para +Z antes da rotação por instância.
  const s = new THREE.Shape();
  s.moveTo(-0.15, -0.07);
  s.lineTo(0, 0.07);
  s.lineTo(0.15, -0.07);
  s.lineTo(0.15, -0.0);
  s.lineTo(0, 0.14);
  s.lineTo(-0.15, 0.0);
  s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);     // deita no chão: o "y" da forma vira -z
  g.rotateY(Math.PI);          // ponta para +z
  return g;
}

function criarFila(scene, geo, cor) {
  const mat = new THREE.MeshBasicMaterial({
    color: cor, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_SETAS);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return mesh;
}

export function createGroundMarks(scene, map) {
  const geo = geometriaSeta();
  const atual = criarFila(scene, geo, COR_TRILHA);
  const previa = criarFila(scene, geo, COR_PREVIA);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3();
  const escala = new THREE.Vector3(1, 1, 1), eixoY = new THREE.Vector3(0, 1, 0);

  // Casa marcada: moldura que pulsa.
  const marcaMat = new THREE.MeshBasicMaterial({
    color: 0xf2c15a, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false
  });
  const marca = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.68, 4), marcaMat);
  marca.rotation.x = -Math.PI / 2;
  marca.rotation.z = Math.PI / 4;
  marca.visible = false;
  scene.add(marca);

  // Inimigo com a ficha aberta: anel vermelho no chão, que o segue.
  const alvoMat = new THREE.MeshBasicMaterial({
    color: 0xe0604f, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false
  });
  const alvo = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 32), alvoMat);
  alvo.rotation.x = -Math.PI / 2;
  alvo.visible = false;
  alvo.renderOrder = 3;
  scene.add(alvo);

  // Entulho por ruína: pedras baixas na cor da torre, escurecidas.
  const ruinas = new Map();
  const pedraGeo = new THREE.BoxGeometry(1, 1, 1);
  function criarEntulho(u) {
    const g = new THREE.Group();
    const cor = new THREE.Color(0x6e6862).lerp(new THREE.Color(u.color || '#888888'), 0.2);
    const mat = new THREE.MeshStandardMaterial({ color: cor, roughness: 0.95 });
    const pedras = [[-0.2, -0.12, 0.34, 0.2], [0.16, -0.18, 0.28, 0.16], [0.02, 0.18, 0.38, 0.14],
      [-0.24, 0.2, 0.2, 0.12], [0.24, 0.14, 0.22, 0.1]];
    for (const [x, z, l, h] of pedras) {
      const p = new THREE.Mesh(pedraGeo, mat);
      p.scale.set(l, h, l * 0.8);
      p.position.set(x, h / 2, z);
      p.rotation.y = (x * 7 + z * 13) % 1.4;
      p.castShadow = p.receiveShadow = true;
      g.add(p);
    }
    g.position.set(map.colX(u.col), 0, map.rowZ(u.row));
    scene.add(g);
    return g;
  }

  /** Espalha setas ao longo da polilinha (pontos lógicos), correndo com t. */
  function preencher(mesh, pontos, t, velocidade) {
    let n = 0;
    if (pontos && pontos.length > 1) {
      let fase = (t * velocidade) % PASSO;
      for (let i = 0; i + 1 < pontos.length && n < MAX_SETAS; i++) {
        const ax = map.x(pontos[i].x), az = map.z(pontos[i].y);
        const bx = map.x(pontos[i + 1].x), bz = map.z(pontos[i + 1].y);
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 1e-6) continue;
        q.setFromAxisAngle(eixoY, Math.atan2(dx, dz));
        let s = fase;
        for (; s < len && n < MAX_SETAS; s += PASSO) {
          pos.set(ax + dx * s / len, ALTURA, az + dz * s / len);
          m4.compose(pos, q, escala);
          mesh.setMatrixAt(n++, m4);
        }
        fase = s - len;
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  function update(state, t) {
    const emObra = !!state.routePreview || state.routeBlocked;
    const emOnda = state.phase === 'wave';
    preencher(atual, state.route, t, 0.55);
    atual.material.color.setHex(state.routeBlocked ? COR_FECHADA : COR_TRILHA);
    // Na onda a trilha recua para não competir com os inimigos.
    atual.material.opacity = state.routeBlocked ? 0.85 : emObra ? 0.22 : emOnda ? 0.28 : 0.6;
    preencher(previa, state.routePreview, t, 0.55);
    previa.material.opacity = 0.8;

    const c = state.buildCell;
    marca.visible = !!c;
    if (c) {
      marca.position.set(map.colX(c.col), 0.05, map.rowZ(c.row));
      marcaMat.opacity = 0.6 + Math.sin(t * 6) * 0.25;
    }

    const e = state.selectedEnemy;
    alvo.visible = !!e;
    if (e) {
      const k = (e.r || 11) / 11;
      alvo.position.set(map.x(e.x), 0.045, map.z(e.y));
      alvo.scale.setScalar(k * (1 + Math.sin(t * 5) * 0.06));
    }

    const vivas = new Set();
    for (const u of state.ruins || []) {
      vivas.add(u.id);
      if (!ruinas.has(u.id)) ruinas.set(u.id, criarEntulho(u));
    }
    ruinas.forEach(function (g, id) {
      if (vivas.has(id)) return;
      scene.remove(g);
      g.children.forEach(function (p) { p.material.dispose(); });
      ruinas.delete(id);
    });
  }

  function dispose() {
    for (const m of [atual, previa]) { scene.remove(m); m.material.dispose(); }
    geo.dispose();
    scene.remove(marca); marca.geometry.dispose(); marcaMat.dispose();
    scene.remove(alvo); alvo.geometry.dispose(); alvoMat.dispose();
    ruinas.forEach(function (g) { scene.remove(g); g.children.forEach(function (p) { p.material.dispose(); }); });
    ruinas.clear();
    pedraGeo.dispose();
  }

  return { update: update, dispose: dispose };
}
