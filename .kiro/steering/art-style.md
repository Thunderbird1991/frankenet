---
inclusion: fileMatch
fileMatchPattern: "src/(engine|floors|ui)/**"
---

# Clay horror art direction

## Look

1. Handmade plasticine: visible thumbprints, soft bevels, slightly uneven edges. Never glossy, never clean low poly.
2. All surfaces use `createClayMaterial()` from `src/engine/clayMaterial.ts` (roughness 0.88, metalness 0.08, shared procedural bump map). Do not create ad hoc `MeshStandardMaterial`s.
3. Palette: bruised purple `#3b2a4a`, dried blood `#6e1f1f`, verdigris copper `#4f7d6b`, candle amber `#e8a33d`, bone `#d9cfb8`, RPKI gold `#d4af37`, cursed red `#ff2a2a`.
4. UI neutral: charcoal clay `#1c1a1f` (UI plates and panels). It is the only colour outside the seven Palette colours, and only for 2D UI.
5. Lighting: low key, warm point lights from candles, cold rim light from windows, lightning flashes on telemetry spikes.

## Motion

1. Camera and WASD movement at 60 FPS (no motion sickness).
2. Everything "alive" (monster breathing, candles, packet ghosts, planchette) is stepped at 12 FPS using `getStopMotionTime()` so it reads like stop motion.

## HUD

1. 2D clay sprites on a transparent overlay. Big readable type. Provenance badges always visible next to live numbers.
2. Accessibility: every color coded state also has an icon or text label (Sealed, Cursed, Unprotected).

## No copyrighted material

No real brand logos, movie characters or copyrighted music. All monsters and props are original.
