import { copyFileSync } from "node:fs"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    {
      name: "spa-404",
      closeBundle() {
        copyFileSync("dist/index.html", "dist/404.html")
      },
    },
  ],
  server: { host: "127.0.0.1", port: 43123, strictPort: true },
  preview: { host: "127.0.0.1", port: 43123, strictPort: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
})
