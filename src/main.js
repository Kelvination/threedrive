import './style.css'
import * as THREE from 'three'

let scene, camera, renderer
let physicsWorld
let vehicle, vehicleChassis
let wheelMeshes = []
let keyStates = {}
let Ammo

const GRAVITY = -20
const MASS = 800
const WHEEL_RADIUS = 0.4
const WHEEL_WIDTH = 0.3
const WHEEL_HALF_TRACK = 1.2
const WHEEL_AXIS_FRONT_POSITION = 1.5
const WHEEL_AXIS_REAR_POSITION = -1.5
const SUSPENSION_STIFFNESS = 20
const SUSPENSION_DAMPING = 2.3
const SUSPENSION_COMPRESSION = 4.4
const SUSPENSION_REST_LENGTH = 0.6
const MAX_SUSPENSION_TRAVEL = 0.3
const FRICTION_SLIP = 3
const ROLL_INFLUENCE = 0.1
const MAX_ENGINE_FORCE = 2000
const MAX_BRAKE_FORCE = 100
const MAX_STEER_VALUE = 0.5
let cameraDistance = 8
let cameraHeight = 3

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
  createRamps()
  createVehicle()
  setupControls()
  window.addEventListener('resize', onWindowResize)
}

function setupPhysicsWorld() {
  const collisionConfiguration = new Ammo.btDefaultCollisionConfiguration()
  const dispatcher = new Ammo.btCollisionDispatcher(collisionConfiguration)
  const broadphase = new Ammo.btDbvtBroadphase()
  const solver = new Ammo.btSequentialImpulseConstraintSolver()
  physicsWorld = new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, collisionConfiguration)
  physicsWorld.setGravity(new Ammo.btVector3(0, GRAVITY, 0))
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

function createRamp(x, z, rotation, width, length, height) {
  const angle = Math.atan(height / length)
  const rampGeometry = new THREE.BoxGeometry(width, 0.5, length)
  const rampMaterial = new THREE.MeshLambertMaterial({ color: 0x666666, flatShading: true })
  const rampMesh = new THREE.Mesh(rampGeometry, rampMaterial)
  rampMesh.position.set(x, height / 2, z)
  rampMesh.rotation.set(angle, rotation, 0)
  rampMesh.castShadow = true
  rampMesh.receiveShadow = true
  scene.add(rampMesh)

  const rampShape = new Ammo.btBoxShape(new Ammo.btVector3(width / 2, 0.25, length / 2))
  const rampTransform = new Ammo.btTransform()
  rampTransform.setIdentity()
  rampTransform.setOrigin(new Ammo.btVector3(x, height / 2, z))

  const threeQuat = new THREE.Quaternion()
  threeQuat.setFromEuler(new THREE.Euler(angle, rotation, 0, 'XYZ'))
  const quat = new Ammo.btQuaternion(threeQuat.x, threeQuat.y, threeQuat.z, threeQuat.w)
  rampTransform.setRotation(quat)

  const motionState = new Ammo.btDefaultMotionState(rampTransform)
  const rbInfo = new Ammo.btRigidBodyConstructionInfo(0, motionState, rampShape, new Ammo.btVector3(0, 0, 0))
  const rampBody = new Ammo.btRigidBody(rbInfo)
  rampBody.setFriction(0.8)
  physicsWorld.addRigidBody(rampBody)
}

function createRamps() {
  createRamp(30, -20, 0, 15, 20, 4)
  createRamp(-40, 30, Math.PI / 2, 15, 20, 5)
  createRamp(50, 50, -Math.PI / 4, 12, 18, 3)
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
  chassisShape.calculateLocalInertia(MASS, localInertia)
  const motionState = new Ammo.btDefaultMotionState(chassisTransform)
  const rbInfo = new Ammo.btRigidBodyConstructionInfo(MASS, motionState, chassisShape, localInertia)
  const chassisBody = new Ammo.btRigidBody(rbInfo)
  chassisBody.setActivationState(4)
  physicsWorld.addRigidBody(chassisBody)
  const tuning = new Ammo.btVehicleTuning()
  const rayCaster = new Ammo.btDefaultVehicleRaycaster(physicsWorld)
  vehicle = new Ammo.btRaycastVehicle(tuning, chassisBody, rayCaster)
  vehicle.setCoordinateSystem(0, 1, 2)
  physicsWorld.addAction(vehicle)
  const wheelDirectionCS0 = new Ammo.btVector3(0, -1, 0)
  const wheelAxleCS = new Ammo.btVector3(-1, 0, 0)
  function addWheel(isFront, x, z) {
    const wheelInfo = vehicle.addWheel(new Ammo.btVector3(x, 0, z), wheelDirectionCS0, wheelAxleCS, SUSPENSION_REST_LENGTH, WHEEL_RADIUS, tuning, isFront)
    wheelInfo.set_m_suspensionStiffness(SUSPENSION_STIFFNESS)
    wheelInfo.set_m_wheelsDampingRelaxation(SUSPENSION_DAMPING)
    wheelInfo.set_m_wheelsDampingCompression(SUSPENSION_COMPRESSION)
    wheelInfo.set_m_frictionSlip(FRICTION_SLIP)
    wheelInfo.set_m_rollInfluence(ROLL_INFLUENCE)
    wheelInfo.set_m_maxSuspensionTravelCm(MAX_SUSPENSION_TRAVEL * 100)
  }
  addWheel(true, -WHEEL_HALF_TRACK, WHEEL_AXIS_FRONT_POSITION)
  addWheel(true, WHEEL_HALF_TRACK, WHEEL_AXIS_FRONT_POSITION)
  addWheel(false, -WHEEL_HALF_TRACK, WHEEL_AXIS_REAR_POSITION)
  addWheel(false, WHEEL_HALF_TRACK, WHEEL_AXIS_REAR_POSITION)
  const wheelGeometry = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_WIDTH, 16)
  wheelGeometry.rotateZ(Math.PI / 2)
  const wheelMaterial = new THREE.MeshLambertMaterial({ color: 0x222222, flatShading: true })
  for (let i = 0; i < 4; i++) {
    const wheelMesh = new THREE.Mesh(wheelGeometry, wheelMaterial)
    wheelMesh.castShadow = true
    scene.add(wheelMesh)
    wheelMeshes.push(wheelMesh)
  }
}

function setupControls() {
  document.addEventListener('keydown', (e) => {
    keyStates[e.key] = true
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
      brakeForce = MAX_BRAKE_FORCE
    } else {
      // Stopped or moving forward - accelerate forward
      engineForce = MAX_ENGINE_FORCE
    }
  } else if (keyStates['ArrowDown'] || keyStates[' ']) {
    // Trackmania-style brake/reverse
    if (forwardSpeed > 0.5) {
      // Moving forward - apply brakes
      brakeForce = MAX_BRAKE_FORCE
    } else {
      // Stopped or moving backward - accelerate backward
      engineForce = -MAX_ENGINE_FORCE * 0.5
    }
  }

  if (keyStates['ArrowLeft']) {
    steering = MAX_STEER_VALUE
  } else if (keyStates['ArrowRight']) {
    steering = -MAX_STEER_VALUE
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
  const offset = new THREE.Vector3(0, cameraHeight, -cameraDistance)
  offset.applyQuaternion(chassisQuat)
  const targetPosition = new THREE.Vector3().copy(chassisPos).add(offset)
  camera.position.lerp(targetPosition, 0.1)
  const lookAtTarget = chassisPos.clone()
  lookAtTarget.y += 1
  camera.lookAt(lookAtTarget)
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
