-- Daily assistant tool-call counts per tool and per assistant (#2808).
-- CreateTable
CREATE TABLE "AssistantToolCallCount" (
    "day" DATE NOT NULL,
    "clientId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AssistantToolCallCount_pkey" PRIMARY KEY ("day","clientId","tool")
);

-- CreateIndex
CREATE INDEX "AssistantToolCallCount_tool_day_idx" ON "AssistantToolCallCount"("tool", "day");
