"use client";

import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import { label } from "@/components/labels";

export default function Home() {
  const tools = useQuery(api.tools.publicList);
  return (
    <>
      <h1>Borrow what you need. Lend what you don&apos;t.</h1>
      <Show when="signed-out">
        <SignInButton forceRedirectUrl="/dashboard"><button>Sign in to lend or borrow</button></SignInButton>
      </Show>
      <Show when="signed-in"><Link href="/dashboard">Go to your dashboard</Link></Show>
      <h2>Available now</h2>
      {tools === undefined && <p>Loading…</p>}
      {tools?.length === 0 && <p>Nothing listed yet.</p>}
      <ul className="cards">
        {tools?.map((t) => (
          <li key={t._id}><strong>{t.name}</strong><span>{label(t.category)}</span></li>
        ))}
      </ul>
    </>
  );
}
