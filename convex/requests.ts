import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser, today } from "./lib/auth";

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** True if an approved loan covers any day of the range. An overdue loan still blocks today. */
async function clashes(ctx: QueryCtx, toolId: Id<"tools">, start: string, end: string) {
  const approved = await ctx.db.query("requests").withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved")).collect();
  return approved.some((r) => r.startDate <= end && (r.endDate < today() ? today() : r.endDate) >= start);
}

async function announce(ctx: MutationCtx, requestId: Id<"requests">, type: string) {
  await ctx.scheduler.runAfter(0, internal.automation.notify, { requestId, type, attempt: 1 });
}

export const create = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) throw new ConvexError("Tool not found");
    if (tool.ownerId === me._id) throw new ConvexError("This is your own tool");
    if (!isDate(startDate) || !isDate(endDate)) throw new ConvexError("Use a real date");
    if (startDate < today()) throw new ConvexError("Start date is in the past");
    if (endDate < startDate) throw new ConvexError("End date is before start date");
    if (await clashes(ctx, toolId, startDate, endDate)) throw new ConvexError("Already lent for those dates");
    const mine = await ctx.db.query("requests").withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending")).collect();
    if (mine.some((r) => r.borrowerId === me._id)) throw new ConvexError("You already have a pending request");
    const id = await ctx.db.insert("requests", { toolId, ownerId: tool.ownerId, borrowerId: me._id, startDate, endDate, status: "pending" });
    await announce(ctx, id, "request.created");
    return id;
  },
});

async function load(ctx: MutationCtx, requestId: Id<"requests">, side: "ownerId" | "borrowerId", from: Doc<"requests">["status"]) {
  const me = await requireUser(ctx);
  const request = await ctx.db.get(requestId);
  if (!request || request[side] !== me._id) throw new ConvexError("Not your request");
  if (request.status !== from) throw new ConvexError(`Request is ${request.status}`);
  return request;
}

export const decide = mutation({
  args: { requestId: v.id("requests"), approve: v.boolean() },
  handler: async (ctx, { requestId, approve }) => {
    const request = await load(ctx, requestId, "ownerId", "pending");
    if (approve && (await clashes(ctx, request.toolId, request.startDate, request.endDate))) {
      throw new ConvexError("Another approved loan covers those dates");
    }
    const status = approve ? "approved" : "declined";
    await ctx.db.patch(requestId, { status });
    await announce(ctx, requestId, `request.${status}`);
  },
});

export const cancel = mutation({
  args: { requestId: v.id("requests") },
  handler: async (ctx, { requestId }) => {
    await load(ctx, requestId, "borrowerId", "pending");
    await ctx.db.patch(requestId, { status: "cancelled" });
    await announce(ctx, requestId, "request.cancelled");
  },
});

export const markReturned = mutation({
  args: { requestId: v.id("requests") },
  handler: async (ctx, { requestId }) => {
    await load(ctx, requestId, "ownerId", "approved");
    await ctx.db.patch(requestId, { status: "returned" });
    await announce(ctx, requestId, "request.returned");
  },
});

async function view(ctx: QueryCtx, r: Doc<"requests">) {
  const [tool, owner, borrower, events] = await Promise.all([
    ctx.db.get(r.toolId),
    ctx.db.get(r.ownerId),
    ctx.db.get(r.borrowerId),
    ctx.db.query("events").withIndex("by_request", (q) => q.eq("requestId", r._id)).order("desc").take(3),
  ]);
  return {
    _id: r._id, status: r.status, startDate: r.startDate, endDate: r.endDate,
    overdue: r.status === "approved" && r.endDate < today(),
    toolName: tool?.name ?? "Removed tool", ownerName: owner?.name ?? "Unknown", borrowerName: borrower?.name ?? "Unknown",
    activity: events.map((e) => ({ kind: e.kind, type: e.type, status: e.status, at: e.at })),
  };
}

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await ctx.db.query("requests").withIndex("by_borrower", (q) => q.eq("borrowerId", me._id)).order("desc").take(100);
    return Promise.all(rows.map((r) => view(ctx, r)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await ctx.db.query("requests").withIndex("by_owner", (q) => q.eq("ownerId", me._id)).order("desc").take(100);
    return Promise.all(rows.map((r) => view(ctx, r)));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("requests").order("desc").take(200);
    return Promise.all(rows.map((r) => view(ctx, r)));
  },
});
