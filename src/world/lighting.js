import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const HORIZON = new THREE.Color(0xcbb892);
const ZENITH = new THREE.Color(0x6a9ec8);

function createSky() {
  const geo = new THREE.SphereGeometry(240, 32, 18);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: ZENITH },
      horizonColor: { value: HORIZON },
      groundColor: { value: new THREE.Color(0x8d9468) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vDir = normalize(world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      void main() {
        float h = vDir.y;
        vec3 col = mix(horizonColor, topColor, smoothstep(0.02, 0.55, h));
        col = mix(groundColor, col, smoothstep(-0.2, 0.08, h));
        float sun = pow(max(dot(normalize(vDir), normalize(vec3(0.45, 0.55, 0.25))), 0.0), 48.0);
        col += vec3(1.0, 0.86, 0.62) * sun * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'sky';
  return mesh;
}

export function createLighting(scene, renderer) {
  scene.add(createSky());
  scene.fog = new THREE.FogExp2(HORIZON.getHex(), 0.0075);

  const hemi = new THREE.HemisphereLight(0xb9d7f2, 0x4a3b28, 0.72);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d4, 2.35);
  sun.position.set(48, 62, 26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -42;
  sun.shadow.camera.right = 42;
  sun.shadow.camera.top = 42;
  sun.shadow.camera.bottom = -42;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 140;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  // 反対側の冷たい補助光(簡易GI)
  const fill = new THREE.DirectionalLight(0x9eb8d8, 0.45);
  fill.position.set(-30, 18, -24);
  scene.add(fill);

  const ambient = new THREE.AmbientLight(0xfff6ea, 0.18);
  scene.add(ambient);

  // PBR金属(騎士アーマー等)が黒く潰れないよう、簡易室内環境を反射源にする
  let environment = null;
  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = environment;
    pmrem.dispose();
  }

  return { hemi, sun, ambient, environment };
}
