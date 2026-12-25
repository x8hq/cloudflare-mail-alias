import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
    const migrations = await readD1Migrations("migrations");
    return {
        plugins: [
            cloudflareTest({
                wrangler: { configPath: "./wrangler.jsonc" },
                remoteBindings: false,
                miniflare: {
                    bindings: {
                        ADMIN_TOKEN: "test-admin-token",
                        AUTH_SECRET: "test-auth-secret-at-least-32-characters",
                        AUTH_PUBLIC_SIGNUPS: "true",
                        ADMIN_EMAILS: "boss@admin.test",
                        MAIL_FROM: "mail-alias <accounts@mail.test>",
                        MAX_ALIASES_PER_USER: "3",
                        MAX_DAILY_SENDS_PER_USER: "2",
                        TEST_MIGRATIONS: migrations,
                    },
                },
            }),
        ],
        test: {
            include: ["test/_[1-9]*.ts"],
            setupFiles: ["./test/_00001_migrations.ts"],
        },
    };
});
