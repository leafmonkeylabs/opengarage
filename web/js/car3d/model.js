// A body model that comes with the pack (model.glb). The file holds one node per part, named after the
// part id (bonnet, door_fl, headlight_r ...); a node called anything else is drawn but not clickable.
// Meshes may be named "<part>-<material>" to take the viewer's own paint, glass and trim; other meshes
// keep the material in the file. Real size in metres, coordinates as in spec.js.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Adds the model and returns the ids it covers. An empty set means: build the body by hand instead. */
export async function build(ctx, url) {
  const { THREE, materials } = ctx;
  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(url);
  } catch (err) {
    console.warn('[car3d] this pack\'s body model did not load, using the general shape:', err.message || err);
    return new Set();
  }
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0, side: THREE.DoubleSide, ...o });
  const phys = (o) => new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, ...o });
  const M = {
    paint: materials.paint, glass: materials.glass,
    black: std(0x0b0d10, { roughness: 0.55 }),
    gloss: phys({ color: 0x07080a, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }),
    chrome: std(0xd9dde2, { metalness: 1, roughness: 0.14 }),
    lens: phys({ color: 0xe8eef4, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 1.4 }),
    redlens: phys({ color: 0xa3141a, roughness: 0.12, transparent: true, opacity: 0.88, emissive: 0x3a0306, envMapIntensity: 1.2 }),
    mirror: std(0xc6ccd2, { metalness: 1, roughness: 0.04 }),
  };
  materials.paint.side = THREE.DoubleSide;
  gltf.scene.updateMatrixWorld(true);
  const ids = new Set();
  for (const node of [...gltf.scene.children]) {
    node.traverse((o) => {
      if (!o.isMesh) return;
      const key = (o.name.split('-')[1] || '').replace(/_\d+$/, '');
      if (!Object.hasOwn(M, key)) return;
      const old = o.material;
      o.material = M[key];
      if (old && old.dispose) old.dispose();
      if (key === 'lens') o.renderOrder = 2;
    });
    if (ctx.has(node.name)) { ctx.part(node.name, node, { shell: true, fitted: true }); ids.add(node.name); }
    else ctx.trim(node, { shell: true, fitted: true });
  }
  return ids;
}
