import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const categories = v.union(v.literal("power-tools"), v.literal("garden"), v.literal("kitchen"), v.literal("camping"), v.literal("other"));
export const conditions = v.union(v.literal("new"), v.literal("good"), v.literal("worn"));
export const requestStatus = v.union(v.literal("pending"), v.literal("approved"), v.literal("declined"), v.literal("cancelled"), v.literal("returned"));

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]).index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categories,
    condition: conditions,
    description: v.string(),
    removed: v.boolean(), // soft delete, so loan history stays readable
  }).index("by_owner", ["ownerId"]).index("by_removed_category", ["removed", "category"]),

  requests: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD, compared as strings
    endDate: v.string(),
    status: requestStatus,
  }).index("by_tool_status", ["toolId", "status"]).index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"]).index("by_status_end", ["status", "endDate"]),

  // Automation activity per loan. `key` makes writes idempotent.
  events: defineTable({
    requestId: v.id("requests"),
    key: v.string(),
    kind: v.union(v.literal("notification"), v.literal("reminder")),
    type: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed"), v.literal("skipped")),
    at: v.number(),
  }).index("by_key", ["key"]).index("by_request", ["requestId"]),
});
