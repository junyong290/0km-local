import * as THREE from 'three'

// During tearing the parked seat camera is stationary. Copy the already tone-mapped
// framebuffer on the GPU, at native drawing-buffer size, before drawing the paper.
// No CPU readback, second video decoder, HDR cube map or second tone transform.
export function ticketBackdrop(renderer: THREE.WebGLRenderer) {
  const plane = new THREE.PlaneGeometry(2, 2)
  const material = new THREE.ShaderMaterial({
    uniforms: { frame: { value: null as THREE.FramebufferTexture | null } },
    vertexShader: 'varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:
      'uniform sampler2D frame; varying vec2 coord; void main(){gl_FragColor=texture2D(frame,coord);}',
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new THREE.Mesh(plane, material)
  quad.frustumCulled = false
  const view = new THREE.OrthographicCamera()
  const pose = new THREE.Matrix4(),
    projection = new THREE.Matrix4()
  let valid = false
  function clear() {
    valid = false
    material.uniforms.frame.value?.dispose()
    material.uniforms.frame.value = null
  }
  return {
    draw(camera: THREE.Camera) {
      camera.updateMatrixWorld()
      if (!valid || !pose.equals(camera.matrixWorld) || !projection.equals(camera.projectionMatrix))
        return false
      renderer.render(quad, view)
      return true
    },
    capture(camera: THREE.Camera) {
      const { width, height } = renderer.domElement
      if (!width || !height || width * height > 6000000) return
      const slot = material.uniforms.frame
      if (!slot.value || slot.value.image.width !== width || slot.value.image.height !== height) {
        clear()
        slot.value = new THREE.FramebufferTexture(width, height)
      }
      renderer.copyFramebufferToTexture(slot.value)
      pose.copy(camera.matrixWorld)
      projection.copy(camera.projectionMatrix)
      valid = true
    },
    invalidate() {
      valid = false
    },
    clear,
    dispose() {
      clear()
      plane.dispose()
      material.dispose()
    },
  }
}
