"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { liveBranches } from "./branch-settings";
import { type Branch, BRANCHES } from "./branches";
import { client } from "./client";
import { qk } from "./query";

/**
 * The branches with the owner's current hours, prices and open pitches.
 * Until they load (or if they can't), the defaults from branches.ts are used;
 * the server re-checks every booking against the saved settings anyway.
 */
export function useBranches(): { branches: readonly Branch[]; ready: boolean } {
  const query = useQuery({ queryKey: qk.settings, queryFn: client.settings, staleTime: 60_000 });
  const branches = useMemo(() => (query.data ? liveBranches(query.data) : BRANCHES), [query.data]);
  return { branches, ready: query.isSuccess || query.isError };
}

export function useBranch(slug: string): { branch: Branch | undefined; ready: boolean } {
  const { branches, ready } = useBranches();
  return { branch: branches.find((b) => b.slug === slug), ready };
}
