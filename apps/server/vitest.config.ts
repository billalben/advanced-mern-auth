import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.d.ts",
        "src/server.ts",
        "src/infra/database/mongo/connection.ts",
        "src/config/env.ts",
        "src/modules/auth/email/provider.ts",
        "src/modules/auth/email/resend.provider.ts",
        "src/modules/auth/email/templates.ts",
        "src/shared/middlewares/security/rateLimiter.ts",
      ],
    },
  },
});
