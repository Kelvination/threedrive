# Three Drive - Basic Driving Game

A simple 3D driving game built with Three.js and Ammo.js (Bullet Physics), inspired by PolyTrack and Trackmania.

![Game Screenshot](.playwright-mcp/game-working.png)

## Features

- **Realistic Physics**: Powered by Ammo.js (Bullet Physics Engine)
- **Simple Controls**: Arrow keys and space for driving
- **PolyTrack-style Visuals**: Flat colors and clean, minimal design
- **Smooth Camera**: Third-person follow camera
- **Responsive**: Works on any modern browser

## Controls

- **↑ (Arrow Up)**: Accelerate forward
- **← → (Arrow Left/Right)**: Steer left/right
- **↓ (Arrow Down)**: Brake or reverse
- **Space**: Brake or reverse (same as down arrow)

## Getting Started

### Prerequisites

- Node.js (v14 or higher)
- npm or yarn

### Installation

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

### Development

The dev server will start at `http://localhost:5173/` (or another port if that's in use).

## Project Structure

```
threedrive/
├── public/
│   └── ammo.js          # Ammo.js physics engine
├── src/
│   ├── main.js          # Main game logic
│   └── style.css        # Minimal styling
├── index.html           # HTML entry point
└── package.json         # Dependencies
```

## Technical Details

### Physics

- **Engine**: Ammo.js (WebAssembly port of Bullet Physics)
- **Vehicle**: Raycast vehicle with 4 wheels
- **Suspension**: Tuned for arcade-style responsive handling
- **Friction**: Configured for smooth sliding and drifting

### Graphics

- **Renderer**: Three.js WebGL
- **Lighting**: Simple ambient + directional light
- **Shadows**: Enabled for depth perception
- **Style**: Flat-shaded PolyTrack aesthetic

## Car Specifications

- **Body**: 2m × 0.8m × 4m rectangular prism (red)
- **Wheels**: 4 cylinders (0.4m radius, 0.3m width, black)
- **Mass**: 800 kg
- **Engine Force**: 2000 N
- **Max Steering**: 0.5 radians

## Future Improvements

Ideas for expanding the game:

- [ ] Add ramps and obstacles
- [ ] Checkpoint system
- [ ] Time trials
- [ ] Multiple cars with different handling
- [ ] Sound effects and music
- [ ] Mobile touch controls
- [ ] Leaderboards

## License

MIT

## Credits

Built with:
- [Three.js](https://threejs.org/) - 3D graphics
- [Ammo.js](https://github.com/kripken/ammo.js) - Physics simulation
- [Vite](https://vitejs.dev/) - Build tool
