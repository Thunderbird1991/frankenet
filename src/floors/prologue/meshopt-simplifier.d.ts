// three ships meshopt_simplifier.module.js without types. Only what glbInstances.ts uses.
declare module 'three/examples/jsm/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    simplifyWithAttributes(
      indices: Uint16Array | Uint32Array,
      positions: Float32Array,
      positionStride: number,
      attributes: Float32Array,
      attributeStride: number,
      attributeWeights: number[],
      vertexLock: Uint8Array | null,
      targetIndexCount: number,
      targetError: number,
      flags?: string[],
    ): [Uint32Array, number];
    /** Rewrites `indices` in place. Returns the old-to-new vertex map (0xffffffff for dropped vertices) and the new vertex count. */
    compactMesh(indices: Uint32Array): [Uint32Array, number];
  };
}
