/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { sign } from "../convex/lib/sign";

const modules = import.meta.glob("../convex/**/*.*s");
const tool = { name: "Cordless drill", category: "power-tools" as const, condition: "good" as const, description: "18V" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = convexTest(schema, modules);
  const person = async (name: string) => {
    const as = t.withIdentity({ subject: name, tokenIdentifier: `test|${name}`, name, email: `${name}@example.com` });
    const id = await as.mutation(api.users.store, {});
    return { as, id };
  };
  const owner = await person("owner");
  const borrower = await person("borrower");
  const stranger = await person("stranger");
  const admin = await person("admin");
  await t.mutation(internal.users.makeAdmin, { email: "admin@example.com" });
  const toolId = await owner.as.mutation(api.tools.create, tool);
  return { t, owner, borrower, stranger, admin, toolId };
}

const range = { startDate: "2027-01-10", endDate: "2027-01-12" };
const drain = (t: Awaited<ReturnType<typeof setup>>["t"]) => t.finishAllScheduledFunctions(vi.runAllTimers);

describe("access control is enforced in Convex", () => {
  test("signed-out visitors see only name and category", async () => {
    const { t } = await setup();
    const list = await t.query(api.tools.publicList, {});
    expect(Object.keys(list[0]).sort()).toEqual(["_id", "category", "name"]);
    await expect(t.query(api.tools.browse, {})).rejects.toThrow("Sign in");
    await expect(t.mutation(api.tools.create, tool)).rejects.toThrow("Sign in");
  });

  test("a user cannot edit, delete or decide on someone else's things", async () => {
    const { t, borrower, stranger, toolId } = await setup();
    await expect(stranger.as.mutation(api.tools.update, { toolId, ...tool })).rejects.toThrow("your own");
    await expect(stranger.as.mutation(api.tools.remove, { toolId })).rejects.toThrow("your own");
    const requestId = await borrower.as.mutation(api.requests.create, { toolId, ...range });
    await expect(stranger.as.mutation(api.requests.decide, { requestId, approve: true })).rejects.toThrow("Not your request");
    await expect(borrower.as.mutation(api.requests.decide, { requestId, approve: true })).rejects.toThrow("Not your request");
    await expect(stranger.as.mutation(api.requests.cancel, { requestId })).rejects.toThrow("Not your request");
    await drain(t);
  });

  test("admin powers are refused to normal users", async () => {
    const { owner, stranger } = await setup();
    await expect(stranger.as.query(api.requests.all, {})).rejects.toThrow("Admins only");
    await expect(stranger.as.query(api.users.list, {})).rejects.toThrow("Admins only");
    await expect(stranger.as.mutation(api.users.setTrusted, { userId: owner.id, trusted: true })).rejects.toThrow("Admins only");
  });

  test("admin can trust a lender and remove any listing", async () => {
    const { owner, admin, stranger, toolId } = await setup();
    await admin.as.mutation(api.users.setTrusted, { userId: owner.id, trusted: true });
    expect((await stranger.as.query(api.tools.browse, {}))[0].trusted).toBe(true);
    await admin.as.mutation(api.tools.remove, { toolId });
    expect(await stranger.as.query(api.tools.browse, {})).toHaveLength(0);
  });
});

describe("borrowing rules", () => {
  test("bad dates and own tool are rejected", async () => {
    const { owner, borrower, toolId } = await setup();
    const ask = (startDate: string, endDate: string) => borrower.as.mutation(api.requests.create, { toolId, startDate, endDate });
    await expect(ask("2027-01-09", "2027-01-11")).rejects.toThrow("past");
    await expect(ask("2027-01-12", "2027-01-11")).rejects.toThrow("before start");
    await expect(ask("2027-02-31", "2027-03-02")).rejects.toThrow("real date");
    await expect(owner.as.mutation(api.requests.create, { toolId, ...range })).rejects.toThrow("your own tool");
  });

  test("two overlapping requests cannot both be approved", async () => {
    const { t, owner, borrower, stranger, toolId } = await setup();
    const first = await borrower.as.mutation(api.requests.create, { toolId, ...range });
    const second = await stranger.as.mutation(api.requests.create, { toolId, ...range });
    await owner.as.mutation(api.requests.decide, { requestId: first, approve: true });
    await expect(owner.as.mutation(api.requests.decide, { requestId: second, approve: true })).rejects.toThrow("covers those dates");
    expect(await t.query(api.tools.publicList, {})).toHaveLength(0);
    await expect(owner.as.mutation(api.tools.remove, { toolId })).rejects.toThrow("returned");
    await owner.as.mutation(api.requests.markReturned, { requestId: first });
    expect(await t.query(api.tools.publicList, {})).toHaveLength(1);
    await drain(t);
  });
});

describe("automation", () => {
  async function overdueLoan() {
    const ctx = await setup();
    const requestId = await ctx.borrower.as.mutation(api.requests.create, { toolId: ctx.toolId, ...range });
    await ctx.owner.as.mutation(api.requests.decide, { requestId, approve: true });
    await drain(ctx.t);
    vi.setSystemTime(new Date("2027-01-14T09:00:00Z"));
    return { ...ctx, requestId };
  }
  const signed = async (secret: string, body: string) => {
    const timestamp = String(Date.now());
    return { "x-lendloop-timestamp": timestamp, "x-lendloop-signature": await sign(secret, timestamp, body) };
  };

  test("the webhook is signed and carries only the fields it needs", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop");
    vi.stubEnv("N8N_WEBHOOK_SECRET", "out-secret");
    const calls: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => (calls.push(init), new Response("ok")));
    const { t, borrower, toolId } = await setup();
    await borrower.as.mutation(api.requests.create, { toolId, ...range });
    await drain(t);
    const headers = calls[0].headers as Record<string, string>;
    expect(headers["x-lendloop-signature"]).toBe(await sign("out-secret", headers["x-lendloop-timestamp"], calls[0].body as string));
    expect(Object.keys(JSON.parse(calls[0].body as string)).sort()).toEqual(["endDate", "eventId", "recipient", "startDate", "toolName", "type"]);
  });

  test("a dead webhook is retried, then recorded as failed", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop");
    vi.stubEnv("N8N_WEBHOOK_SECRET", "out-secret");
    let attempts = 0;
    vi.stubGlobal("fetch", async () => (attempts++, new Response("down", { status: 500 })));
    const { t, borrower, toolId } = await setup();
    await borrower.as.mutation(api.requests.create, { toolId, ...range });
    await drain(t);
    expect(attempts).toBe(4);
    expect((await borrower.as.query(api.requests.mine, {}))[0].activity[0].status).toBe("failed");
  });

  test("callback endpoints reject unsigned, wrongly signed and old requests", async () => {
    vi.stubEnv("CONVEX_CALLBACK_SECRET", "in-secret");
    const { t } = await overdueLoan();
    expect((await t.fetch("/overdue")).status).toBe(401);
    expect((await t.fetch("/overdue", { headers: await signed("wrong", "") })).status).toBe(401);
    const old = await signed("in-secret", "");
    vi.setSystemTime(Date.now() + 10 * 60 * 1000);
    expect((await t.fetch("/overdue", { headers: old })).status).toBe(401);
  });

  test("reporting a reminder twice writes it once and removes the loan from the list", async () => {
    vi.stubEnv("CONVEX_CALLBACK_SECRET", "in-secret");
    const { t, borrower, requestId } = await overdueLoan();
    const overdue = async () => (await (await t.fetch("/overdue", { headers: await signed("in-secret", "") })).json()).loans;
    expect(await overdue()).toHaveLength(1);
    const body = JSON.stringify({ requestId, date: "2027-01-14", status: "sent" });
    const post = async () => (await t.fetch("/reminders", { method: "POST", body, headers: await signed("in-secret", body) })).json();
    expect(await post()).toEqual({ ok: true, duplicate: false });
    expect(await post()).toEqual({ ok: true, duplicate: true });
    expect(await overdue()).toHaveLength(0);
    const reminders = (await borrower.as.query(api.requests.mine, {}))[0].activity.filter((a) => a.kind === "reminder");
    expect(reminders).toHaveLength(1);
  });
});
