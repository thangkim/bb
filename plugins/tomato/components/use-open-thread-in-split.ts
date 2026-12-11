import { useCallback } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";

export function useOpenThreadInSplit(): (
  threadId: string,
  split?: boolean,
) => void {
  const navigate = useBbNavigate();
  return useCallback(
    (threadId: string, split = true) => navigate.toThread(threadId, { split }),
    [navigate],
  );
}
