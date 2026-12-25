import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { today } from "./lib/auth";
import { sign } from "./lib/sign";

const MAX_ATTEMPTS = 4;

/** Only what the notification needs: who to tell, which tool, which dates. */
export const payload = internalQuery({
  args: { requestId: v.id("requests"), type: v.string() },
  handler: async (ctx, { requestId, type }) => {
    const r = await ctx.db.get(requestId);
    if (!r) return null;
    const tool = await ctx.db.get(r.toolId);
    const toOwner = type === "request.created" || type === "request.cancelled";
    const user = await ctx.db.get(toOwner ? r.ownerId : r.borrowerId);
    if (!tool || !user) return null;
    return {
      eventId: `${type}:${requestId}`, type, toolName: tool.name, startDate: r.startDate, endDate: r.endDate,
      recipient: { name: user.name, email: user.email },
    };
  },
});

export const record = internalMutation({
  args: {
    requestId: v.id("requests"), key: v.string(), kind: v.union(v.literal("notification"), v.literal("reminder")),
    type: v.string(), status: v.union(v.literal("sent"), v.literal("failed"), v.literal("skipped")),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("events").withIndex("by_key", (q) => q.eq("key", args.key)).unique();
    if (!existing) {
      await ctx.db.insert("events", { ...args, at: Date.now() });
      return { duplicate: false };
    }
    // A later success replaces an earlier failure; anything else is a retry and changes nothing.
    if (existing.status !== "sent" && args.status === "sent") await ctx.db.patch(existing._id, { status: "sent", at: Date.now() });
    return { duplicate: true };
  },
});

export const notify = internalAction({
  args: { requestId: v.id("requests"), type: v.string(), attempt: v.number() },
  handler: async (ctx, { requestId, type, attempt }) => {
    const data = await ctx.runQuery(internal.automation.payload, { requestId, type });
    if (!data) return;
    const event = { requestId, key: data.eventId, kind: "notification" as const, type };
    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.automation.record, { ...event, status: "skipped" });
      return;
    }
    const body = JSON.stringify(data);
    const timestamp = String(Date.now());
    let ok = false;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-lendloop-timestamp": timestamp, "x-lendloop-signature": await sign(secret, timestamp, body) },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      ok = res.ok;
    } catch (error) {
      console.error("n8n webhook unreachable", type, String(error));
    }
    if (!ok && attempt < MAX_ATTEMPTS) {
      await ctx.scheduler.runAfter(2 ** attempt * 15_000, internal.automation.notify, { requestId, type, attempt: attempt + 1 });
      return;
    }
    // After the last attempt the failure is stored and shown on the loan, never dropped.
    await ctx.runMutation(internal.automation.record, { ...event, status: ok ? "sent" : "failed" });
  },
});

/** Loans past their end date that have not had a successful reminder today. */
export const overdue = internalQuery({
  args: {},
  handler: async (ctx) => {
    const date = today();
    const rows = await ctx.db.query("requests").withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", date)).take(200);
    const loans = [];
    for (const r of rows) {
      const done = await ctx.db.query("events").withIndex("by_key", (q) => q.eq("key", `reminder:${r._id}:${date}`)).unique();
      if (done?.status === "sent") continue;
      const [tool, borrower] = await Promise.all([ctx.db.get(r.toolId), ctx.db.get(r.borrowerId)]);
      if (!tool || !borrower) continue;
      loans.push({ requestId: r._id, date, toolName: tool.name, endDate: r.endDate, recipient: { name: borrower.name, email: borrower.email } });
    }
    return loans;
  },
});

export const reminderResult = internalMutation({
  args: { requestId: v.string(), date: v.string(), status: v.union(v.literal("sent"), v.literal("failed")) },
  handler: async (ctx, { requestId, date, status }): Promise<{ ok: boolean; duplicate?: boolean }> => {
    const id = ctx.db.normalizeId("requests", requestId);
    const request = id && (await ctx.db.get(id));
    if (!id || !request || request.status !== "approved" || date !== today()) return { ok: false };
    const result: { duplicate: boolean } = await ctx.runMutation(internal.automation.record, {
      requestId: id, key: `reminder:${id}:${date}`, kind: "reminder", type: "loan.overdue", status,
    });
    return { ok: true, ...result };
  },
});
