import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import {vaultPlugin} from "./server/vault.ts";

export default defineConfig({
    plugins: [react(), vaultPlugin()],
    cacheDir: process.env.HUB_CACHE ?? "node_modules/.vite",
    server: {host: "localhost", port: Number(process.env.HUB_PORT ?? 5180), strictPort: true, cors: false},
    preview: {host: "localhost", port: Number(process.env.HUB_PORT ?? 5180), strictPort: true, cors: false},
});
