import * as THREE from 'three';
import { getHeightAt, CASTLE_ANCHOR } from './terrain.js';

/** 城門から草原へ続く踏み跡と、城壁の松明 */
export function createCastleApproach() {
  const group = new THREE.Group();
  group.name = 'castleApproach';

  const dirtMat = new THREE.MeshStandardMaterial({
    color: 0x6a5340,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const { x: cx, z: cz } = CASTLE_ANCHOR;
  const gateZ = cz + 11;
  // 門から南西(プレイヤー側)へ伸びる踏み跡
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const x = cx + THREE.MathUtils.lerp(0, -22, t) + Math.sin(i * 1.7) * 0.8;
    const z = gateZ + THREE.MathUtils.lerp(1.2, 26, t);
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(1.6 + (i % 3) * 0.35, 10), dirtMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, getHeightAt(x, z) + 0.04, z);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffb060,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const posts = [
    { x: cx - 2.4, z: gateZ + 0.4 },
    { x: cx + 2.4, z: gateZ + 0.4 },
    { x: cx - 11, z: cz - 11 },
    { x: cx + 11, z: cz - 11 },
    { x: cx - 11, z: cz + 8 },
    { x: cx + 11, z: cz + 8 },
  ];
  for (const p of posts) {
    const y = getHeightAt(p.x, p.z);
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 1.35, 6),
      new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.9 }),
    );
    post.position.set(p.x, y + 0.67, p.z);
    post.castShadow = true;
    group.add(post);

    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), flameMat);
    flame.position.set(p.x, y + 1.45, p.z);
    group.add(flame);

    const light = new THREE.PointLight(0xff9944, 2.4, 9, 2);
    light.position.set(p.x, y + 1.5, p.z);
    group.add(light);
  }

  return group;
}
