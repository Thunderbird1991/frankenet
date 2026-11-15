---
inclusion: fileMatch
fileMatchPattern: "src/**/*.ts"
---

# Three.js and TypeScript conventions

1. TypeScript strict mode. No `any` in adapters.
2. Each floor is a module exporting `mount(scene, ctx)` and `dispose()`. `dispose()` must free every geometry, material, texture and event listener it created. Leaving a floor must not leak GPU memory.
3. Reuse geometries and materials. Use `InstancedMesh` for repeated props (cables, candles, bricks, server racks).
4. Live data never touches the render loop directly. Adapters push into ring buffers; the render loop reads at most 4 visual pulses per second from RIS Live.
5. RIS Live WebSocket subscribes with a filter (`host: "rrc00"`, `type: "UPDATE"`) and is closed when the Finale unmounts.
6. Target 60 FPS on a mid range laptop. Keep draw calls low, shadows only on hero props, pixel ratio capped at 2.
7. Large `.glb` hero props are Draco compressed and lazy loaded per floor.
8. Any network call goes through `src/adapters/`, never directly from a floor module.
