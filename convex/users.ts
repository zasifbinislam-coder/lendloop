import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";

/** Called once after sign-in. Role and trust can never be set from the client. */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Sign in first");
    const profile = { name: identity.name ?? "Neighbour", email: identity.email ?? "" };
    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, profile);
      return existing._id;
    }
    return ctx.db.insert("users", { tokenIdentifier: identity.tokenIdentifier, ...profile, role: "user", trustedLender: false });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    return user && { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").take(200);
    return users.map((u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role, trustedLender: u.trustedLender }));
  },
});

export const setTrusted = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.patch(args.userId, { trustedLender: args.trusted });
  },
});

/** Run from the CLI only: npx convex run users:makeAdmin '{"email":"you@example.com"}' */
export const makeAdmin = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const user = await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).first();
    if (!user) throw new ConvexError("No user with that email has signed in yet");
    await ctx.db.patch(user._id, { role: "admin" });
  },
});
