"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, label } from "./labels";
import { useAction } from "./useAction";

function ToolForm({ tool, done }: { tool?: Doc<"tools">; done?: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { run, banner } = useAction();
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const data = new FormData(form);
      const fields = {
        name: String(data.get("name")),
        category: String(data.get("category")) as (typeof CATEGORIES)[number],
        condition: String(data.get("condition")) as (typeof CONDITIONS)[number],
        description: String(data.get("description")),
      };
      if (await run(() => (tool ? update({ toolId: tool._id, ...fields }) : create(fields)))) {
        form.reset();
        done?.();
      }
    }}>
      <input name="name" placeholder="Tool name" aria-label="Tool name" defaultValue={tool?.name} minLength={2} maxLength={80} required />
      <select name="category" aria-label="Category" defaultValue={tool?.category}>
        {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
      </select>
      <select name="condition" aria-label="Condition" defaultValue={tool?.condition ?? "good"}>
        {CONDITIONS.map((c) => <option key={c} value={c}>{label(c)}</option>)}
      </select>
      <textarea name="description" placeholder="Short description" aria-label="Description" defaultValue={tool?.description} maxLength={500} />
      <button>{tool ? "Save" : "List tool"}</button>
      {banner}
    </form>
  );
}

export function Listings() {
  const tools = useQuery(api.tools.mine);
  const remove = useMutation(api.tools.remove);
  const { run, banner } = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section>
      <h3>List a tool</h3>
      <ToolForm />
      <h3>My listings</h3>
      {banner}
      {tools?.length === 0 && <p>You have not listed anything.</p>}
      <ul className="cards">
        {tools?.map((t) => (
          <li key={t._id}>
            {editing === t._id ? <ToolForm tool={t} done={() => setEditing(null)} /> : (
              <>
                <strong>{t.name}</strong><span>{label(t.category)} · {label(t.condition)}</span><p>{t.description}</p>
                <button className="quiet" onClick={() => setEditing(t._id)}>Edit</button>
                <button className="quiet" onClick={() => confirm("Delete this listing?") && run(() => remove({ toolId: t._id }))}>Delete</button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
