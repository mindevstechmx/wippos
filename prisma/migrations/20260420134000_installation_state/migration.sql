ALTER TABLE "Config" ADD COLUMN "installationCompleted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Config" ADD COLUMN "installedAt" DATETIME;
