import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  email: text("email").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("employee"),
  mustReset: integer("must_reset").notNull().default(1),
  activatedAt: text("activated_at"),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: integer("locked_until").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email").notNull().references(() => users.email, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
});

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: text("created_at").notNull(),
  sentAt: text("sent_at"),
});
