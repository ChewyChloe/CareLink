-- CreateTable
CREATE TABLE "line_groups" (
    "id" UUID NOT NULL,
    "channel_id" TEXT NOT NULL,
    "line_group_id" TEXT NOT NULL,
    "joined_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "line_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "line_group_children" (
    "child_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "linked_by" UUID NOT NULL,
    "linked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "line_group_children_pkey" PRIMARY KEY ("child_id")
);

-- CreateTable
CREATE TABLE "line_group_link_codes" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "child_ids" UUID[],
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "line_group_link_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "line_groups_channel_id_line_group_id_key" ON "line_groups"("channel_id", "line_group_id");

-- CreateIndex
CREATE INDEX "line_group_children_group_id_idx" ON "line_group_children"("group_id");

-- CreateIndex
CREATE UNIQUE INDEX "line_group_link_codes_code_key" ON "line_group_link_codes"("code");

-- AddForeignKey
ALTER TABLE "line_group_children" ADD CONSTRAINT "line_group_children_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "line_group_children" ADD CONSTRAINT "line_group_children_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "line_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

