"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORIES, label } from "./labels";
import { useAction } from "./useAction";

type Category = (typeof CATEGORIES)[number];

function BorrowForm({ toolId }: { toolId: Id<"tools"> }) {
  const create = useMutation(api.requests.create);
  const { run, banner } = useAction();
  const [sent, setSent] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  if (sent) return <p>Request sent.</p>;
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      setSent(await run(() => create({ toolId, startDate: String(data.get("start")), endDate: String(data.get("end")) })));
    }}>
      <label>From <input type="date" name="start" min={today} required /></label>
      <label>To <input type="date" name="end" min={today} required /></label>
      <button>Request to borrow</button>
      {banner}
    </form>
  );
}

export function Browse({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.browse, category ? { category } : {});
  const remove = useMutation(api.tools.remove);
  const { run, banner } = useAction();
  return (
    <section>
      <label>Category{" "}
        <select value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
          <option value="">All</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
        </select>
      </label>
      {banner}
      {tools === undefined && <p>Loading…</p>}
      {tools?.length === 0 && <p>No tools here yet.</p>}
      <ul className="cards">
        {tools?.map((t) => (
          <li key={t._id}>
            <strong>{t.name}</strong>
            <span>{label(t.category)} · {label(t.condition)} · {t.available ? "Available" : "On loan"}</span>
            <span>By {t.mine ? "you" : t.ownerName} {t.trusted && <em className="badge">Trusted Lender</em>}</span>
            <p>{t.description}</p>
            {!t.mine && <BorrowForm toolId={t._id} />}
            {isAdmin && !t.mine && <button className="quiet" onClick={() => confirm("Remove this listing?") && run(() => remove({ toolId: t._id }))}>Remove (admin)</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
