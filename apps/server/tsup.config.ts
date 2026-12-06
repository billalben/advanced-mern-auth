import { defineConfig } from "tsup";

export default defineConfig({
  entry: { server: "src/server.ts" },
  format: ["esm"],
  target: "node22",
  clean: true,
  sourcemap: true,
  splitting: false,
  shims: false,
  // Workspace packages ship TypeScript source; bundle them into the output.
  noExternal: ["@repo/shared"],
  outExtension() {
    return { js: ".js" };
  },
});
