import * as T from 'three'

// The white room every lift is drawn in: canvas, lights, floor shadow and camera.
// Camera views are [turn, tilt, height shown in cm, looks at z, looks at y]; turn 0 = from the
// front, positive = from the lifter's left; tilt 0 = level, PI/2 = from above.
export function createStage() {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-130, 130, 130, -130, 1, 900)
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false })
  const canvas = renderer.domElement
  renderer.setClearColor(0xffffff)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap

  scene.add(new T.HemisphereLight(0xf8faff, 0xb3bbcc, 0.83))
  const lamp = (x, y, z, power, color = 0xffffff) => {
    const l = new T.DirectionalLight(color, power)
    l.position.set(x, y, z)
    scene.add(l)
    return l
  }
  const key = lamp(-126, 144, 32, 2.89, 0xfff8f1)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -141, right: 141, bottom: -150, top: 150, near: 5, far: 400 })
  key.shadow.intensity = 0.66
  key.shadow.normalBias = 0.38
  key.shadow.bias = -0.00032
  key.shadow.radius = 3
  lamp(106, 36, -116, 1.68, 0xeaf1ff)
  lamp(72, 41, 126, 0.46)

  // Soft dark patches where something stands on the floor: x, z, width, depth, strength.
  let contact
  function footprint(x, z, w, d, opacity) {
    if (!contact) {
      const pad = document.createElement('canvas')
      pad.width = pad.height = 128
      const ctx = pad.getContext('2d'), g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
      for (let i = 0; i <= 10; i++) g.addColorStop(i * 0.1, `rgba(18,24,35,${(1 - i * 0.1) ** 2})`)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 128, 128)
      contact = new T.CanvasTexture(pad)
    }
    const patch = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ map: contact, transparent: true, opacity, depthWrite: false }))
    patch.position.set(x, 0.09, z)
    patch.rotation.x = -Math.PI / 2
    scene.add(patch)
    return patch
  }

  let turn = 0, tilt = 0, size = 200, z = 0, y = 90, zoom = 1
  return {
    scene, camera, canvas, footprint,
    setCamera(view) { [turn, tilt, size, z, y] = view; zoom = 1 },
    orbit(dx, dy) { turn -= dx * 0.009; tilt = Math.min(Math.PI / 2, Math.max(0.025, tilt + dy * 0.009)) },
    magnify(k) { zoom = Math.min(2.75, Math.max(0.76, k * zoom)) },
    // Points the camera. Separate from render() so the lesson can look at the new angle first.
    aim() {
      const w = canvas.width, h = canvas.height, r = size / 2 / zoom
      camera.left = -r * Math.max(1, w / h)
      camera.right = -camera.left
      camera.top = r * Math.max(1, h / w)
      camera.bottom = -camera.top
      camera.updateProjectionMatrix()
      const { sin, cos } = Math, target = new T.Vector3(0, y, z)
      camera.position.set(sin(turn) * cos(tilt), sin(tilt), cos(turn) * cos(tilt)).multiplyScalar(410).add(target)
      camera.up.set(-sin(tilt) * sin(turn), cos(tilt), -sin(tilt) * cos(turn))
      camera.lookAt(target)
      camera.updateMatrixWorld()
    },
    render() { renderer.render(scene, camera) },
    resize() {
      const { clientWidth: w, clientHeight: h } = canvas
      renderer.setPixelRatio(Math.min(2, devicePixelRatio))
      renderer.setSize(w, h, false)
    },
    triangles: () => renderer.info.render.triangles,
    // Browsers allow only a handful of live 3D canvases, so give this one back at once.
    dispose() {
      // Only a closed sheet is still seen, while it slides away (components/Modals.jsx): a still picture stands in for that long.
      // It is decoration: whatever goes wrong with it, the cleaning goes on.
      if (canvas.closest('.sheet')) try {
        const still = canvas.cloneNode()
        this.render(); still.getContext('2d').drawImage(canvas, 0, 0); canvas.replaceWith(still); setTimeout(() => still.remove(), 250)
      } catch { /* then without a picture */ }
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove()
    }
  }
}
