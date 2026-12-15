-- Synthetic account for explicitly disposable local/CI databases only.
INSERT INTO "User" ("id", "email", "name", "passwordHash", "platformRole", "updatedAt")
VALUES ('playwright-local-platform-admin', 'playwright-platform-admin@example.test',
        'Playwright Platform Administrator', '$2b$10$vfLfsq5xUBpDOIedJIelYeJE3pmtzMWW7hjhmIiWzqb8Uryjp6wt2',
        'PLATFORM_ADMIN', now())
ON CONFLICT ("email") DO NOTHING;
