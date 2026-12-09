export const PROJECTS_PROVIDER = "tomato/tomato-list";
export const THREADS_PROVIDER = "thread-list/thread-list";
export const PROVIDER_KEY = "sidebar.threadListProvider";

export type SidebarSwitchTab = "projects" | "threads";

export function tabForProvider(provider: unknown): SidebarSwitchTab {
  return provider === THREADS_PROVIDER ? "threads" : "projects";
}

export function providerForTab(tab: SidebarSwitchTab): string {
  return tab === "projects" ? PROJECTS_PROVIDER : THREADS_PROVIDER;
}
