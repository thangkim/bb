import { useEffect, useSyncExternalStore } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { ProposeRpcContract } from "./contract.js";

export interface ProposeTarget {
  threadId: string;
  request: number;
}

let target: ProposeTarget | null = null;
let requestCount = 0;
const listeners = new Set<() => void>();

function publish(next: ProposeTarget | null): void {
  target = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openProposeTask(threadId: string): void {
  requestCount += 1;
  publish({ threadId, request: requestCount });
}

export function ProposeTaskOverlay() {
  const current = useSyncExternalStore(subscribe, () => target, () => null);
  if (current === null) return null;
  return <ProposeRunner key={current.request} target={current} />;
}

function ProposeRunner({ target: request }: { target: ProposeTarget }) {
  const rpc = useRpc<ProposeRpcContract>();
  useEffect(() => {
    let cancelled = false;
    rpc.call("proposeThreadTask", { threadId: request.threadId }).then(
      () => {
        if (!cancelled) publish(null);
      },
      (error: unknown) => {
        console.error("tomato: propose task failed", error);
        if (!cancelled) publish(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [rpc, request.threadId]);
  return null;
}
