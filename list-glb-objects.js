import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import * as THREE from 'three'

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

async function loadGLB(filename) {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader()
    const dracoLoader = new DRACOLoader()
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/')
    loader.setDRACOLoader(dracoLoader)

    loader.load(
      `/models/${filename}`,
      (gltf) => {
        const objects = []
        gltf.scene.traverse((node) => {
          if (node.type === 'Mesh' || node.type === 'Group') {
            objects.push({
              name: node.name,
              type: node.type,
              hasGeometry: !!node.geometry
            })
          }
        })
        resolve(objects)
      },
      undefined,
      (error) => reject(error)
    )
  })
}

async function listAllGLBObjects() {
  for (const file of glbFiles) {
    try {
      console.log(`\n=== ${file} ===`)
      const objects = await loadGLB(file)
      results[file] = objects.map(obj => obj.name).filter(name => name)

      console.log(`Total objects: ${objects.length}`)
      objects.forEach((obj, i) => {
        console.log(`  [${i}] ${obj.name || '(unnamed)'} (${obj.type})${obj.hasGeometry ? ' +geometry' : ''}`)
      })
    } catch (error) {
      console.error(`Error loading ${file}:`, error)
    }
  }

  console.log('\n\n=== SUMMARY - Copy this to use in your code ===\n')
  Object.entries(results).forEach(([file, names]) => {
    console.log(`// ${file}`)
    console.log(JSON.stringify(names, null, 2))
    console.log()
  })
}

// Wait for page to be ready
if (typeof window !== 'undefined') {
  window.listAllGLBObjects = listAllGLBObjects
  console.log('Run listAllGLBObjects() to see all objects in GLB files')
}
