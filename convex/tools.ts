import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireUser, today } from "./lib/auth";
import { categories, conditions } from "./schema";

async function onLoan(ctx: QueryCtx, tool: Doc<"tools">) {
  const approved = await ctx.db.query("requests").withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "approved")).collect();
  return approved.some((r) => r.startDate <= today());
}

function listed(ctx: QueryCtx, category?: Doc<"tools">["category"]) {
  return ctx.db
    .query("tools")
    .withIndex("by_removed_category", (q) => (category ? q.eq("removed", false).eq("category", category) : q.eq("removed", false)))
    .order("desc")
    .take(100);
}

/** Signed-out visitors: available tools, name and category only. */
export const publicList = query({
  args: {},
  handler: async (ctx) => {
    const out = [];
    for (const t of await listed(ctx)) if (!(await onLoan(ctx, t))) out.push({ _id: t._id, name: t.name, category: t.category });
    return out;
  },
});

export const browse = query({
  args: { category: v.optional(categories) },
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);
    return Promise.all(
      (await listed(ctx, category)).map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id, name: t.name, category: t.category, condition: t.condition, description: t.description,
          mine: t.ownerId === me._id, ownerName: owner?.name ?? "Unknown", trusted: owner?.trustedLender ?? false,
          available: !(await onLoan(ctx, t)),
        };
      }),
    );
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db.query("tools").withIndex("by_owner", (q) => q.eq("ownerId", me._id)).collect();
    return tools.filter((t) => !t.removed);
  },
});

const fields = { name: v.string(), category: categories, condition: conditions, description: v.string() };

function clean(args: { name: string; description: string }) {
  const name = args.name.trim();
  const description = args.description.trim();
  if (name.length < 2 || name.length > 80) throw new ConvexError("Name must be 2 to 80 characters");
  if (description.length > 500) throw new ConvexError("Description is too long");
  return { name, description };
}

async function ownTool(ctx: MutationCtx, toolId: Doc<"tools">["_id"]) {
  const me = await requireUser(ctx);
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removed) throw new ConvexError("Tool not found");
  return { me, tool };
}

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return ctx.db.insert("tools", { ...args, ...clean(args), ownerId: me._id, removed: false });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...fields },
  handler: async (ctx, { toolId, ...args }) => {
    const { me, tool } = await ownTool(ctx, toolId);
    if (tool.ownerId !== me._id) throw new ConvexError("You can only edit your own listing");
    await ctx.db.patch(toolId, { ...args, ...clean(args) });
  },
});

/** Owners delete their own listing; admins may remove any listing. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const { me, tool } = await ownTool(ctx, toolId);
    if (tool.ownerId !== me._id && me.role !== "admin") throw new ConvexError("You can only delete your own listing");
    if (me.role !== "admin" && (await onLoan(ctx, tool))) throw new ConvexError("Mark the loan as returned first");
    await ctx.db.patch(toolId, { removed: true });
    const pending = await ctx.db.query("requests").withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending")).collect();
    for (const r of pending) await ctx.db.patch(r._id, { status: "declined" });
  },
});
