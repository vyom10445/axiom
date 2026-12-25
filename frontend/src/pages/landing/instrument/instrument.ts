import {
  ACESFilmicToneMapping,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CustomBlending,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Euler,
  Group,
  InstancedMesh,
  LatheGeometry,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  OneFactor,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  SrcAlphaFactor,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  ZeroFactor,
} from 'three'
import { BEST, FINISHED, LEARNING_RATES, SWEEP } from '../sweep'
import type { Frame } from '../timeline'
import { angleOf, beadAngle, DIALS, labelsOf, ticksOf } from './dials'

/*
 * The armillary instrument. Every part stands for something in the software:
 *   ring   a parameter of the experiment; it turns so the current value meets its index mark
 *   tick   a value that parameter can take
 *   bead   a run, on the outer ring; the better its result, the brighter
 *   core   the best recorded result
 * There is no polar axis: it would be the one part that means nothing.
 * It is a view of the experiment store's frame and holds no timing of its own: `update` only
 * eases each part towards what the frame asks for.
 *
 * Plain three.js, no React: the hero, the poster and the stills all use this one function.
 */

const RADII = [1, 0.865, 0.73, 0.6, 0.475]
const WIDTH = 0.1
/** The lettered strip, along the inner half. */
const STRIP = 0.052
const DEPTH = 0.036
/** Beads sit on the rim of the outer ring, clear of its lettering. */
const BEAD_RADIUS = RADII[0] + WIDTH / 2 + 0.016
/** How each ring leans while it works. */
const LEAN = [
  [1.12, 0.1, -0.3],
  [0.5, 0.35, 0.95],
  [1.35, 0.1, 0.95],
  [0.25, -0.75, 0.2],
  [1.0, -0.4, -1.0],
].map(([x, y, z]) => new Quaternion().setFromEuler(new Euler(x, y, z)))
/** The plane they all share once the result is found: a dial, turned towards the viewer. */
const DIAL = new Quaternion().setFromEuler(new Euler(1.02, 0, 0.2))

/** Laid down, seen almost from the side: how it leaves. */
const FLAT = new Quaternion().setFromEuler(new Euler(0.32, 0, 0))

const GESSO = new Color('#f3eee4')
const VERDIGRIS = new Color('#6fc3ae')
const EMBER = new Color('#ffcf9a')
const UNLIT = new Color('#0d0a07')
const DIVERGED = new Color('#3a3229')

/**
 * Adds light without adding opacity. The canvas is transparent over the paintings, and three's
 * own additive blending would also raise alpha, which darkens what is behind a dim glow.
 */
const LIGHT_ONLY = { blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const

/** Moves a value towards its target at a rate that doesn't depend on the frame rate. */
const ease = (from: number, to: number, speed: number, dt: number) => MathUtils.damp(from, to, speed, dt)

/**
 * `background` is only for a picture saved to a file: light without opacity can't be stored in
 * one. `plain` leaves out the lettering, which is too small to read on a phone.
 */
export function createInstrument(canvas: HTMLCanvasElement, { background, plain = false }: { background?: string; plain?: boolean } = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  const scene = new Scene()
  if (background) scene.background = new Color(background)
  const camera = new PerspectiveCamera(26, 1, 0.1, 20)
  camera.position.set(0, 0, 5.6)

  const environment = room(renderer)
  scene.environment = environment.texture
  const key = new DirectionalLight('#ffdcae', 1.5)
  key.position.set(-3, 3.2, 3)
  scene.add(key)

  // `whole` drifts and answers the pointer; everything hangs from it.
  const whole = new Group()
  scene.add(whole)

  const bronze = new MeshPhysicalMaterial({ color: '#5b4a37', metalness: 1, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.3 })
  const engraving = new MeshPhysicalMaterial({ color: '#e6d3b3', metalness: 0.6, roughness: 0.5, emissive: '#e6d3b3', emissiveIntensity: 0.12 })
  const mark = new MeshBasicMaterial({ color: GESSO })

  const rings = DIALS.map((dial, i) => {
    const radius = RADII[i]
    const pivot = new Group() // leans
    const turning = new Group() // turns about its own centre, under the fixed index mark
    pivot.add(turning)
    whole.add(pivot)
    turning.add(new Mesh(band(radius), bronze))
    turning.add(ticks(dial, radius, engraving))
    if (!plain) turning.add(...lettering(dial, radius, renderer.capabilities.getMaxAnisotropy()))
    const index = new Mesh(pointer(), mark)
    index.position.set(0, 0, radius + WIDTH / 2 + (i === 0 ? 0.056 : 0))
    pivot.add(index)
    return { dial, pivot, turning, angle: 0 }
  })

  const coreMaterial = new MeshPhysicalMaterial({ color: '#33281a', metalness: 0.9, roughness: 0.3, emissive: EMBER, emissiveIntensity: 0 })
  whole.add(new Mesh(new SphereGeometry(0.12, 48, 32), coreMaterial))
  const glowMap = glow()
  const halo = new Sprite(new SpriteMaterial({ map: glowMap, color: EMBER, depthTest: false, ...LIGHT_ONLY, depthWrite: false, transparent: true, opacity: 0 }))
  halo.renderOrder = 1 // over everything: tested for depth, the tilted rings would cut it in half
  whole.add(halo)
  const coreLight = new PointLight(EMBER, 0, 3, 1.6)
  whole.add(coreLight)

  // Beads ride on the optimizer ring, so they turn with it.
  const beads = new InstancedMesh(new SphereGeometry(0.03, 24, 16), glass(), SWEEP.length)
  const beadHalos = new BufferGeometry()
  beadHalos.setAttribute('position', new BufferAttribute(new Float32Array(SWEEP.length * 3), 3))
  beadHalos.setAttribute('color', new BufferAttribute(new Float32Array(SWEEP.length * 3), 3))
  const beadGlow = new Points(beadHalos, new PointsMaterial({ size: 1.1, map: glowMap, vertexColors: true, ...LIGHT_ONLY, depthWrite: false, transparent: true, toneMapped: false }))
  beads.frustumCulled = beadGlow.frustumCulled = false
  rings[0].turning.add(beads, beadGlow)
  const runs = SWEEP.map((run) => ({
    run,
    angle: beadAngle(run.optimizer, run.learningRate, LEARNING_RATES),
    // The same scale as the run history: from 1 for the best result to 0.35 for the worst.
    worth: run.diverged ? 0 : 1 - (FINISHED.indexOf(run) / (FINISHED.length - 1)) * 0.65,
    lit: 0,
    flash: 0,
    best: 0,
    drift: 0,
  }))

  let clock = 0
  let flat = 0 // 0: an armillary sphere, 1: a dial
  let warmth = 0 // how much evidence the core holds
  let pulse = 0
  let known = 0 // the core's light: from warm to verdigris, which only ever means the best result
  let wasFound = false
  const lean = { x: 0, y: 0 }
  const look = { x: 0, y: 0 }
  const matrix = new Matrix4()
  const at = new Vector3()
  const color = new Color()
  const upright = new Quaternion()

  /** `still` stops the drift (paused); `tilt` lays the rings flat, 0 to 1 (the scroll moment). */
  function update(dt: number, frame: Frame, { still = false, tilt = 0 } = {}) {
    if (!still) clock += dt
    const running = frame.state === 'running'
    const found = frame.state === 'found'
    if (found && !wasFound) pulse = 1
    wasFound = found

    // What the rings are set to: the run being worked on, then the best one.
    const run = found ? BEST : SWEEP[Math.min(frame.landed, SWEEP.length - 1)]
    flat = ease(flat, frame.state === 'converging' || (found && !frame.clearing) ? 1 : 0, 3.4, dt)
    const aligned = MathUtils.smootherstep(flat, 0, 1)
    rings.forEach((ring, i) => {
      ring.pivot.quaternion.slerpQuaternions(LEAN[i], DIAL, aligned).slerp(FLAT, tilt)
      const target = -angleOf(ring.dial, run.parameters[ring.dial.name])
      const turn = Math.atan2(Math.sin(target - ring.angle), Math.cos(target - ring.angle)) // the short way round
      ring.angle += turn * (1 - Math.exp(-(running ? 11 : 5) * dt))
      ring.turning.rotation.y = ring.angle
    })

    lean.x = ease(lean.x, look.x, 3, dt)
    lean.y = ease(lean.y, look.y, 3, dt)
    whole.rotation.y = Math.sin(clock * 0.21) * 0.16 * (1 - aligned * 0.7) + lean.x
    whole.rotation.x = Math.sin(clock * 0.17 + 1) * 0.07 * (1 - aligned * 0.7) + lean.y

    runs.forEach((bead, i) => {
      const landed = i < frame.landed
      if (landed && bead.lit < 0.02) bead.flash = 1
      bead.lit = ease(bead.lit, landed && !frame.clearing ? 1 : 0, landed ? 14 : 6, dt)
      bead.flash = ease(bead.flash, 0, 4.5, dt)
      bead.best = ease(bead.best, found && bead.run === BEST ? 1 : 0, 6, dt)
      bead.drift = ease(bead.drift, landed && bead.run.diverged && !frame.clearing ? 1 : 0, 1.6, dt)
      // A run that diverged works loose from the ring, and stays near it.
      const away = bead.drift * (0.085 + 0.018 * Math.sin(clock * 0.9 + i * 2.1))
      const radius = BEAD_RADIUS + away
      at.set(Math.sin(bead.angle) * radius, bead.drift * 0.05 * Math.sin(clock * 0.7 + i), Math.cos(bead.angle) * radius)
      const size = bead.run.diverged ? 1 - bead.drift * 0.3 : 0.9 + bead.lit * bead.worth * 0.35 + bead.flash * 0.3 + bead.best * 0.25
      beads.setMatrixAt(i, matrix.compose(at, upright, new Vector3(size, size, size)))
      const light = bead.run.diverged ? DIVERGED : GESSO
      color.copy(UNLIT).lerp(light, bead.lit * (bead.run.diverged ? 1 : 0.25 + bead.worth * 0.75)).lerp(GESSO, bead.flash * 0.8).lerp(VERDIGRIS, bead.best)
      beads.setColorAt(i, color)
      beadHalos.attributes.position.setXYZ(i, at.x, at.y, at.z)
      color.multiplyScalar(bead.lit * bead.worth ** 2 * 0.3 + bead.flash * 0.5 + bead.best * 0.5)
      beadHalos.attributes.color.setXYZ(i, color.r, color.g, color.b)
    })
    beads.instanceMatrix.needsUpdate = true
    if (beads.instanceColor) beads.instanceColor.needsUpdate = true
    beadHalos.attributes.position.needsUpdate = beadHalos.attributes.color.needsUpdate = true

    // Evidence gathers with every finished run; the finding holds full light for about 1.2 s.
    pulse = Math.max(0, pulse - dt / 1.6)
    const evidence = frame.clearing ? 0 : found ? 0.62 + 0.38 * MathUtils.smoothstep(pulse, 0, 0.4) : (frame.landed / SWEEP.length) * (running ? 0.2 : 0.34)
    warmth = ease(warmth, evidence, found ? 7 : 4, dt)
    known = ease(known, found && !frame.clearing ? 1 : 0, 7, dt)
    for (const light of [coreMaterial.emissive, halo.material.color, coreLight.color]) light.copy(EMBER).lerp(VERDIGRIS, known)
    coreMaterial.emissiveIntensity = warmth * (1.15 - known * 0.8)
    halo.material.opacity = warmth * (0.7 - known * 0.1)
    halo.scale.setScalar(0.7 + warmth * 1.5)
    coreLight.intensity = warmth * 3.5
  }

  return {
    update,
    render: () => renderer.render(scene, camera),
    showBeads(shown: boolean) {
      beads.visible = beadGlow.visible = shown
    },
    /** Where run `i`'s bead is on the canvas, in CSS pixels, and its radius. */
    beadAt(i: number) {
      beads.getMatrixAt(i, matrix)
      at.setFromMatrixPosition(matrix)
      const size = matrix.getMaxScaleOnAxis()
      rings[0].turning.updateWorldMatrix(true, false)
      at.applyMatrix4(rings[0].turning.matrixWorld)
      const distance = camera.position.z - at.z
      at.project(camera)
      const perUnit = canvas.clientHeight / 2 / Math.tan(MathUtils.degToRad(camera.fov / 2))
      return { x: ((at.x + 1) / 2) * canvas.clientWidth, y: ((1 - at.y) / 2) * canvas.clientHeight, r: (0.03 * size * perUnit) / distance }
    },
    /** `width` and `height` in CSS pixels. */
    resize(width: number, height: number, ratio = Math.min(window.devicePixelRatio, 1.75)) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    },
    /** The pointer, -1 to 1 each way: a few degrees at most. */
    lookAt(x: number, y: number) {
      look.x = x * 0.09
      look.y = y * 0.06
    },
    dispose() {
      scene.traverse((object) => {
        if (object instanceof Mesh || object instanceof Points || object instanceof Sprite) {
          object.geometry.dispose()
          for (const material of [object.material].flat()) {
            material.map?.dispose()
            material.dispose()
          }
        }
      })
      beads.dispose()
      environment.dispose()
      renderer.dispose()
    },
  }
}

export type Instrument = ReturnType<typeof createInstrument>

/** Beads: dark glass that lights from inside. An instance's colour is its light. */
function glass() {
  const material = new MeshPhysicalMaterial({ metalness: 0, roughness: 0.22 })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * 0.75;')
  }
  return material
}

/** A flat ring with softened edges, lying in the XZ plane. */
function band(radius: number) {
  const [inner, outer, half, bevel] = [radius - WIDTH / 2, radius + WIDTH / 2, DEPTH / 2, 0.005]
  const profile = [
    [inner + bevel, -half],
    [outer - bevel, -half],
    [outer, -half + bevel],
    [outer, half - bevel],
    [outer - bevel, half],
    [inner + bevel, half],
    [inner, half - bevel],
    [inner, -half + bevel],
    [inner + bevel, -half],
  ].map(([x, y]) => new Vector2(x, y))
  // Lathe shades across corners; splitting the vertices gives each face its own flat normal.
  const flat = new LatheGeometry(profile, 220).toNonIndexed()
  flat.computeVertexNormals()
  return flat
}

/** Ticks along the outer edge of both faces; longer where the value is written out. */
function ticks(dial: (typeof DIALS)[number], radius: number, material: MeshPhysicalMaterial) {
  const values = ticksOf(dial)
  const labelled = new Set<string | number>(labelsOf(dial))
  const mesh = new InstancedMesh(new BoxGeometry(1, DEPTH + 0.003, 1), material, values.length)
  const matrix = new Matrix4()
  const turn = new Quaternion()
  values.forEach((value, i) => {
    const angle = angleOf(dial, value)
    const long = labelled.has(value)
    const length = long ? 0.034 : 0.02
    const r = radius + WIDTH / 2 - 0.006 - length / 2
    turn.setFromAxisAngle(new Vector3(0, 1, 0), angle)
    mesh.setMatrixAt(i, matrix.compose(new Vector3(Math.sin(angle) * r, 0, Math.cos(angle) * r), turn, new Vector3(long ? 0.0065 : 0.0035, 1, length)))
  })
  return mesh
}

/** The scale's name and values, engraved along the inner half of both faces. */
function lettering(dial: (typeof DIALS)[number], radius: number, anisotropy: number) {
  // The same number of pixels per unit both ways, or the letters come out stretched.
  const width = 4096
  const height = Math.round((STRIP * width) / (Math.PI * 2 * radius))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const write = (text: string, angle: number, font: string) => {
    context.font = font
    const x = (angle / (Math.PI * 2)) * width
    // Twice, a turn apart: a word over the texture's seam needs both halves.
    for (const copy of [x, x + width]) context.fillText(text, copy, height / 2 + 1)
  }
  const size = Math.round(height * 0.86)
  for (const label of labelsOf(dial)) write(String(label), angleOf(dial, label), `500 ${size}px "Atkinson Hyperlegible Mono Variable", monospace`)
  // The name sits where no value is: halfway between the first two labels, on every ring.
  const [first, second] = labelsOf(dial)
  write(dial.name.replace('_', ' ').toUpperCase(), (angleOf(dial, first) + angleOf(dial, second)) / 2, `500 ${size}px "Atkinson Hyperlegible Mono Variable", monospace`)
  const map = new CanvasTexture(canvas)
  map.anisotropy = anisotropy
  map.colorSpace = SRGBColorSpace
  const material = new MeshBasicMaterial({ map, color: '#ecdcc0', transparent: true, opacity: 0.9, depthWrite: false })
  return [1, -1].map((side) => {
    const inner = radius - WIDTH / 2 + 0.006
    const geometry = new RingGeometry(inner, inner + STRIP, 220, 1)
    const position = geometry.attributes.position
    const uv = geometry.attributes.uv
    for (let i = 0; i < position.count; i++) {
      // Row 0 is the inner edge. `along` goes once round; the last vertex must be 1, not 0.
      const along = (i % 221) / 220
      const angle = along * Math.PI * 2
      const r = i < 221 ? inner : inner + STRIP
      position.setXYZ(i, Math.sin(angle) * r, side * (DEPTH / 2 + 0.0012), Math.cos(angle) * r)
      uv.setXY(i, along, (i < 221) === side > 0 ? 1 : 0)
    }
    material.side = DoubleSide
    return new Mesh(geometry, material)
  })
}

/** The index mark: a small wedge outside the ring, pointing at the current value. */
function pointer() {
  const wedge = new CylinderGeometry(0.032, 0.032, 0.012, 3)
  wedge.rotateY(Math.PI)
  wedge.scale(0.75, 1, 1)
  wedge.translate(0, 0, 0.032)
  return wedge
}

/** A soft round light. */
function glow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.5)')
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.12)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  return new CanvasTexture(canvas)
}

/**
 * What the metal reflects: a dark room with a warm, four-paned window at the upper left, as in
 * an old-master interior, and thin strips of light behind for the rims.
 */
function room(renderer: WebGLRenderer) {
  const scene = new Scene()
  scene.background = new Color('#040302')
  const light = (color: string, strength: number, [w, h]: [number, number], position: [number, number, number]) => {
    const panel = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(strength), side: DoubleSide }))
    panel.position.set(...position)
    panel.lookAt(0, 0, 0)
    scene.add(panel)
  }
  for (const [x, y] of [[-0.75, -0.9], [0.75, -0.9], [-0.75, 0.9], [0.75, 0.9]]) light('#ffd9a6', 7, [1.3, 1.6], [-5 + x * 0.7, 4 + y, 3.2 + x])
  light('#fff1dd', 11, [0.5, 7], [6, 1, -2.5])
  light('#b9a68c', 1.8, [6, 6], [-1, -3, 6]) // a little fill, so no ring disappears
  light('#ffe6c4', 6, [7, 0.3], [0, 5.5, -4])
  light('#c9d6d8', 2.2, [5, 0.25], [1, -5, 2])
  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0.06)
  generator.dispose()
  scene.traverse((o) => {
    if (o instanceof Mesh) {
      o.geometry.dispose()
      o.material.dispose()
    }
  })
  return target
}
