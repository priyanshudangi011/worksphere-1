BEGIN;

ALTER TABLE "Invitation"
ADD COLUMN "lastSentAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Invitation_organizationId_email_status_pending_key"
ON "Invitation"("organizationId", "email", "status")
WHERE "status" = 'PENDING';

DROP INDEX "Invitation_organizationId_email_status_key";

COMMIT;
