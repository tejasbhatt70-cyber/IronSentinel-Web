# 3D Model Credits

All 3D models are free **CC0 1.0 Universal** (public domain) assets. No login or payment was needed.
CC0 allows commercial use and does not require attribution. This list is kept as a courtesy.

## City buildings (realistic set)

| File in game | Model | Source |
| --- | --- | --- |
| `art-deco-skyscraper.glb` | Art Deco Skyscraper | https://mint.gg/free-3d-models/art-deco-skyscraper |
| `hotel-building.glb` | Hotel Building | https://mint.gg/free-3d-models/hotel-building |
| `modern-office-building.glb` | Modern Office Building | https://mint.gg/free-3d-models/modern-office-building |
| `mid-rise-office-building.glb` | Mid-Rise Office Building | https://mint.gg/free-3d-models/mid-rise-office-building |
| `glass-office-building.glb` | Glass Office Building | https://mint.gg/free-3d-models/glass-office-building |
| `glass-skyscraper-tower.glb` | Glass Skyscraper Tower | https://mint.gg/free-3d-models/glass-skyscraper-tower |
| `modern-office-skyscraper.glb` | Modern Office Skyscraper | https://mint.gg/free-3d-models/modern-office-skyscraper |
| `galata-tower.glb` | Galata Tower | https://mint.gg/free-3d-models/galata-tower |
| `cyberpunk-city-building.glb` | Cyberpunk City Building | https://mint.gg/free-3d-models/cyberpunk-city-building |
| `office-tower.glb` | Office Tower (Grab3D, CC0) | https://grab3d.com/models/buildings/office-tower |

## Characters, enemies, vehicles

| File in game | Model | Source |
| --- | --- | --- |
| `hd/hero.glb` (made in Blender from `sci-fi-combat-armor-suit.glb`) | Sci-Fi Combat Armor Suit | https://mint.gg/free-3d-models/sci-fi-combat-armor-suit |
| `battle-robot.glb` | Battle Robot (A.I.M. Titan boss) | https://mint.gg/free-3d-models/battle-robot |
| `quadcopter-drone.glb` | Quadcopter Drone | https://mint.gg/free-3d-models/quadcopter-drone |
| `sci-fi-hover-drone.glb` | Sci-Fi Hover Drone | https://mint.gg/free-3d-models/sci-fi-hover-drone |
| `military-surveillance-drone.glb` | Military Surveillance Drone | https://mint.gg/free-3d-models/military-surveillance-drone |
| `army-cargo-truck.glb` | Army Cargo Truck | https://mint.gg/free-3d-models/army-cargo-truck |
| `cyberpunk-sports-car.glb` | Cyberpunk Sports Car | https://mint.gg/free-3d-models/cyberpunk-sports-car |
| `futuristic-concept-car.glb` | Futuristic Concept Car | https://mint.gg/free-3d-models/futuristic-concept-car |
| `autonomous-robotaxi-pod.glb` | Autonomous Robotaxi Pod | https://mint.gg/free-3d-models/autonomous-robotaxi-pod |
| `futuristic-flying-car.glb` | Futuristic Flying Car | https://mint.gg/free-3d-models/futuristic-flying-car |

## What Blender changed

`scripts/blender_hd.py` runs in Blender 5.3 (headless) to make `hd/hero.glb`:
it clears the baked split normals, rebuilds smooth shading with sharp hard edges (42°), and adds a
glossy clear coat to the armor material (car-paint look), then re-exports the GLB.
`scripts/blender_to_fbx.py` converts every model to FBX for Unreal Engine (output in `unreal/Import`).

## Recolor in the game

The player suit starts white and blue. At load time the game swaps its texture colors
(`heroPalette` in `src/assets.js`): white plates become gold, blue panels become red. The Titan
(`titanPalette`) and the drones (`roguePalette`) get a crimson / red-orange repaint the same way.

## Built in code (not downloaded)

Sky with clouds, sun, terrain, forests, lakes, water shader, city ground/roads, Stark Tower and
landing pad, central park, sky rings, explosions, the Unibeam, the deflector shield, pylons,
meltdown cores, all sound effects, and all HTML/CSS interface.

This is a fan-made project with the original title "Iron Sentinel". It does not include any
Marvel models, logos or art.
