// Fonts, self hosted through Fontsource (no CDN call, works offline). Loaded once here.
// Only the latin and latin-ext subsets: no cyrillic, greek or vietnamese files in the bundle.
import '@fontsource/creepster/latin-400.css';
import '@fontsource/chewy/latin-400.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-ext-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-ext-400.css';
import { App } from './ui/app';

const canvas = document.querySelector<HTMLCanvasElement>('#stage');
if (!canvas) throw new Error('#stage canvas missing from index.html');

// The engine is created when the player presses START EXORCISM, not here.
const app = new App({ canvas });
void app.boot();
