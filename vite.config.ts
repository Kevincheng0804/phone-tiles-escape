import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: { input: ["index.html", "gyro.html", "swipe.html", "play.html"] },
  },
});
