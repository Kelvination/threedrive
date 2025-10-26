// Block IDs from blocks1.json in order (z: 108 -> 0)
const blockIdsInOrder = [
  5,   // Start (z=108)
  29,  // z=104
  53,  // z=100
  54,  // z=96
  68,  // z=92
  69,  // z=88
  70,  // z=84
  71,  // z=80
  72,  // z=76
  73,  // z=72
  86,  // z=68
  85,  // z=64
  152, // z=56
  151, // z=52
  87,  // z=44
  88,  // z=40
  144, // z=36
  140, // z=32
  155, // z=28
  141, // z=24
  154, // z=20
  153, // z=16
  130, // z=12
  131, // z=8
  132, // z=4
  133  // z=0
]

// When you run listAllGLBObjects(), paste the blocks.glb array here
// Example: const blockNamesInGLB = ['Block', 'Start', 'BlockSlopeUp', ...]

// Then run this to create the mapping:
function createBlockMapping(blockNamesInGLB) {
  const mapping = {}

  blockIdsInOrder.forEach((id, index) => {
    if (index < blockNamesInGLB.length) {
      mapping[id] = blockNamesInGLB[index]
      console.log(`${id}: '${blockNamesInGLB[index]}',`)
    }
  })

  return mapping
}

// Copy this to browser console after running listAllGLBObjects()
console.log('Block IDs in order:', blockIdsInOrder)
console.log('\nRun: createBlockMapping([...paste blocks.glb array here...])')
