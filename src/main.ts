import { App } from './ui/app';

const canvas = document.querySelector<HTMLCanvasElement>('#stage');
if (!canvas) throw new Error('#stage canvas missing from index.html');

// The engine is created when the player presses START EXORCISM, not here.
const app = new App({ canvas });
void app.boot();
