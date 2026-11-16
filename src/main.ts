import { Engine } from './engine/engine';
import { FLOORS } from './floors';

const canvas = document.querySelector<HTMLCanvasElement>('#stage');
if (!canvas) throw new Error('#stage canvas missing from index.html');

const engine = new Engine({ canvas, floors: FLOORS });
void engine.start('prologue');
