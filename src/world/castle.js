import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { CASTLE_ANCHOR } from './terrain.js';

// CC0 (tevy.dev castle-keep v2 LOD1)。写真石材の天守を1体だけ置く。
// Kenneyの壁を何百個もクローンするより軽く、見た目も石造りになる。
const KEEP_PATH = '/models/castle-keep/castle-keep.glb';
const TARGET_FOOTPRINT = 22;

function addBoxCollider(colliders, cx, cz, halfX, halfZ) {
  colliders.push({
    minX: cx - halfX,
    maxX: cx + halfX,
    minZ: cz - halfZ,
    maxZ: cz + halfZ,
  });
}

export async function createCastle(renderer) {
  const group = new THREE.Group();
  group.name = 'castle';
  const colliders = [];

  const ktx2 = new KTX2Loader().setTranscoderPath('/vendor/basis/');
  if (renderer) ktx2.detectSupport(renderer);
  const loader = new GLTFLoader();
  loader.setKTX2Loader(ktx2);
  const gltf = await loader.loadAsync(KEEP_PATH);
  ktx2.dispose();
  const model = gltf.scene;
  model.name = 'castleKeep';
  model.updateMatrixWorld(true);

  const raw = new THREE.Box3().setFromObject(model);
  const rawSize = raw.getSize(new THREE.Vector3());
  const footprint = Math.max(rawSize.x, rawSize.z);
  const scale = footprint > 1e-3 ? TARGET_FOOTPRINT / footprint : 1;
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);

  const scaled = new THREE.Box3().setFromObject(model);
  const midX = (scaled.min.x + scaled.max.x) * 0.5;
  const midZ = (scaled.min.z + scaled.max.z) * 0.5;
  model.position.x += CASTLE_ANCHOR.x - midX;
  model.position.z += CASTLE_ANCHOR.z - midZ;
  model.position.y += CASTLE_ANCHOR.height - scaled.min.y;

  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
  });
  group.add(model);

  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const cx = (box.min.x + box.max.x) * 0.5;
  const cz = (box.min.z + box.max.z) * 0.5;
  const hx = (box.max.x - box.min.x) * 0.5 * 0.86;
  const hz = (box.max.z - box.min.z) * 0.5 * 0.86;
  const thick = 1.35;
  // 門はモデルの +Z（portcullis）。南側だけ入口を空ける
  addBoxCollider(colliders, cx, cz - hz, hx, thick);
  addBoxCollider(colliders, cx - hx, cz, thick, hz);
  addBoxCollider(colliders, cx + hx, cz, thick, hz);
  const gateHalf = 2.4;
  addBoxCollider(colliders, cx - (hx * 0.5 + gateHalf * 0.5), cz + hz, hx * 0.5 - gateHalf * 0.5, thick);
  addBoxCollider(colliders, cx + (hx * 0.5 + gateHalf * 0.5), cz + hz, hx * 0.5 - gateHalf * 0.5, thick);

  return { group, colliders };
}
