"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { label } from "./labels";
import { useAction } from "./useAction";

type Loan = FunctionReturnType<typeof api.requests.mine>[number];

function ago(at: number) {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

function Activity({ items }: { items: Loan["activity"] }) {
  return (
    <ul className="activity">
      {items.map((a, i) => (
        <li key={i}>
          {a.kind === "reminder" ? "Reminder" : "Notification"} {a.status === "sent" ? "sent" : a.status === "failed" ? "FAILED" : "skipped (automation not set up)"} {ago(a.at)}
        </li>
      ))}
    </ul>
  );
}

function List({ loans, actions }: { loans: Loan[] | undefined; actions?: (loan: Loan) => React.ReactNode }) {
  if (loans === undefined) return <p>Loading…</p>;
  if (loans.length === 0) return <p>Nothing here.</p>;
  return (
    <ul className="cards">
      {loans.map((r) => (
        <li key={r._id}>
          <strong>{r.toolName}</strong>
          <span>{r.startDate} to {r.endDate}</span>
          <span>Lender: {r.ownerName} · Borrower: {r.borrowerName}</span>
          <span className={r.overdue ? "error" : ""}>{r.overdue ? "Overdue" : label(r.status)}</span>
          <Activity items={r.activity} />
          {actions?.(r)}
        </li>
      ))}
    </ul>
  );
}

export function MyRequests() {
  const loans = useQuery(api.requests.mine);
  const cancel = useMutation(api.requests.cancel);
  const { run, banner } = useAction();
  return (
    <section>
      {banner}
      <List loans={loans} actions={(r) => r.status === "pending" && <button className="quiet" onClick={() => run(() => cancel({ requestId: r._id }))}>Cancel</button>} />
    </section>
  );
}

export function Incoming() {
  const loans = useQuery(api.requests.incoming);
  const decide = useMutation(api.requests.decide);
  const returned = useMutation(api.requests.markReturned);
  const { run, banner } = useAction();
  return (
    <section>
      {banner}
      <List loans={loans} actions={(r) => (
        <>
          {r.status === "pending" && (
            <>
              <button onClick={() => run(() => decide({ requestId: r._id, approve: true }))}>Approve</button>
              <button className="quiet" onClick={() => run(() => decide({ requestId: r._id, approve: false }))}>Decline</button>
            </>
          )}
          {r.status === "approved" && <button onClick={() => run(() => returned({ requestId: r._id }))}>Mark returned</button>}
        </>
      )} />
    </section>
  );
}

export function Admin() {
  const loans = useQuery(api.requests.all);
  const users = useQuery(api.users.list);
  const setTrusted = useMutation(api.users.setTrusted);
  const { run, banner } = useAction();
  return (
    <section>
      <h3>People</h3>
      {banner}
      <ul className="cards">
        {users?.map((u) => (
          <li key={u._id}>
            <strong>{u.name}</strong><span>{u.email} · {u.role}</span>
            <label><input type="checkbox" checked={u.trustedLender} onChange={(e) => run(() => setTrusted({ userId: u._id, trusted: e.target.checked }))} /> Trusted Lender</label>
          </li>
        ))}
      </ul>
      <h3>All loans</h3>
      <List loans={loans} />
    </section>
  );
}
