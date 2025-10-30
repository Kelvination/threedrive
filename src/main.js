import './style.css'
import * as THREE from 'three'
import { GUI } from 'lil-gui'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { parseTrackCode } from './trackDecoder.js'

let scene, camera, renderer
let physicsWorld
let vehicle, vehicleChassis
let wheelMeshes = []
let keyStates = {}
let Ammo
let gui
let coordsDisplay
let loadedGLBs = {}  // Store all loaded GLB files
let modelMap = null  // Store the model_map.json data
let placeBlockFunc = null
let shapeCache = {}  // Cache physics shapes by block ID to reuse them

// Performance monitoring
let lastTime = performance.now()
let frameCount = 0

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
  loadGLBTrack('splinetrack.glb') // Load GLB track by default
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
  renderer.shadowMap.enabled = false // Disable shadows completely for performance
  document.querySelector('#app').appendChild(renderer.domElement)
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.6)
  scene.add(ambientLight)
  const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8)
  directionalLight.position.set(50, 100, 50)
  directionalLight.castShadow = false // Shadows disabled for performance
  scene.add(directionalLight)
}

function createGround() {
  const groundGeometry = new THREE.PlaneGeometry(2000, 2000)
  const groundMaterial = new THREE.MeshLambertMaterial({ color: 0x4a4a4a, flatShading: true })
  const groundMesh = new THREE.Mesh(groundGeometry, groundMaterial)
  groundMesh.rotation.x = -Math.PI / 2
  groundMesh.receiveShadow = false // Shadows disabled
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

async function loadModelMap() {
  try {
    const response = await fetch('/model_map.json')
    modelMap = await response.json()
    console.log('Model map loaded:', modelMap.trackParts.length, 'track parts')
    return modelMap
  } catch (error) {
    console.error('Failed to load model_map.json:', error)
    return null
  }
}

async function loadAllGLBs() {
  if (!modelMap) {
    await loadModelMap()
  }

  const loader = new GLTFLoader()
  const dracoLoader = new DRACOLoader()
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/')
  loader.setDRACOLoader(dracoLoader)

  const glbFiles = modelMap.glbFiles
  const loadPromises = []

  for (const [key, filename] of Object.entries(glbFiles)) {
    const promise = new Promise((resolve, reject) => {
      loader.load(
        `/models/${filename}`,
        (gltf) => {
          loadedGLBs[key] = gltf
          console.log(`Loaded ${key}: ${filename}`)
          resolve()
        },
        undefined,
        (error) => {
          console.error(`Error loading ${key}:`, error)
          reject(error)
        }
      )
    })
    loadPromises.push(promise)
  }

  await Promise.all(loadPromises)
  console.log('All GLB files loaded:', Object.keys(loadedGLBs))
}

// Load a GLB file as a track
async function loadGLBTrack(filename = 'splinetrack.glb') {
  try {
    const loader = new GLTFLoader()
    const dracoLoader = new DRACOLoader()
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/')
    loader.setDRACOLoader(dracoLoader)

    const gltf = await new Promise((resolve, reject) => {
      loader.load(
        `/${filename}`,
        (gltf) => {
          console.log(`Loaded GLB track: ${filename}`)
          resolve(gltf)
        },
        undefined,
        (error) => {
          console.error(`Error loading GLB track ${filename}:`, error)
          reject(error)
        }
      )
    })

    // Clone the scene to add it to our scene
    const trackModel = gltf.scene.clone()
    
    // Scale the track by 5x
    trackModel.scale.set(5, 5, 5)
    
    // Swap Y and Z by modifying geometry vertices
    trackModel.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const positions = child.geometry.attributes.position
        if (positions) {
          const posArray = positions.array
          // Swap Y and Z for each vertex (positions are x, y, z, x, y, z, ...)
          for (let i = 0; i < posArray.length; i += 3) {
            const y = posArray[i + 1]
            const z = posArray[i + 2]
            posArray[i + 1] = z  // Y becomes Z
            posArray[i + 2] = y  // Z becomes Y
          }
          positions.needsUpdate = true
          child.geometry.computeBoundingBox()
        }
      }
    })
    
    // Disable shadows for performance
    trackModel.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = false
        child.receiveShadow = false
      }
    })

    // Add track to scene first so we can compute world transforms
    scene.add(trackModel)

    // Update matrix world so we can get correct world positions
    trackModel.updateMatrixWorld(true)

    // Add physics collision for each mesh in the track
    trackModel.traverse((child) => {
      if (child.isMesh && child.geometry) {
        // Get the world position and rotation
        const worldPosition = new THREE.Vector3()
        const worldQuaternion = new THREE.Quaternion()
        const worldScale = new THREE.Vector3()
        child.getWorldPosition(worldPosition)
        child.getWorldQuaternion(worldQuaternion)
        child.getWorldScale(worldScale)

        // Get geometry data
        const geometry = child.geometry
        const positions = geometry.attributes.position
        const indices = geometry.index

        if (!positions || positions.count === 0) {
          return
        }

        // Create triangle mesh shape from actual geometry
        const triangleMesh = new Ammo.btTriangleMesh()

        // Get vertices array
        const vertices = positions.array
        const vertexCount = positions.count

        // Get indices if available, otherwise generate them
        let indexArray
        let indexCount
        if (indices) {
          indexArray = indices.array
          indexCount = indices.count
        } else {
          // Generate indices if not present (assume triangles)
          indexCount = vertexCount
          indexArray = new Uint32Array(vertexCount)
          for (let i = 0; i < vertexCount; i++) {
            indexArray[i] = i
          }
        }

        // Add triangles to the mesh
        // Note: After swapping Y and Z, vertices are (x, z, y) format
        for (let i = 0; i < indexCount; i += 3) {
          const i0 = indexArray[i] * 3
          const i1 = indexArray[i + 1] * 3
          const i2 = indexArray[i + 2] * 3

          // Get vertices (already swapped: x, z, y)
          const v0 = new Ammo.btVector3(vertices[i0], vertices[i0 + 1], vertices[i0 + 2])
          const v1 = new Ammo.btVector3(vertices[i1], vertices[i1 + 1], vertices[i1 + 2])
          const v2 = new Ammo.btVector3(vertices[i2], vertices[i2 + 1], vertices[i2 + 2])

          // Apply world scale
          v0.op_mul(worldScale.x)
          v1.op_mul(worldScale.x)
          v2.op_mul(worldScale.x)

          triangleMesh.addTriangle(v0, v1, v2, true) // true = remove duplicate vertices

          // Clean up temporary vectors
          Ammo.destroy(v0)
          Ammo.destroy(v1)
          Ammo.destroy(v2)
        }

        // Create BVH triangle mesh shape (optimized for static meshes)
        const useQuantizedAabbCompression = true
        const meshShape = new Ammo.btBvhTriangleMeshShape(triangleMesh, useQuantizedAabbCompression, true)

        // Create physics body at origin (mesh vertices are already in world space)
        const trackTransform = new Ammo.btTransform()
        trackTransform.setIdentity()
        trackTransform.setOrigin(new Ammo.btVector3(
          worldPosition.x,
          worldPosition.y,
          worldPosition.z
        ))
        trackTransform.setRotation(new Ammo.btQuaternion(
          worldQuaternion.x,
          worldQuaternion.y,
          worldQuaternion.z,
          worldQuaternion.w
        ))

        const motionState = new Ammo.btDefaultMotionState(trackTransform)
        const rbInfo = new Ammo.btRigidBodyConstructionInfo(
          0, // mass = 0 for static objects
          motionState,
          meshShape,
          new Ammo.btVector3(0, 0, 0)
        )
        const trackBody = new Ammo.btRigidBody(rbInfo)
        trackBody.setFriction(0.8)
        trackBody.setActivationState(4) // DISABLE_DEACTIVATION
        physicsWorld.addRigidBody(trackBody)

        // Add visual debug mesh to show physics body (clone the actual geometry)
        const debugGeometry = geometry.clone()
        const debugMaterial = new THREE.MeshBasicMaterial({
          color: 0x00ff00,
          wireframe: true,
          transparent: true,
          opacity: 0.5
        })
        const debugMesh = new THREE.Mesh(debugGeometry, debugMaterial)
        debugMesh.position.copy(worldPosition)
        debugMesh.quaternion.copy(worldQuaternion)
        debugMesh.scale.copy(worldScale)
        scene.add(debugMesh)
      }
    })

    console.log(`Successfully loaded and added physics for GLB track: ${filename}`)
  } catch (error) {
    console.error(`Failed to load GLB track ${filename}:`, error)
  }
}

function loadBlocks() {
  // Load model map and all GLBs first
  loadModelMap().then(loadAllGLBs).then(() => {
    console.log('All models ready')

    // Helper function to place any block type by ID
    const placeBlock = (blockId, x, y, z, rotation = 0, dir = 0) => {
      // Find block definition in model map
      const trackPart = modelMap.trackParts.find(part => part.id === blockId)
      if (!trackPart) {
        console.warn(`Block ID ${blockId} not found in model map`)
        return
      }

      // Get the first model (some blocks have multiple models like pillars)
      const modelDef = trackPart.models[0]
      const glbKey = modelDef.glb
      const meshName = modelDef.mesh


      // Get the loaded GLB
      const gltf = loadedGLBs[glbKey]
      if (!gltf) {
        console.warn(`GLB ${glbKey} not loaded`)
        return
      }

      // Scale factor: PolyTrack uses 4 units per block, GLB blocks are ~20 units
      // So we need to scale coordinates by 5 (20/4 = 5)
      const SCALE_FACTOR = 5
      x *= SCALE_FACTOR
      y *= SCALE_FACTOR
      z *= SCALE_FACTOR

      // Find the node in the GLB (nodes are the named objects in the scene hierarchy)
      // Check for exact match or prefix match with underscore/number
      let blockNode = null
      gltf.scene.traverse((node) => {
        // Look for any node (Group or Mesh) with the matching name
        // Exact match
        if (node.name === meshName) {
          blockNode = node
        }
        // Prefix match with _number (e.g., "Start" matches "Start_1")
        else if (!blockNode && node.name.startsWith(meshName + '_')) {
          blockNode = node
        }
      })

      if (!blockNode) {
        console.warn(`Node ${meshName} not found in ${glbKey}`)
        return
      }

      // If we found a Group, look for the first Mesh child
      if (blockNode.type === 'Group') {
        let meshChild = null
        blockNode.traverse((child) => {
          if (!meshChild && child.type === 'Mesh') {
            meshChild = child
          }
        })
        if (meshChild) {
          blockNode = meshChild
        } else {
          console.warn(`No mesh found in group ${meshName}`)
          return
        }
      }

      // Clone the block but preserve its transforms from the GLB
      const block = blockNode.clone(true)

      // Some meshes have their geometry oriented vertically in the GLB
      // We need to rotate them to lay flat by modifying the geometry
      if (meshName === 'TurnShort' || meshName === 'TurnSharp' || meshName === 'TurnLong') {
        // Clone the geometry so we don't modify the original
        block.geometry = block.geometry.clone()

        // First, lay the turn flat
        block.geometry.rotateX(Math.PI / 2)
        block.geometry.rotateZ(Math.PI / 2)

        // Compute bounding box to find current bounds
        block.geometry.computeBoundingBox()
        const bbox = block.geometry.boundingBox

        // For a turn piece, we want the inner corner (min X, min Z) to be at origin
        // Translate the geometry so the minimum corner is at (0, 0, 0)
        block.geometry.translate(-bbox.min.x, -bbox.min.y, -bbox.min.z)

        // Recalculate bounding box after translation
        block.geometry.computeBoundingBox()
      }

      // Create a parent container
      const blockContainer = new THREE.Group()
      blockContainer.add(block)

      // Apply game rotation to the CONTAINER (world-space Y rotation)
      let rotationY = (rotation * Math.PI / 2)

      // Turn pieces need an additional rotation offset because of how we corrected their geometry
      // After the rotateX + rotateZ, the turn's "forward" direction is rotated
      if (meshName === 'TurnShort' || meshName === 'TurnSharp' || meshName === 'TurnLong') {
        // Try different offsets to find the right one
        rotationY += Math.PI / 2  // Try -90° instead of +90°
      }

      blockContainer.rotation.y = rotationY

      // Position the container - add Y offset to prevent z-fighting
      blockContainer.position.set(x, y + 0.1, z)

      // DEBUG: Show the pivot point (container origin) with a red sphere for ALL blocks
      const pivotGeometry = new THREE.SphereGeometry(1, 8, 8)
      const pivotMaterial = new THREE.MeshBasicMaterial({ color: 0xff0000 })
      const pivotSphere = new THREE.Mesh(pivotGeometry, pivotMaterial)
      pivotSphere.position.copy(blockContainer.position)
      scene.add(pivotSphere)

      // Disable shadows for better performance
      blockContainer.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = false
          child.receiveShadow = false
        }
      })

      // Add container to scene
      scene.add(blockContainer)

      // Calculate bounding box AFTER rotation from the container
      const bbox = new THREE.Box3().setFromObject(blockContainer)
      const bboxSize = new THREE.Vector3()
      bbox.getSize(bboxSize)

      // Get the CENTER of the bounding box for physics body position
      const bboxCenter = new THREE.Vector3()
      bbox.getCenter(bboxCenter)

      // Create physics box using the rotated bounding box dimensions
      const halfExtents = new Ammo.btVector3(
        bboxSize.x / 2,
        bboxSize.y / 2,
        bboxSize.z / 2
      )
      const boxShape = new Ammo.btBoxShape(halfExtents)

      // Create physics body at the BOUNDING BOX CENTER (not container position)
      const blockTransform = new Ammo.btTransform()
      blockTransform.setIdentity()
      blockTransform.setOrigin(new Ammo.btVector3(
        bboxCenter.x,
        bboxCenter.y,
        bboxCenter.z
      ))

      // Apply the SAME rotation to physics body
      const quat = new THREE.Quaternion()
      quat.setFromEuler(blockContainer.rotation)
      blockTransform.setRotation(new Ammo.btQuaternion(quat.x, quat.y, quat.z, quat.w))

      const motionState = new Ammo.btDefaultMotionState(blockTransform)
      const rbInfo = new Ammo.btRigidBodyConstructionInfo(
        0, // mass = 0 for static objects
        motionState,
        boxShape,
        new Ammo.btVector3(0, 0, 0)
      )
      const blockBody = new Ammo.btRigidBody(rbInfo)
      blockBody.setFriction(0.8)
      // Disable deactivation for static objects (they don't need sleeping)
      blockBody.setActivationState(4) // DISABLE_DEACTIVATION
      physicsWorld.addRigidBody(blockBody)

      // DEBUG: Add visual box to show physics body
      const debugGeometry = new THREE.BoxGeometry(bboxSize.x, bboxSize.y, bboxSize.z)
      const debugMaterial = new THREE.MeshBasicMaterial({
        color: 0x00ff00,
        wireframe: true,
        transparent: true,
        opacity: 0.5
      })
      const debugBox = new THREE.Mesh(debugGeometry, debugMaterial)
      debugBox.position.copy(bboxCenter)
      debugBox.rotation.copy(blockContainer.rotation)
      scene.add(debugBox)

      console.log(`Placed block ID ${blockId} (${meshName}) at (${x}, ${y}, ${z}) | Dir: ${dir} | Rot: ${rotation} | Size: (${bboxSize.x.toFixed(2)}, ${bboxSize.y.toFixed(2)}, ${bboxSize.z.toFixed(2)})`)
    }

    // Make placeBlock available globally
    placeBlockFunc = placeBlock

    // Auto-load testrac.json track
    console.log('Auto-loading testrac.json...')
    loadTrackFromFile('testrac.json')
  }).catch((error) => {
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

  const now = performance.now()
  frameCount++

  // Log FPS every 60 frames
  // if (frameCount % 60 === 0) {
  //   const fps = 60000 / (now - lastTime)
  //   console.log(`FPS: ${fps.toFixed(1)}`)
  //   lastTime = now
  // }

  if (physicsWorld) {
    physicsWorld.stepSimulation(1 / 60, 10)
  }
  updateVehicle()
  renderer.render(scene, camera)
}

// Setup track loader
function setupTrackLoader() {
  const trackCodeInput = document.getElementById('track-code')
  const loadTrackButton = document.getElementById('load-track')

  loadTrackButton.addEventListener('click', () => {
    const trackCode = trackCodeInput.value.trim()
    if (!trackCode) {
      alert('Please paste a track code')
      return
    }

    try {
      const trackData = parseTrackCode(trackCode)
      console.log('Parsed track:', trackData)
      loadTrackFromData(trackData)
      trackCodeInput.value = ''
      alert(`Loaded track: ${trackData.name} by ${trackData.author}`)
    } catch (error) {
      console.error('Failed to parse track code:', error)
      alert('Failed to parse track code. Please check the format.')
    }
  })
}

// Load track from parsed data
function loadTrackFromData(trackData) {
  if (!placeBlockFunc) {
    console.error('Blocks not loaded yet')
    return
  }

  if (!modelMap) {
    console.error('Model map not loaded yet')
    return
  }

  console.log(`Loading track: ${trackData.name}`)
  console.log(`Author: ${trackData.author}`)
  console.log(`Parts: ${trackData.parts.length}`)

  // Place each block from the track data
  trackData.parts.forEach(part => {
    const blockId = part.id

    part.blocks.forEach(block => {
      // Get direction from dir field (or dir.id if it's an object)
      const dir = typeof block.dir === 'object' ? block.dir.id : block.dir

      // Place the block using block ID with rotation and direction
      placeBlockFunc(blockId, block.x, block.y, block.z, block.rotation, dir)
    })
  })
}

// Load track from JSON file
async function loadTrackFromFile(filename) {
  try {
    const response = await fetch(`/tracks/${filename}`)
    const trackData = await response.json()
    console.log(`Loaded track file: ${filename}`)
    loadTrackFromData(trackData)
    return trackData
  } catch (error) {
    console.error(`Failed to load track file ${filename}:`, error)
    return null
  }
}

// Initialize track loader after DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupTrackLoader)
} else {
  setupTrackLoader()
}

// Block IDs from blocks1.json in order
const BLOCK_IDS_IN_ORDER = [
  5, 29, 53, 54, 68, 69, 70, 71, 72, 73, 86, 85, 152, 151,
  87, 88, 144, 140, 155, 141, 154, 153, 130, 131, 132, 133
]

// Helper to create block mapping
window.createBlockMapping = function(blockNamesInGLB) {
  const mapping = {}
  console.log('\n=== BLOCK MAPPING ===')
  BLOCK_IDS_IN_ORDER.forEach((id, index) => {
    if (index < blockNamesInGLB.length) {
      mapping[id] = blockNamesInGLB[index]
      console.log(`  ${id}: '${blockNamesInGLB[index]}',`)
    }
  })
  console.log('\nCopy the above into BLOCK_ID_MAP in main.js')
  return mapping
}

// Utility function to list all objects in GLB files
window.listAllGLBObjects = async function() {
  const glbFiles = [
    'blocks.glb',
    'pillar.glb',
    'planes.glb',
    'road_wide.glb',
    'road.glb',
    'signs.glb',
    'wall_track.glb'
  ]

  const results = {}

  for (const file of glbFiles) {
    try {
      const loader = new GLTFLoader()
      const dracoLoader = new DRACOLoader()
      dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/')
      loader.setDRACOLoader(dracoLoader)

      const gltf = await new Promise((resolve, reject) => {
        loader.load(`/models/${file}`, resolve, undefined, reject)
      })

      const meshNames = []
      gltf.scene.traverse((node) => {
        if (node.type === 'Mesh' && node.name) {
          meshNames.push(node.name)
        }
      })

      results[file] = meshNames
      console.log(`\n=== ${file} ===`)
      console.log(meshNames)
    } catch (error) {
      console.error(`Error loading ${file}:`, error)
    }
  }

  console.log('\n\n=== COMPLETE RESULTS ===')
  console.log(JSON.stringify(results, null, 2))
  return results
}
