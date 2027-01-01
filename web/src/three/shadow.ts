// Cartoon shadow: the outline of a model, flattened onto the floor away from the lamp. The stencil makes
// overlapping parts darken the floor only once.
import * as THREE from 'three'

const LAMP = new THREE.Vector3(-0.34, 1, 0.42)
const shade = new THREE.MeshBasicMaterial({
  color: '#2b1524', transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
})
shade.onBeforeCompile = s => {
  s.uniforms.lamp = { value: LAMP }
  s.vertexShader = 'uniform vec3 lamp; varying float tall;\n' + s.vertexShader.replace('#include <project_vertex>', `
    vec4 flat_ = modelMatrix * vec4(transformed, 1.);
    tall = flat_.y;
    flat_.xyz -= lamp * (flat_.y / lamp.y);
    flat_.y = .007;
    vec4 mvPosition = viewMatrix * flat_;
    gl_Position = projectionMatrix * mvPosition;`)
  // ceiling lights and their wires cast nothing
  s.fragmentShader = 'varying float tall;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', 'if (tall > 1.9) discard;')
}

export function castShadow(root: THREE.Object3D) {
  const lines: THREE.Mesh[] = []
  root.traverse(o => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'line') lines.push(o) })
  for (const o of lines) {
    const s = o instanceof THREE.SkinnedMesh ? new THREE.SkinnedMesh(o.geometry, shade) : new THREE.Mesh(o.geometry, shade)
    if (s instanceof THREE.SkinnedMesh && o instanceof THREE.SkinnedMesh) s.bind(o.skeleton, o.bindMatrix)
    s.position.copy(o.position); s.quaternion.copy(o.quaternion); s.scale.copy(o.scale)
    s.frustumCulled = false
    o.parent!.add(s)
  }
}
