-- CreateEnum
CREATE TYPE "FriendshipStatus" AS ENUM ('PENDING', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "InviteKind" AS ENUM ('DUEL', 'ROOM');

-- CreateEnum
CREATE TYPE "InviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GameCategory" AS ENUM ('SOLO', 'DUEL', 'ROOM');

-- CreateEnum
CREATE TYPE "GameMode" AS ENUM ('TIME', 'WORDS');

-- CreateEnum
CREATE TYPE "GamePhase" AS ENUM ('WAITING', 'COUNTDOWN', 'ACTIVE', 'FINISHED');

-- CreateEnum
CREATE TYPE "Completion" AS ENUM ('COMPLETED', 'DNF', 'FORFEIT', 'ENDED_EARLY');

-- CreateEnum
CREATE TYPE "Outcome" AS ENUM ('WIN', 'LOSS', 'DRAW');

-- CreateEnum
CREATE TYPE "Verification" AS ENUM ('LOCAL', 'SERVER_VERIFIED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "tag" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "avatarRef" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Friendship" (
    "lowUserId" UUID NOT NULL,
    "highUserId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "status" "FriendshipStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Friendship_pkey" PRIMARY KEY ("lowUserId","highUserId")
);

-- CreateTable
CREATE TABLE "UserBlock" (
    "blockerId" UUID NOT NULL,
    "blockedId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("blockerId","blockedId")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" UUID NOT NULL,
    "hostId" UUID,
    "joinCode" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomMember" (
    "roomId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "seat" INTEGER NOT NULL,
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reservedUntil" TIMESTAMPTZ(3),

    CONSTRAINT "RoomMember_pkey" PRIMARY KEY ("roomId","userId")
);

-- CreateTable
CREATE TABLE "GameInvite" (
    "id" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "kind" "InviteKind" NOT NULL,
    "roomId" UUID,
    "mode" "GameMode",
    "target" INTEGER,
    "acceptedGameId" UUID,
    "status" "InviteStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "respondedAt" TIMESTAMPTZ(3),

    CONSTRAINT "GameInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Game" (
    "id" UUID NOT NULL,
    "category" "GameCategory" NOT NULL,
    "mode" "GameMode" NOT NULL,
    "target" INTEGER NOT NULL,
    "roomId" UUID,
    "roundNumber" INTEGER,
    "seed" BIGINT NOT NULL,
    "wordListVersion" TEXT NOT NULL,
    "scoringVersion" TEXT NOT NULL,
    "isRetry" BOOLEAN NOT NULL DEFAULT false,
    "phase" "GamePhase" NOT NULL DEFAULT 'WAITING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(3),
    "deadlineAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Game_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameResult" (
    "gameId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "completion" "Completion" NOT NULL,
    "outcome" "Outcome",
    "verification" "Verification" NOT NULL,
    "placement" INTEGER,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "elapsedMs" INTEGER,
    "netWpm" DECIMAL(16,6),
    "rawWpm" DECIMAL(16,6),
    "accuracy" DECIMAL(9,6),
    "consistency" DECIMAL(9,6),
    "attempts" INTEGER,
    "mistakes" INTEGER,
    "correct" INTEGER,
    "incorrect" INTEGER,
    "extra" INTEGER,
    "missed" INTEGER,

    CONSTRAINT "GameResult_pkey" PRIMARY KEY ("gameId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_tag_key" ON "User"("tag");

-- CreateIndex
CREATE INDEX "Friendship_lowUserId_status_requestedAt_idx" ON "Friendship"("lowUserId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "Friendship_highUserId_status_requestedAt_idx" ON "Friendship"("highUserId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "UserBlock_blockedId_idx" ON "UserBlock"("blockedId");

-- CreateIndex
CREATE UNIQUE INDEX "Room_joinCode_key" ON "Room"("joinCode");

-- CreateIndex
CREATE INDEX "Room_hostId_idx" ON "Room"("hostId");

-- CreateIndex
CREATE INDEX "RoomMember_userId_idx" ON "RoomMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RoomMember_roomId_seat_key" ON "RoomMember"("roomId", "seat");

-- CreateIndex
CREATE UNIQUE INDEX "GameInvite_acceptedGameId_key" ON "GameInvite"("acceptedGameId");

-- CreateIndex
CREATE INDEX "GameInvite_recipientId_status_expiresAt_idx" ON "GameInvite"("recipientId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "GameInvite_senderId_recipientId_status_idx" ON "GameInvite"("senderId", "recipientId", "status");

-- CreateIndex
CREATE INDEX "GameInvite_roomId_status_idx" ON "GameInvite"("roomId", "status");

-- CreateIndex
CREATE INDEX "Game_category_mode_target_finishedAt_idx" ON "Game"("category", "mode", "target", "finishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Game_roomId_roundNumber_key" ON "Game"("roomId", "roundNumber");

-- CreateIndex
CREATE INDEX "GameResult_userId_recordedAt_gameId_idx" ON "GameResult"("userId", "recordedAt" DESC, "gameId");

-- CreateIndex
CREATE INDEX "GameResult_userId_completion_netWpm_accuracy_idx" ON "GameResult"("userId", "completion", "netWpm" DESC, "accuracy" DESC);

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_lowUserId_fkey" FOREIGN KEY ("lowUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_highUserId_fkey" FOREIGN KEY ("highUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMember" ADD CONSTRAINT "RoomMember_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomMember" ADD CONSTRAINT "RoomMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameInvite" ADD CONSTRAINT "GameInvite_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameInvite" ADD CONSTRAINT "GameInvite_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameInvite" ADD CONSTRAINT "GameInvite_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameInvite" ADD CONSTRAINT "GameInvite_acceptedGameId_fkey" FOREIGN KEY ("acceptedGameId") REFERENCES "Game"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameResult" ADD CONSTRAINT "GameResult_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "Game"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameResult" ADD CONSTRAINT "GameResult_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-local invariants. Explicit null tests matter: CHECK accepts UNKNOWN.
ALTER TABLE "User" ADD CONSTRAINT "canonical_tag"
    CHECK ("tag" <> '' AND "tag" = lower("tag") AND "tag" !~ '[@[:space:]]');

ALTER TABLE "Friendship"
    ADD CONSTRAINT "ordered_pair" CHECK ("lowUserId" < "highUserId"),
    ADD CONSTRAINT "pair_requester" CHECK ("requestedById" IN ("lowUserId", "highUserId")),
    ADD CONSTRAINT "friendship_acceptance" CHECK (("status" = 'ACCEPTED') = ("acceptedAt" IS NOT NULL));

ALTER TABLE "UserBlock" ADD CONSTRAINT "no_self_block" CHECK ("blockerId" <> "blockedId");
ALTER TABLE "Room" ADD CONSTRAINT "closed_room" CHECK ("closedAt" IS NULL OR "hostId" IS NULL);
ALTER TABLE "RoomMember" ADD CONSTRAINT "seat_range" CHECK ("seat" BETWEEN 1 AND 6);

ALTER TABLE "GameInvite"
    ADD CONSTRAINT "no_self_invite" CHECK ("senderId" <> "recipientId"),
    ADD CONSTRAINT "invite_target" CHECK (
        ("kind" = 'ROOM' AND "roomId" IS NOT NULL AND "mode" IS NULL AND "target" IS NULL)
        OR ("kind" = 'DUEL' AND "roomId" IS NULL AND "mode" IS NOT NULL AND "target" IS NOT NULL AND
            (("mode" = 'TIME' AND "target" IN (15, 30, 60)) OR ("mode" = 'WORDS' AND "target" IN (10, 25, 50))))),
    ADD CONSTRAINT "accepted_duel" CHECK (("acceptedGameId" IS NOT NULL) = ("kind" = 'DUEL' AND "status" = 'ACCEPTED')),
    ADD CONSTRAINT "invite_time" CHECK ("expiresAt" > "createdAt" AND
        ("status" <> 'ACCEPTED' OR ("respondedAt" IS NOT NULL AND "respondedAt" >= "createdAt" AND "respondedAt" < "expiresAt")));

ALTER TABLE "Game"
    ADD CONSTRAINT "game_preset" CHECK (("mode" = 'TIME' AND "target" IN (15, 30, 60))
        OR ("mode" = 'WORDS' AND "target" IN (10, 25, 50))),
    ADD CONSTRAINT "game_round" CHECK (
        ("category" = 'ROOM' AND "roomId" IS NOT NULL AND "roundNumber" IS NOT NULL AND "roundNumber" > 0)
        OR ("category" <> 'ROOM' AND "roomId" IS NULL AND "roundNumber" IS NULL)),
    ADD CONSTRAINT "game_seed" CHECK ("seed" BETWEEN 0 AND 4294967295),
    ADD CONSTRAINT "solo_retry" CHECK (NOT "isRetry" OR "category" = 'SOLO'),
    ADD CONSTRAINT "game_time" CHECK (
        ("phase" = 'FINISHED') = ("finishedAt" IS NOT NULL)
        AND ("phase" IN ('ACTIVE', 'FINISHED')) = ("startedAt" IS NOT NULL)
        AND ("finishedAt" IS NULL OR "finishedAt" >= "startedAt")
        AND ("deadlineAt" IS NULL OR ("startedAt" IS NOT NULL AND "deadlineAt" > "startedAt"))
        AND ("category" = 'SOLO' OR "startedAt" IS NULL OR "deadlineAt" IS NOT NULL)
        AND ("category" <> 'SOLO' OR "mode" <> 'WORDS' OR "deadlineAt" IS NULL));

ALTER TABLE "GameResult"
    ADD CONSTRAINT "result_counts" CHECK (
        "elapsedMs" >= 0 AND "attempts" >= 0 AND "mistakes" >= 0
        AND ("mistakes" IS NULL OR ("attempts" IS NOT NULL AND "mistakes" <= "attempts"))
        AND "correct" >= 0 AND "incorrect" >= 0 AND "extra" >= 0 AND "missed" >= 0),
    ADD CONSTRAINT "result_rates" CHECK (
        "netWpm" >= 0 AND "netWpm" <> 'NaN' AND "rawWpm" >= 0 AND "rawWpm" <> 'NaN'
        AND "accuracy" BETWEEN 0 AND 100 AND "consistency" BETWEEN 0 AND 100),
    ADD CONSTRAINT "result_placement" CHECK ("placement" IS NULL OR
        ("completion" = 'COMPLETED' AND "placement" BETWEEN 1 AND 6 AND "outcome" IS NULL)),
    ADD CONSTRAINT "completed_metrics" CHECK ("completion" <> 'COMPLETED' OR (
        "elapsedMs" IS NOT NULL AND "elapsedMs" > 0 AND "netWpm" IS NOT NULL AND "rawWpm" IS NOT NULL
        AND "accuracy" IS NOT NULL AND "consistency" IS NOT NULL AND "attempts" IS NOT NULL
        AND "mistakes" IS NOT NULL AND "correct" IS NOT NULL AND "incorrect" IS NOT NULL
        AND "extra" IS NOT NULL AND "missed" IS NOT NULL));
