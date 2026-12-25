// Endpoints called by n8n. Every request must be signed with CONVEX_CALLBACK_SECRET.
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { verify } from "./lib/sign";

const http = httpRouter();

const signed = (request: Request, body: string) =>
  verify(process.env.CONVEX_CALLBACK_SECRET, request.headers.get("x-lendloop-timestamp"), request.headers.get("x-lendloop-signature"), body);

http.route({
  path: "/overdue",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    if (!(await signed(request, ""))) return new Response("Unauthorized", { status: 401 });
    return Response.json({ loans: await ctx.runQuery(internal.automation.overdue, {}) });
  }),
});

http.route({
  path: "/reminders",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.text();
    if (!(await signed(request, body))) return new Response("Unauthorized", { status: 401 });
    let data: { requestId?: unknown; date?: unknown; status?: unknown };
    try {
      data = JSON.parse(body);
    } catch {
      return new Response("Bad JSON", { status: 400 });
    }
    const { requestId, date, status } = data ?? {};
    if (typeof requestId !== "string" || typeof date !== "string" || (status !== "sent" && status !== "failed")) {
      return new Response("Bad request", { status: 400 });
    }
    const result = await ctx.runMutation(internal.automation.reminderResult, { requestId, date, status });
    return Response.json(result, { status: result.ok ? 200 : 409 });
  }),
});

export default http;
