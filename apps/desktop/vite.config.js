import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react()],

  // Fuentes e iconos viven en shared/ (enlazados con file:): una sola copia de React.
  resolve: { dedupe: ["react", "react-dom"] },

  // Ver src/test/setup.js: los topes por defecto no aguantan la suite entera en paralelo.
  test: {
    setupFiles: ["./src/test/setup.js"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },

  // Tres documentos: el IDE, la ventana de Lixbon Team (src-tauri/src/team.rs)
  // y el aviso flotante de la mascota (src-tauri/src/mascota.rs).
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        team: resolve(__dirname, "team.html"),
        mascota: resolve(__dirname, "mascota.html"),
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    // shared/ (fuentes e iconos de la marca) está fuera de la app: permiso para servirla.
    fs: { allow: [".", "../../shared"] },
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
