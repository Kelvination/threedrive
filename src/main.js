import './style.css'
import * as THREE from 'three'
import { GUI } from 'lil-gui'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'

let scene, camera, renderer
let physicsWorld
let vehicle, vehicleChassis
let wheelMeshes = []
let keyStates = {}
let Ammo
let gui
let coordsDisplay

// Physics parameters (now mutable for GUI)
const params = {
  gravity: -20,
  mass: 800,
  wheelRadius: 0.4,
  wheelWidth: 0.3,
  wheelHalfTrack: 1.2,
  wheelAxisFrontPosition: 1.5,
  wheelAxisRearPosition: -1.5,
  suspensionStiffness: 20,
  suspensionDamping: 2.3,
  suspensionCompression: 4.4,
  suspensionRestLength: 0.6,
  maxSuspensionTravel: 0.3,
  frictionSlip: 3,
  rollInfluence: 0.1,
  maxEngineForce: 2000,
  maxBrakeForce: 50,
  maxSteerValue: 0.5,
  airBrakeTorque: 5,
  cameraDistance: 8,
  cameraHeight: 3,
  centerOfMassX: 0,
  centerOfMassY: -0.2,
  centerOfMassZ: -0.5
}

function startGame() {
  if (typeof window.Ammo !== 'undefined') {
    if (typeof window.Ammo === 'function') {
      window.Ammo().then((AmmoLib) => {
        Ammo = AmmoLib
        console.log('Ammo initialized')
        init()
        animate()
      })
    } else if (window.Ammo.btVector3) {
      Ammo = window.Ammo
      console.log('Ammo ready')
      init()
      animate()
    } else {
      setTimeout(startGame, 100)
    }
  } else {
    setTimeout(startGame, 100)
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startGame)
} else {
  startGame()
}

function init() {
  setupPhysicsWorld()
  setupScene()
  createGround()
  // createRamps() // Disabled for now
  loadBlocks()
  createVehicle()
  setupControls()
  setupGUI()
  setupCoordsDisplay()
  window.addEventListener('resize', onWindowResize)
}

function setupCoordsDisplay() {
  coordsDisplay = document.createElement('div')
  coordsDisplay.style.position = 'absolute'
  coordsDisplay.style.top = '10px'
  coordsDisplay.style.left = '10px'
  coordsDisplay.style.color = 'white'
  coordsDisplay.style.fontFamily = 'monospace'
  coordsDisplay.style.fontSize = '16px'
  coordsDisplay.style.backgroundColor = 'rgba(0, 0, 0, 0.5)'
  coordsDisplay.style.padding = '10px'
  coordsDisplay.style.borderRadius = '5px'
  coordsDisplay.style.pointerEvents = 'none'
  document.body.appendChild(coordsDisplay)
}

function setupGUI() {
  gui = new GUI()
  gui.title('Physics Debug')

  const vehicleFolder = gui.addFolder('Vehicle')
  vehicleFolder.add(params, 'mass', 100, 2000).name('Mass').onChange(() => {
    // Mass change requires recreation
  })
  vehicleFolder.add(params, 'maxEngineForce', 500, 5000).name('Engine Force')
  vehicleFolder.add(params, 'maxBrakeForce', 10, 200).name('Brake Force')
  vehicleFolder.add(params, 'maxSteerValue', 0.1, 1).name('Steer Value')
  vehicleFolder.add(params, 'airBrakeTorque', 0, 20).name('Air Brake Torque')

  const comFolder = gui.addFolder('Center of Mass')
  comFolder.add(params, 'centerOfMassX', -2, 2).name('X Offset')
  comFolder.add(params, 'centerOfMassY', -2, 2).name('Y Offset')
  comFolder.add(params, 'centerOfMassZ', -2, 2).name('Z Offset')

  const suspensionFolder = gui.addFolder('Suspension')
  suspensionFolder.add(params, 'suspensionStiffness', 5, 50).name('Stiffness').onChange(updateSuspension)
  suspensionFolder.add(params, 'suspensionDamping', 0.5, 10).name('Damping').onChange(updateSuspension)
  suspensionFolder.add(params, 'suspensionCompression', 1, 10).name('Compression').onChange(updateSuspension)
  suspensionFolder.add(params, 'suspensionRestLength', 0.1, 1).name('Rest Length').onChange(updateSuspension)
  suspensionFolder.add(params, 'maxSuspensionTravel', 0.1, 1).name('Max Travel').onChange(updateSuspension)

  const wheelFolder = gui.addFolder('Wheels')
  wheelFolder.add(params, 'frictionSlip', 0.5, 10).name('Friction Slip').onChange(updateSuspension)
  wheelFolder.add(params, 'rollInfluence', 0, 1).name('Roll Influence').onChange(updateSuspension)

  const cameraFolder = gui.addFolder('Camera')
  cameraFolder.add(params, 'cameraDistance', 2, 20).name('Distance')
  cameraFolder.add(params, 'cameraHeight', 1, 10).name('Height')

  const worldFolder = gui.addFolder('World')
  worldFolder.add(params, 'gravity', -50, 0).name('Gravity').onChange(() => {
    physicsWorld.setGravity(new Ammo.btVector3(0, params.gravity, 0))
  })

  gui.add({ reset: resetVehicle }, 'reset').name('Reset Vehicle (R)')
}

function updateSuspension() {
  for (let i = 0; i < 4; i++) {
    const wheelInfo = vehicle.getWheelInfo(i)
    wheelInfo.set_m_suspensionStiffness(params.suspensionStiffness)
    wheelInfo.set_m_wheelsDampingRelaxation(params.suspensionDamping)
    wheelInfo.set_m_wheelsDampingCompression(params.suspensionCompression)
    wheelInfo.set_m_frictionSlip(params.frictionSlip)
    wheelInfo.set_m_rollInfluence(params.rollInfluence)
    wheelInfo.set_m_maxSuspensionTravelCm(params.maxSuspensionTravel * 100)
  }
}

function setupPhysicsWorld() {
  const collisionConfiguration = new Ammo.btDefaultCollisionConfiguration()
  const dispatcher = new Ammo.btCollisionDispatcher(collisionConfiguration)
  const broadphase = new Ammo.btDbvtBroadphase()
  const solver = new Ammo.btSequentialImpulseConstraintSolver()
  physicsWorld = new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, collisionConfiguration)
  physicsWorld.setGravity(new Ammo.btVector3(0, params.gravity, 0))
}

function setupScene() {
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x87ceeb)
  scene.fog = new THREE.Fog(0x87ceeb, 0, 500)
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000)
  camera.position.set(0, 5, 10)
  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  document.querySelector('#app').appendChild(renderer.domElement)
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.6)
  scene.add(ambientLight)
  const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8)
  directionalLight.position.set(50, 100, 50)
  directionalLight.castShadow = true
  directionalLight.shadow.mapSize.width = 2048
  directionalLight.shadow.mapSize.height = 2048
  directionalLight.shadow.camera.left = -100
  directionalLight.shadow.camera.right = 100
  directionalLight.shadow.camera.top = 100
  directionalLight.shadow.camera.bottom = -100
  scene.add(directionalLight)
}

function createGround() {
  const groundGeometry = new THREE.PlaneGeometry(2000, 2000)
  const groundMaterial = new THREE.MeshLambertMaterial({ color: 0x4a4a4a, flatShading: true })
  const groundMesh = new THREE.Mesh(groundGeometry, groundMaterial)
  groundMesh.rotation.x = -Math.PI / 2
  groundMesh.receiveShadow = true
  scene.add(groundMesh)
  const gridHelper = new THREE.GridHelper(2000, 100, 0x666666, 0x555555)
  scene.add(gridHelper)

  // Create a tiled ground using multiple smaller physics shapes
  // This prevents precision issues with large collision shapes
  const tileSize = 200
  const numTiles = 10 // 10x10 = 2000x2000 total
  const halfTiles = numTiles / 2

  for (let x = -halfTiles; x < halfTiles; x++) {
    for (let z = -halfTiles; z < halfTiles; z++) {
      const groundShape = new Ammo.btBoxShape(new Ammo.btVector3(tileSize / 2, 0.5, tileSize / 2))
      const groundTransform = new Ammo.btTransform()
      groundTransform.setIdentity()
      groundTransform.setOrigin(new Ammo.btVector3(x * tileSize + tileSize / 2, -0.5, z * tileSize + tileSize / 2))
      const motionState = new Ammo.btDefaultMotionState(groundTransform)
      const rbInfo = new Ammo.btRigidBodyConstructionInfo(0, motionState, groundShape, new Ammo.btVector3(0, 0, 0))
      const groundBody = new Ammo.btRigidBody(rbInfo)
      groundBody.setFriction(0.8)
      physicsWorld.addRigidBody(groundBody)
    }
  }
}

function createCurvedRamp(x, z, rotation, width, length, maxHeight, segments = 20) {
  const rampMaterial = new THREE.MeshLambertMaterial({ color: 0x666666, flatShading: true })

  // Create vertices for the curved ramp mesh
  const vertices = []
  const indices = []

  // Generate curved profile - top surface vertices
  for (let i = 0; i <= segments; i++) {
    const progress = i / segments
    const height = maxHeight * progress * progress
    const zPos = progress * length

    // Create two vertices for width (left and right)
    vertices.push(
      -width / 2, height, zPos,  // Left vertex
      width / 2, height, zPos    // Right vertex
    )
  }

  // Add bottom surface vertices (ground level)
  for (let i = 0; i <= segments; i++) {
    const progress = i / segments
    const zPos = progress * length

    vertices.push(
      -width / 2, 0, zPos,  // Left bottom vertex
      width / 2, 0, zPos    // Right bottom vertex
    )
  }

  const bottomStartIndex = (segments + 1) * 2

  // Create faces for the top surface
  for (let i = 0; i < segments; i++) {
    const base = i * 2
    indices.push(
      base, base + 2, base + 1,
      base + 1, base + 2, base + 3
    )
  }

  // Create faces for the bottom surface (reversed winding)
  for (let i = 0; i < segments; i++) {
    const base = bottomStartIndex + i * 2
    indices.push(
      base, base + 2, base + 1,
      base + 2, base + 3, base + 1
    )
  }

  // Create side faces - left side (reversed)
  for (let i = 0; i < segments; i++) {
    const topLeft = i * 2
    const bottomLeft = bottomStartIndex + i * 2
    indices.push(
      topLeft, bottomLeft, topLeft + 2,
      topLeft + 2, bottomLeft, bottomLeft + 2
    )
  }

  // Create side faces - right side (reversed)
  for (let i = 0; i < segments; i++) {
    const topRight = i * 2 + 1
    const bottomRight = bottomStartIndex + i * 2 + 1
    indices.push(
      topRight, topRight + 2, bottomRight,
      bottomRight, topRight + 2, bottomRight + 2
    )
  }

  // Front face (start) - reversed
  indices.push(
    0, 1, bottomStartIndex,
    bottomStartIndex, 1, bottomStartIndex + 1
  )

  // Back face (end) - reversed
  const lastTop = segments * 2
  const lastBottom = bottomStartIndex + segments * 2
  indices.push(
    lastTop, lastBottom, lastTop + 1,
    lastTop + 1, lastBottom, lastBottom + 1
  )

  // Create Three.js mesh
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  const rampMesh = new THREE.Mesh(geometry, rampMaterial)
  rampMesh.position.set(x, 0, z)
  rampMesh.rotation.y = rotation
  rampMesh.castShadow = true
  rampMesh.receiveShadow = true
  scene.add(rampMesh)

  // Create simplified physics collision shape using btConvexHullShape
  // Only use corner vertices for performance
  const convexHullShape = new Ammo.btConvexHullShape()

  // Add only the 8 key corner vertices in local space
  convexHullShape.addPoint(new Ammo.btVector3(-width / 2, 0, 0), false)
  convexHullShape.addPoint(new Ammo.btVector3(width / 2, 0, 0), false)
  convexHullShape.addPoint(new Ammo.btVector3(-width / 2, maxHeight, length), false)
  convexHullShape.addPoint(new Ammo.btVector3(width / 2, maxHeight, length), false)
  convexHullShape.addPoint(new Ammo.btVector3(-width / 2, 0, length), false)
  convexHullShape.addPoint(new Ammo.btVector3(width / 2, 0, length), false)
  // Add a couple mid-points for better curve approximation
  convexHullShape.addPoint(new Ammo.btVector3(-width / 2, maxHeight * 0.25, length * 0.5), false)
  convexHullShape.addPoint(new Ammo.btVector3(width / 2, maxHeight * 0.25, length * 0.5), true)

  const rampTransform = new Ammo.btTransform()
  rampTransform.setIdentity()
  rampTransform.setOrigin(new Ammo.btVector3(x, 0, z))

  // Use Three.js to create quaternion from rotation
  const threeQuat = new THREE.Quaternion()
  threeQuat.setFromEuler(new THREE.Euler(0, rotation, 0, 'XYZ'))
  const quat = new Ammo.btQuaternion(threeQuat.x, threeQuat.y, threeQuat.z, threeQuat.w)
  rampTransform.setRotation(quat)

  const motionState = new Ammo.btDefaultMotionState(rampTransform)
  const rbInfo = new Ammo.btRigidBodyConstructionInfo(0, motionState, convexHullShape, new Ammo.btVector3(0, 0, 0))
  const rampBody = new Ammo.btRigidBody(rbInfo)
  rampBody.setFriction(0.8)
  physicsWorld.addRigidBody(rampBody)
}

function createRamps() {
  createCurvedRamp(30, -20, 0, 15, 25, 6)
  createCurvedRamp(-50, 40, Math.PI / 2, 15, 30, 8)
  createCurvedRamp(60, 60, -Math.PI / 4, 12, 20, 5)
  createCurvedRamp(-30, -50, Math.PI / 3, 18, 28, 7)
  createCurvedRamp(70, -60, -Math.PI / 6, 14, 22, 6)
}

function loadBlocks() {
  const loader = new GLTFLoader()

  // Setup DRACOLoader for compressed geometry
  const dracoLoader = new DRACOLoader()
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/')
  loader.setDRACOLoader(dracoLoader)

  loader.load('/block-viewer/public/blocks.glb', (gltf) => {
    console.log('All blocks in GLB:', gltf.scene.children.map(child => child.name))

    // Helper function to place any block type
    const placeBlock = (blockName, x, y, z, rotationY = 0) => {
      // Find the block node
      let blockNode = null
      gltf.scene.traverse((node) => {
        if (node.name === blockName && node.type === 'Mesh') {
          blockNode = node
        }
      })

      if (!blockNode) {
        console.warn(`Block ${blockName} not found`)
        return
      }

      // Clone the block
      const block = blockNode.clone()

      // Account for original GLB offset
      const originalOffset = blockNode.position.clone()

      block.position.set(
        x + originalOffset.x,
        y + originalOffset.y,
        z + originalOffset.z
      )
      block.rotation.y = rotationY
      block.castShadow = true
      block.receiveShadow = true

      // Set material
      block.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true
          child.receiveShadow = true
          child.material = new THREE.MeshLambertMaterial({
            color: 0x666666,
            flatShading: true
          })
        }
      })

      scene.add(block)

      // Get bounding box
      scene.updateMatrixWorld(true)
      const bbox = new THREE.Box3().setFromObject(block)
      const bboxCenter = new THREE.Vector3()
      bbox.getCenter(bboxCenter)

      // Create physics using convex hull from actual vertices
      // Since the visual mesh is already rotated, the world matrix includes rotation
      // We need to extract vertices in world space, then make them relative to center
      const convexHullShape = new Ammo.btConvexHullShape()

      let vertexCount = 0
      block.traverse((child) => {
        if (child.isMesh && child.geometry) {
          const posAttr = child.geometry.attributes.position
          if (posAttr) {
            for (let i = 0; i < posAttr.count; i++) {
              const vertex = new THREE.Vector3()
              vertex.fromBufferAttribute(posAttr, i)

              // Apply the child's world matrix (includes parent rotation)
              vertex.applyMatrix4(child.matrixWorld)

              // Make relative to bbox center (physics body position)
              vertex.sub(bboxCenter)

              convexHullShape.addPoint(
                new Ammo.btVector3(vertex.x, vertex.y, vertex.z),
                i === posAttr.count - 1
              )
              vertexCount++
            }
          }
        }
      })

      // Physics body at bbox center with NO rotation
      // The rotation is already baked into the vertices we extracted
      const blockTransform = new Ammo.btTransform()
      blockTransform.setIdentity()
      blockTransform.setOrigin(new Ammo.btVector3(bboxCenter.x, bboxCenter.y, bboxCenter.z))

      const motionState = new Ammo.btDefaultMotionState(blockTransform)
      const rbInfo = new Ammo.btRigidBodyConstructionInfo(0, motionState, convexHullShape, new Ammo.btVector3(0, 0, 0))
      const blockBody = new Ammo.btRigidBody(rbInfo)
      blockBody.setFriction(0.8)
      physicsWorld.addRigidBody(blockBody)

      console.log(`Placed ${blockName} at (${x}, ${y}, ${z}) with ${vertexCount} vertices`)
    }

    // Place blocks - spread out and away from spawn (0, 2, 0)
    // Car spawns at (0, 2, 0)

    // Simple ramp
    placeBlock('BlockSlopeUp', 50, 0, 0)

    // Full block
    placeBlock('Block', -50, 0, 0)

    // Ramp down
    placeBlock('BlockSlopeDown', 50, 0, -50)

    // Half block
    placeBlock('HalfBlock', -50, 0, 50)

    // Bridge
    placeBlock('BlockBridge', 0, 0, -80)

    // Quarter block
    placeBlock('QuarterBlock', 0, 0, 80)

    // Inner corner
    placeBlock('BlockInnerCorner', 80, 0, 0)

    // Sloped blocks with rotation
    placeBlock('BlockSlopedUp', -80, 0, -50, Math.PI / 2)
    placeBlock('BlockSlopedDown', -80, 0, 50, Math.PI)
  }, undefined, (error) => {
    console.error('Error loading blocks:', error)
  })
}

function createVehicle() {
  const chassisGeometry = new THREE.BoxGeometry(2, 0.8, 4)
  const chassisMaterial = new THREE.MeshLambertMaterial({ color: 0xff4444, flatShading: true })
  vehicleChassis = new THREE.Mesh(chassisGeometry, chassisMaterial)
  vehicleChassis.castShadow = true
  vehicleChassis.receiveShadow = true
  scene.add(vehicleChassis)
  const chassisShape = new Ammo.btBoxShape(new Ammo.btVector3(1, 0.4, 2))
  const chassisTransform = new Ammo.btTransform()
  chassisTransform.setIdentity()
  chassisTransform.setOrigin(new Ammo.btVector3(0, 2, 0))
  const localInertia = new Ammo.btVector3(0, 0, 0)
  chassisShape.calculateLocalInertia(params.mass, localInertia)
  const motionState = new Ammo.btDefaultMotionState(chassisTransform)
  const rbInfo = new Ammo.btRigidBodyConstructionInfo(params.mass, motionState, chassisShape, localInertia)
  const chassisBody = new Ammo.btRigidBody(rbInfo)
  chassisBody.setActivationState(4)

  // Shift center of mass backward and down to reduce front-heavy behavior
  const centerOfMassOffset = new Ammo.btVector3(params.centerOfMassX, params.centerOfMassY, params.centerOfMassZ)
  chassisBody.setCenterOfMassTransform(chassisTransform)
  const currentTransform = chassisBody.getCenterOfMassTransform()
  const currentOrigin = currentTransform.getOrigin()
  currentTransform.setOrigin(new Ammo.btVector3(
    currentOrigin.x() + centerOfMassOffset.x(),
    currentOrigin.y() + centerOfMassOffset.y(),
    currentOrigin.z() + centerOfMassOffset.z()
  ))

  physicsWorld.addRigidBody(chassisBody)
  const tuning = new Ammo.btVehicleTuning()
  const rayCaster = new Ammo.btDefaultVehicleRaycaster(physicsWorld)
  vehicle = new Ammo.btRaycastVehicle(tuning, chassisBody, rayCaster)
  vehicle.setCoordinateSystem(0, 1, 2)
  physicsWorld.addAction(vehicle)
  const wheelDirectionCS0 = new Ammo.btVector3(0, -1, 0)
  const wheelAxleCS = new Ammo.btVector3(-1, 0, 0)
  function addWheel(isFront, x, z) {
    const wheelInfo = vehicle.addWheel(new Ammo.btVector3(x, 0, z), wheelDirectionCS0, wheelAxleCS, params.suspensionRestLength, params.wheelRadius, tuning, isFront)
    wheelInfo.set_m_suspensionStiffness(params.suspensionStiffness)
    wheelInfo.set_m_wheelsDampingRelaxation(params.suspensionDamping)
    wheelInfo.set_m_wheelsDampingCompression(params.suspensionCompression)
    wheelInfo.set_m_frictionSlip(params.frictionSlip)
    wheelInfo.set_m_rollInfluence(params.rollInfluence)
    wheelInfo.set_m_maxSuspensionTravelCm(params.maxSuspensionTravel * 100)
  }
  addWheel(true, -params.wheelHalfTrack, params.wheelAxisFrontPosition)
  addWheel(true, params.wheelHalfTrack, params.wheelAxisFrontPosition)
  addWheel(false, -params.wheelHalfTrack, params.wheelAxisRearPosition)
  addWheel(false, params.wheelHalfTrack, params.wheelAxisRearPosition)
  const wheelGeometry = new THREE.CylinderGeometry(params.wheelRadius, params.wheelRadius, params.wheelWidth, 16)
  wheelGeometry.rotateZ(Math.PI / 2)
  const wheelMaterial = new THREE.MeshLambertMaterial({ color: 0x222222, flatShading: true })
  for (let i = 0; i < 4; i++) {
    const wheelMesh = new THREE.Mesh(wheelGeometry, wheelMaterial)
    wheelMesh.castShadow = true
    scene.add(wheelMesh)
    wheelMeshes.push(wheelMesh)
  }
}

function resetVehicle() {
  const chassisBody = vehicle.getRigidBody()
  const resetTransform = new Ammo.btTransform()
  resetTransform.setIdentity()
  resetTransform.setOrigin(new Ammo.btVector3(0, 3, 0))
  resetTransform.setRotation(new Ammo.btQuaternion(0, 0, 0, 1))

  chassisBody.setWorldTransform(resetTransform)
  chassisBody.setLinearVelocity(new Ammo.btVector3(0, 0, 0))
  chassisBody.setAngularVelocity(new Ammo.btVector3(0, 0, 0))
  chassisBody.activate()
}

function setupControls() {
  document.addEventListener('keydown', (e) => {
    keyStates[e.key] = true
    if (e.key === 'r' || e.key === 'R') {
      resetVehicle()
    }
  })
  document.addEventListener('keyup', (e) => {
    keyStates[e.key] = false
  })
}

function updateVehicle() {
  if (!vehicle) return

  // Get current forward/backward velocity
  const chassisBody = vehicle.getRigidBody()
  const velocity = chassisBody.getLinearVelocity()
  const rotation = chassisBody.getWorldTransform().getRotation()

  // Calculate forward direction and dot product to get directional speed
  const forward = new THREE.Vector3(0, 0, 1)
  forward.applyQuaternion(new THREE.Quaternion(rotation.x(), rotation.y(), rotation.z(), rotation.w()))
  const velocityVec = new THREE.Vector3(velocity.x(), velocity.y(), velocity.z())
  const forwardSpeed = velocityVec.dot(forward)

  let engineForce = 0
  let brakeForce = 0
  let steering = 0

  if (keyStates['ArrowUp']) {
    // Trackmania-style forward/brake
    if (forwardSpeed < -0.5) {
      // Moving backward - apply brakes
      brakeForce = params.maxBrakeForce
    } else {
      // Stopped or moving forward - accelerate forward
      engineForce = params.maxEngineForce
    }
  } else if (keyStates['ArrowDown'] || keyStates[' ']) {
    // Trackmania-style brake/reverse
    if (forwardSpeed > 0.5) {
      // Moving forward - apply brakes
      brakeForce = params.maxBrakeForce
    } else {
      // Stopped or moving backward - accelerate backward
      engineForce = -params.maxEngineForce * 0.5
    }
  }

  if (keyStates['ArrowLeft']) {
    steering = params.maxSteerValue
  } else if (keyStates['ArrowRight']) {
    steering = -params.maxSteerValue
  }

  // Air brake controls (Trackmania-style)
  // Check if any wheel is off the ground
  let isAirborne = false
  for (let i = 0; i < 4; i++) {
    const wheelInfo = vehicle.getWheelInfo(i)
    if (!wheelInfo.get_m_raycastInfo().get_m_isInContact()) {
      isAirborne = true
      break
    }
  }

  if (isAirborne) {
    // Apply angular damping to reduce front-heavy rotation
    const angularVelocity = chassisBody.getAngularVelocity()
    chassisBody.setAngularVelocity(new Ammo.btVector3(
      angularVelocity.x() * 0.95,
      angularVelocity.y() * 0.95,
      angularVelocity.z() * 0.95
    ))

    // Air brake torque using arrow keys
    if (keyStates['ArrowUp']) {
      // Pitch nose up
      chassisBody.applyTorque(new Ammo.btVector3(params.airBrakeTorque, 0, 0))
    } else if (keyStates['ArrowDown']) {
      // Pitch nose down
      chassisBody.applyTorque(new Ammo.btVector3(-params.airBrakeTorque, 0, 0))
    }

    if (keyStates['ArrowLeft']) {
      // Roll left
      chassisBody.applyTorque(new Ammo.btVector3(0, 0, -params.airBrakeTorque))
    } else if (keyStates['ArrowRight']) {
      // Roll right
      chassisBody.applyTorque(new Ammo.btVector3(0, 0, params.airBrakeTorque))
    }
  }

  vehicle.applyEngineForce(engineForce, 2)
  vehicle.applyEngineForce(engineForce, 3)
  vehicle.setBrake(brakeForce, 0)
  vehicle.setBrake(brakeForce, 1)
  vehicle.setBrake(brakeForce, 2)
  vehicle.setBrake(brakeForce, 3)
  vehicle.setSteeringValue(steering, 0)
  vehicle.setSteeringValue(steering, 1)

  const transform = chassisBody.getWorldTransform()
  const origin = transform.getOrigin()
  const chassisRotation = transform.getRotation()
  vehicleChassis.position.set(origin.x(), origin.y(), origin.z())
  vehicleChassis.quaternion.set(chassisRotation.x(), chassisRotation.y(), chassisRotation.z(), chassisRotation.w())
  for (let i = 0; i < 4; i++) {
    vehicle.updateWheelTransform(i, true)
    const wheelTransform = vehicle.getWheelTransformWS(i)
    const wheelOrigin = wheelTransform.getOrigin()
    const wheelRotation = wheelTransform.getRotation()
    wheelMeshes[i].position.set(wheelOrigin.x(), wheelOrigin.y(), wheelOrigin.z())
    wheelMeshes[i].quaternion.set(wheelRotation.x(), wheelRotation.y(), wheelRotation.z(), wheelRotation.w())
  }
  const chassisPos = vehicleChassis.position
  const chassisQuat = vehicleChassis.quaternion
  const offset = new THREE.Vector3(0, params.cameraHeight, -params.cameraDistance)
  offset.applyQuaternion(chassisQuat)
  const targetPosition = new THREE.Vector3().copy(chassisPos).add(offset)
  camera.position.lerp(targetPosition, 0.1)
  const lookAtTarget = chassisPos.clone()
  lookAtTarget.y += 1
  camera.lookAt(lookAtTarget)

  // Update coordinates display
  if (coordsDisplay) {
    coordsDisplay.textContent = `X: ${chassisPos.x.toFixed(1)}\nY: ${chassisPos.y.toFixed(1)}\nZ: ${chassisPos.z.toFixed(1)}`
  }
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
}

function animate() {
  requestAnimationFrame(animate)
  if (physicsWorld) {
    physicsWorld.stepSimulation(1 / 60, 10)
  }
  updateVehicle()
  renderer.render(scene, camera)
}
