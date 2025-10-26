import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const glbFiles = [
  'blocks.glb',
  'pillar.glb',
  'planes.glb',
  'road_wide.glb',
  'road.glb',
  'signs.glb',
  'wall_track.glb'
]

// GLB file format constants
const GLB_MAGIC = 0x46546C67 // "glTF"
const CHUNK_TYPE_JSON = 0x4E4F534A
const CHUNK_TYPE_BIN = 0x004E4942

function readUInt32LE(buffer, offset) {
  return buffer.readUInt32LE(offset)
}

function parseGLB(filepath) {
  const buffer = fs.readFileSync(filepath)

  // Read GLB header
  const magic = readUInt32LE(buffer, 0)
  if (magic !== GLB_MAGIC) {
    throw new Error('Not a valid GLB file')
  }

  const version = readUInt32LE(buffer, 4)
  const length = readUInt32LE(buffer, 8)

  // Read first chunk (JSON)
  const chunk0Length = readUInt32LE(buffer, 12)
  const chunk0Type = readUInt32LE(buffer, 16)

  if (chunk0Type !== CHUNK_TYPE_JSON) {
    throw new Error('First chunk is not JSON')
  }

  const jsonData = buffer.slice(20, 20 + chunk0Length).toString('utf-8')
  const gltf = JSON.parse(jsonData)

  return gltf
}

function extractGLBInfo(filename) {
  const filepath = path.join(__dirname, 'public', 'models', filename)

  if (!fs.existsSync(filepath)) {
    throw new Error(`File not found: ${filepath}`)
  }

  const gltf = parseGLB(filepath)

  const info = {
    filename,
    asset: gltf.asset,
    scenes: gltf.scenes || [],
    nodes: gltf.nodes || [],
    meshes: gltf.meshes || [],
    materials: gltf.materials || [],
    accessors: gltf.accessors || [],
    bufferViews: gltf.bufferViews || [],
    buffers: gltf.buffers || [],
    animations: gltf.animations || []
  }

  // Extract mesh names
  const meshNames = info.meshes.map((mesh, idx) => mesh.name || `Mesh_${idx}`)

  // Extract material names
  const materialNames = info.materials.map((mat, idx) => mat.name || `Material_${idx}`)

  // Extract node hierarchy
  const nodeInfo = info.nodes.map((node, idx) => ({
    index: idx,
    name: node.name || `Node_${idx}`,
    mesh: node.mesh !== undefined ? info.meshes[node.mesh]?.name || `Mesh_${node.mesh}` : null,
    children: node.children || [],
    translation: node.translation || [0, 0, 0],
    rotation: node.rotation || [0, 0, 0, 1],
    scale: node.scale || [1, 1, 1]
  }))

  return {
    filename,
    asset: info.asset,
    summary: {
      scenes: info.scenes.length,
      nodes: info.nodes.length,
      meshes: info.meshes.length,
      materials: info.materials.length,
      animations: info.animations.length
    },
    meshNames,
    materialNames,
    nodes: nodeInfo,
    rawGLTF: gltf
  }
}

async function extractAllGLBs() {
  console.log('Extracting GLB information...\n')

  const results = {}

  for (const file of glbFiles) {
    try {
      console.log(`Processing ${file}...`)
      const info = extractGLBInfo(file)
      results[file] = info

      console.log(`  ✓ Meshes: ${info.meshNames.length}`)
      console.log(`  ✓ Materials: ${info.materialNames.length}`)
      console.log(`  ✓ Nodes: ${info.nodes.length}`)
      console.log(`  ✓ Animations: ${info.summary.animations}`)
      console.log()
    } catch (error) {
      console.error(`  ✗ Error: ${error.message}\n`)
    }
  }

  // Write detailed report
  const report = {
    generated: new Date().toISOString(),
    summary: {
      totalFiles: Object.keys(results).length,
      totalMeshes: Object.values(results).reduce((sum, r) => sum + r.meshNames.length, 0),
      totalMaterials: Object.values(results).reduce((sum, r) => sum + r.materialNames.length, 0)
    },
    files: results
  }

  fs.writeFileSync('./glb-report.json', JSON.stringify(report, null, 2))
  console.log('✓ Full report saved to glb-report.json')

  // Write simple mesh names
  const meshNames = {}
  Object.entries(results).forEach(([file, info]) => {
    meshNames[file] = info.meshNames
  })
  fs.writeFileSync('./glb-mesh-names.json', JSON.stringify(meshNames, null, 2))
  console.log('✓ Mesh names saved to glb-mesh-names.json')

  // Write material names
  const materialNames = {}
  Object.entries(results).forEach(([file, info]) => {
    materialNames[file] = info.materialNames
  })
  fs.writeFileSync('./glb-material-names.json', JSON.stringify(materialNames, null, 2))
  console.log('✓ Material names saved to glb-material-names.json')

  // Print summary table
  console.log('\n=== SUMMARY ===')
  console.log('File              | Meshes | Materials | Nodes | Animations')
  console.log('----------------- | ------ | --------- | ----- | ----------')
  Object.entries(results).forEach(([file, info]) => {
    const fileName = file.padEnd(17)
    const meshes = String(info.meshNames.length).padStart(6)
    const materials = String(info.materialNames.length).padStart(9)
    const nodes = String(info.nodes.length).padStart(5)
    const anims = String(info.summary.animations).padStart(10)
    console.log(`${fileName} | ${meshes} | ${materials} | ${nodes} | ${anims}`)
  })

  // Print all mesh names
  console.log('\n=== MESH NAMES BY FILE ===\n')
  Object.entries(results).forEach(([file, info]) => {
    console.log(`${file}:`)
    info.meshNames.forEach((name, idx) => {
      console.log(`  [${idx}] ${name}`)
    })
    console.log()
  })
}

extractAllGLBs().catch(error => {
  console.error('Fatal error:', error)
  process.exit(1)
})
