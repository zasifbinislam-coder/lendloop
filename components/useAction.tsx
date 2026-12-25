"use client";

import { ConvexError } from "convex/values";
import { useState } from "react";

/** Runs a mutation and shows the server's refusal message instead of failing silently. */
export function useAction() {
  const [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
      return true;
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Something went wrong. Please try again.");
      return false;
    }
  };
  const banner = error ? <p className="error" role="alert">{error}</p> : null;
  return { run, banner };
}
