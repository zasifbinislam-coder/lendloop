"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Browse } from "@/components/browse";
import { Listings } from "@/components/listings";
import { Admin, Incoming, MyRequests } from "@/components/loans";
import { api } from "@/convex/_generated/api";

const TABS = ["All tools", "My listings", "My requests", "Incoming requests"] as const;

export default function Dashboard() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me);
  const [tab, setTab] = useState<string>(TABS[0]);

  useEffect(() => {
    if (isAuthenticated) void store();
  }, [isAuthenticated, store]);

  if (!isAuthenticated || !me) return <p>Loading…</p>;
  const tabs = me.role === "admin" ? [...TABS, "Admin"] : [...TABS];

  return (
    <>
      <div className="tabs" role="tablist">
        {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === "All tools" && <Browse isAdmin={me.role === "admin"} />}
      {tab === "My listings" && <Listings />}
      {tab === "My requests" && <MyRequests />}
      {tab === "Incoming requests" && <Incoming />}
      {tab === "Admin" && me.role === "admin" && <Admin />}
    </>
  );
}
