import path from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(import.meta.dirname, "./src") };

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "src", environment: "jsdom", setupFiles: ["./src/test/setup.ts"], include: ["src/**/*.test.{ts,tsx}"] },
      },
      {
        resolve: { alias },
        test: { name: "worker", environment: "node", include: ["worker/**/*.test.ts"], testTimeout: 20_000 },
      },
    ],
  },
});
