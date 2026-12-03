-- Pull requests that disappear from GitHub are marked unavailable instead of deleted so featured/hidden
-- curation and display order survive a transfer or a temporary removal from search.
ALTER TABLE "PullRequest" ADD COLUMN "unavailable" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "PullRequest_userId_unavailable_idx" ON "PullRequest"("userId", "unavailable");
