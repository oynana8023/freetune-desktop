import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

const hubAlias = { "@freetune/hub": resolve(__dirname, "../../packages/hub/src/index.ts") };

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ["@freetune/hub"] })],
    resolve: { alias: hubAlias },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, "src/main/index.ts"),
          "plugin-host": resolve(__dirname, "src/main/plugin-host.ts"),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ["@freetune/hub"] })],
  },
  renderer: {
    plugins: [react()],
    resolve: { alias: hubAlias },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, "src/renderer/index.html"),
          "desktop-lyrics": resolve(__dirname, "src/renderer/desktop-lyrics.html"),
        },
      },
    },
  },
});
