// Fonts, self hosted through Fontsource (no CDN call, works offline). Loaded once here.
import '@fontsource/creepster/400.css';
import '@fontsource/chewy/400.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import { App } from './ui/app';

const canvas = document.querySelector<HTMLCanvasElement>('#stage');
if (!canvas) throw new Error('#stage canvas missing from index.html');

// The engine is created when the player presses START EXORCISM, not here.
const app = new App({ canvas });
void app.boot();
