import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  jsonb,
  integer,
  index,
  pgEnum,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 20 }).default("user").notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  hashPassword: varchar("hash_password", { length: 255 }).notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const authRefreshFamily = pgTable("auth_refresh_family", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [index("auth_refresh_family_user_id_idx").on(table.userId)]);

export const authRefreshToken = pgTable("auth_refresh_token", {
  id: uuid("id").primaryKey(),
  familyId: uuid("family_id").notNull().references(() => authRefreshFamily.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  consumedAt: timestamp("consumed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [index("auth_refresh_token_family_id_idx").on(table.familyId)]);

export const oauthIdentity = pgTable("oauth_identity", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: varchar("provider", { length: 30 }).notNull(),
  providerAccountId: varchar("provider_account_id", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("oauth_identity_provider_account_idx").on(table.provider, table.providerAccountId),
  index("oauth_identity_user_id_idx").on(table.userId),
]);

export const conversationStatus = pgEnum("conversation_status", [
  "ACTIVE",
  "COMPLETED",
  "INTERRUPTED",
]);

export const messageRole = pgEnum("message_role", [
  "USER",
  "ASSISTANT",
  "SYSTEM",
  "TOOL",
]);

export const workerStatus = pgEnum("worker_status", [
  "IDLE",
  "BUSY",
  "OFFLINE",
]);

export const companion = pgTable("companion", {
  id: uuid("id").defaultRandom().primaryKey(),

  name: varchar("name", { length: 100 }).notNull(),

  communicationStyle: varchar("communication_style", {
    length: 100,
  }).notNull(),

  nature: text("nature").notNull(),

  voiceConfig: jsonb("voice_config")
    .$type<Record<string, string>>()
    .notNull(),

  systemPrompt: text("system_prompt").notNull(),

  createdAt: timestamp("created_at").defaultNow().notNull(),

  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const conversation = pgTable(
  "conversation",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),

    companionId: uuid("companion_id")
      .notNull()
      .references(() => companion.id),

    orchestratorId: uuid("orchestrator_id")
      .references(() => orchestrator.id),

    workerId: uuid("worker_id")
      .references(() => worker.id),

    status: conversationStatus("status").default("ACTIVE").notNull(),

    summary: text("summary"),

    startedAt: timestamp("started_at").defaultNow().notNull(),

    endedAt: timestamp("ended_at"),

    createdAt: timestamp("created_at").defaultNow().notNull(),

    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("conversation_user_id_idx").on(table.userId),
    index("conversation_companion_id_idx").on(table.companionId),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),

    role: messageRole("role").notNull(),

    content: text("content").notNull(),

    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("messages_conversation_id_idx").on(table.conversationId),
  ]
);

export const orchestrator = pgTable("orchestrator", {
  id: uuid("id").defaultRandom().primaryKey(),

  createdAt: timestamp("created_at").defaultNow().notNull(),

  updatedAt: timestamp("updated_at")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const worker = pgTable(
  "worker",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    orchestratorId: uuid("orchestrator_id")
      .notNull()
      .references(() => orchestrator.id),

    ip: varchar("ip", { length: 45 }).notNull(),

    status: workerStatus("status").default("OFFLINE").notNull(),

    lastHeartbeat: timestamp("last_heartbeat"),

    cpuUsage: integer("cpu_usage"),

    ramUsage: integer("ram_usage"),

    maxConcurrentJobs: integer("max_concurrent_jobs")
      .default(1)
      .notNull(),

    activeJobs: integer("active_jobs").default(0).notNull(),

    createdAt: timestamp("created_at").defaultNow().notNull(),

    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("worker_orchestrator_id_idx").on(table.orchestratorId),
    index("worker_status_idx").on(table.status),
  ]
);

export const agentJobStatus = pgEnum("agent_job_status", [
  "PENDING", "ASSIGNED", "STARTING", "READY", "COMPLETED", "FAILED", "CANCELLED",
]);

export const agentJob = pgTable("agent_job", {
  id: uuid("id").defaultRandom().primaryKey(),
  conversationId: uuid("conversation_id").notNull().references(() => conversation.id),
  workerId: uuid("worker_id").references(() => worker.id),
  roomName: text("room_name").notNull(),
  companionId: uuid("companion_id").notNull().references(() => companion.id),
  status: agentJobStatus("status").default("PENDING").notNull(),
  error: text("error"),
  attempts: integer("attempts").default(0).notNull(),
  leaseExpiresAt: timestamp("lease_expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
}, (table) => [uniqueIndex("agent_job_conversation_id_idx").on(table.conversationId), index("agent_job_worker_id_idx").on(table.workerId)]);
