import { useEffect } from "react";
import {
  useBbNavigate,
  useRpc,
  type BbNavigate,
  type PluginCommandContext,
} from "@get-bb/plugin-sdk/app";
import type { DelegationRpcContract } from "../delegate/contract.js";
import { errorMessage } from "../shared/errors.js";
import { openComposerBeside } from "../views/tasks/composer-beside.js";

type Rpc = ReturnType<typeof useRpc<DelegationRpcContract>>;

interface Controller {
  navigate: BbNavigate;
  rpc: Rpc;
}

let controller: Controller | null = null;

export function isUntrackedSplitAvailable(): boolean {
  return controller !== null;
}

export async function openUntrackedThreadOnRight(
  context: Pick<PluginCommandContext, "projectId">,
): Promise<void> {
  if (controller === null || context.projectId === null) return;
  const { navigate, rpc } = controller;
  try {
    const { bbProjectId } = await rpc.call("threadsComposeUntracked", {
      bbProjectId: context.projectId,
    });
    openComposerBeside(navigate, bbProjectId);
  } catch (error) {
    console.warn(`Tomato untracked split failed: ${errorMessage(error)}`);
  }
}

export function UntrackedSplitController() {
  const navigate = useBbNavigate();
  const rpc = useRpc<DelegationRpcContract>();
  useEffect(() => {
    const current: Controller = { navigate, rpc };
    controller = current;
    return () => {
      if (controller === current) controller = null;
    };
  }, [navigate, rpc]);
  return null;
}
