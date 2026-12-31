import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
export default defineConfig({
  base: "/mylife/",
  plugins: [
    react(),
    VitePWA({
      scope: "/mylife/",
      registerType: "prompt",
      injectRegister: "auto",
      includeAssets: ["icon-192.png", "icon-512.png", "apple-touch-icon.png"],
      manifest: {
        name: "mylife · 나를 위한 작은 기록들",
        short_name: "mylife",
        lang: "ko",
        description: "운동과 피아노, 나의 일상을 기록하는 개인 다이어리",
        id: "/mylife/",
        start_url: "/mylife/",
        scope: "/mylife/",
        display: "standalone",
        background_color: "#f7f8f4",
        theme_color: "#315e48",
        icons: [
          { src: "/mylife/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/mylife/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/mylife/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,ico}"],
        navigateFallback: "/mylife/index.html",
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/generativelanguage\.googleapis\.com\//i,
            method: "GET",
            handler: "NetworkOnly",
          },
          {
            urlPattern: /^https:\/\/generativelanguage\.googleapis\.com\//i,
            method: "POST",
            handler: "NetworkOnly",
          },
          {
            urlPattern: /^https:\/\/generativelanguage\.googleapis\.com\//i,
            method: "DELETE",
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ],
});
