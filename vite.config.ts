import { defineConfig } from 'vite';
// hmr: false -> la página no se recarga sola cuando cambian los archivos (así no se corta un partido a la mitad).
// Para ver cambios nuevos, recarga la página a mano.
export default defineConfig({ base: './', build: { target: 'es2020' }, server: { hmr: false } });
