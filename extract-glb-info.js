import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import * as THREE from 'three'
import fs from 'fs'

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

async function extractGLBInfo(filename) {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader()
    const dracoLoader = new DRACOLoader()
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/')
    loader.setDRACOLoader(dracoLoader)

    loader.load(
      `./public/models/${filename}`,
      (gltf) => {
        const info = {
          filename,
          scene: {
            name: gltf.scene.name || '(unnamed)',
            type: gltf.scene.type,
            childCount: gltf.scene.children.length
          },
          nodes: [],
          meshes: [],
          materials: [],
          animations: gltf.animations.map(anim => ({
            name: anim.name,
            duration: anim.duration,
            tracks: anim.tracks.length
          }))
        }

        // Traverse scene and collect all nodes
        gltf.scene.traverse((node) => {
          const nodeInfo = {
            name: node.name || '(unnamed)',
            type: node.type,
            position: [node.position.x, node.position.y, node.position.z],
            rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
            scale: [node.scale.x, node.scale.y, node.scale.z]
          }

          // If it's a mesh, add mesh-specific info
          if (node.type === 'Mesh') {
            nodeInfo.geometry = {
              type: node.geometry.type,
              vertexCount: node.geometry.attributes.position?.count || 0,
              hasNormals: !!node.geometry.attributes.normal,
              hasUVs: !!node.geometry.attributes.uv,
              hasColors: !!node.geometry.attributes.color
            }

            nodeInfo.material = {
              name: node.material.name || '(unnamed)',
              type: node.material.type,
              color: node.material.color ? node.material.color.getHexString() : null,
              transparent: node.material.transparent,
              opacity: node.material.opacity
            }

            info.meshes.push({
              name: node.name,
              vertexCount: nodeInfo.geometry.vertexCount,
              materialName: nodeInfo.material.name
            })
          }

          // If it's a group, note it
          if (node.type === 'Group') {
            nodeInfo.childCount = node.children.length
          }

          info.nodes.push(nodeInfo)
        })

        // Collect unique materials
        const materialSet = new Set()
        gltf.scene.traverse((node) => {
          if (node.material) {
            if (Array.isArray(node.material)) {
              node.material.forEach(mat => {
                if (!materialSet.has(mat.name || mat.uuid)) {
                  materialSet.add(mat.name || mat.uuid)
                  info.materials.push({
                    name: mat.name || '(unnamed)',
                    type: mat.type,
                    color: mat.color ? mat.color.getHexString() : null,
                    transparent: mat.transparent,
                    opacity: mat.opacity,
                    side: mat.side === THREE.FrontSide ? 'FrontSide' :
                          mat.side === THREE.BackSide ? 'BackSide' :
                          mat.side === THREE.DoubleSide ? 'DoubleSide' : 'Unknown'
                  })
                }
              })
            } else {
              if (!materialSet.has(node.material.name || node.material.uuid)) {
                materialSet.add(node.material.name || node.material.uuid)
                info.materials.push({
                  name: node.material.name || '(unnamed)',
                  type: node.material.type,
                  color: node.material.color ? node.material.color.getHexString() : null,
                  transparent: node.material.transparent,
                  opacity: node.material.opacity,
                  side: node.material.side === THREE.FrontSide ? 'FrontSide' :
                        node.material.side === THREE.BackSide ? 'BackSide' :
                        node.material.side === THREE.DoubleSide ? 'DoubleSide' : 'Unknown'
                })
              }
            }
          }
        })

        resolve(info)
      },
      undefined,
      (error) => reject(error)
    )
  })
}

async function extractAllGLBs() {
  console.log('Extracting GLB information...\n')

  for (const file of glbFiles) {
    try {
      console.log(`Processing ${file}...`)
      const info = await extractGLBInfo(file)
      results[file] = info

      // Print summary
      console.log(`  ✓ Scene: ${info.scene.name}`)
      console.log(`  ✓ Nodes: ${info.nodes.length}`)
      console.log(`  ✓ Meshes: ${info.meshes.length}`)
      console.log(`  ✓ Materials: ${info.materials.length}`)
      console.log(`  ✓ Animations: ${info.animations.length}`)
      console.log()
    } catch (error) {
      console.error(`  ✗ Error loading ${file}:`, error.message)
    }
  }

  // Write detailed report to file
  const report = {
    generated: new Date().toISOString(),
    summary: {
      totalFiles: Object.keys(results).length,
      totalMeshes: Object.values(results).reduce((sum, r) => sum + r.meshes.length, 0),
      totalMaterials: Object.values(results).reduce((sum, r) => sum + r.materials.length, 0)
    },
    files: results
  }

  fs.writeFileSync('./glb-report.json', JSON.stringify(report, null, 2))
  console.log('✓ Full report saved to glb-report.json')

  // Write simple mesh name list
  const meshNames = {}
  Object.entries(results).forEach(([file, info]) => {
    meshNames[file] = info.meshes.map(m => m.name)
  })
  fs.writeFileSync('./glb-mesh-names.json', JSON.stringify(meshNames, null, 2))
  console.log('✓ Mesh names saved to glb-mesh-names.json')

  // Print summary table
  console.log('\n=== SUMMARY ===')
  console.log('File              | Meshes | Materials | Nodes | Animations')
  console.log('----------------- | ------ | --------- | ----- | ----------')
  Object.entries(results).forEach(([file, info]) => {
    const fileName = file.padEnd(17)
    const meshes = String(info.meshes.length).padStart(6)
    const materials = String(info.materials.length).padStart(9)
    const nodes = String(info.nodes.length).padStart(5)
    const anims = String(info.animations.length).padStart(10)
    console.log(`${fileName} | ${meshes} | ${materials} | ${nodes} | ${anims}`)
  })

  process.exit(0)
}

extractAllGLBs().catch(error => {
  console.error('Fatal error:', error)
  process.exit(1)
})
