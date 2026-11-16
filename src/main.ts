import { Engine } from './engine/engine';
import { createStubFloor } from './floors/stub';

const canvas = document.querySelector<HTMLCanvasElement>('#stage');
if (!canvas) throw new Error('#stage canvas missing from index.html');

// Stub floor until the real floors arrive (task 8.1 replaces this map).
const engine = new Engine({ canvas, floors: { prologue: createStubFloor } });
void engine.start('prologue');
