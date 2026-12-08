import { useCallback, useEffect, useRef, useState } from "react";
import { useBbContext, useSdk } from "@get-bb/plugin-sdk/app";
import {
  SCROLL_FOOTER_OR_OVERLAY_SELECTOR,
  SURFACE_TONE_ATTRIBUTE,
  TIMELINE_ROW_LIST_SELECTOR,
} from "@thangkim/bb-host-dom";
import {
  findVerticalScroller,
  isRangeBelowViewTop,
  lastRowPositionAboveViewBottom,
  listTopLevelRows,
  revealRange,
  rowIdOf,
  scrollUntilRowMounted,
  topLevelRowOf,
} from "./thread-find-dom.js";
import {
  loadThreadTextIndex,
  refreshLatestThreadText,
  resolveRowPosition,
  type ThreadTextIndex,
} from "./thread-find-index.js";
import {
  clearThreadFindHighlights,
  findTextMatches,
  paintThreadFindHighlights,
} from "./thread-find-matches.js";
import {
  anchorOf,
  collectThreadFindMatches,
  firstMatchAtOrBelowViewTop,
  indexMatchesMountedRows,
  positionMountedRows,
  resolveAnchoredIndex,
  type MountedMatchRow,
  type ObservedRowMatches,
  type ThreadFindAnchor,
  type ThreadFindMatch,
} from "./thread-find-results.js";
import { closeThreadFind } from "./thread-find-store.js";

export const THREAD_FIND_RESEARCH_DELAY_MS = 150;
export const THREAD_FIND_INDEX_REFRESH_INTERVAL_MS = 5_000;

function isIgnoredElement(element: Element): boolean {
  return element.closest(SCROLL_FOOTER_OR_OVERLAY_SELECTOR) !== null;
}

function isIgnoredMutation(record: MutationRecord): boolean {
  const target =
    record.target instanceof Element
      ? record.target
      : record.target.parentElement;
  return target === null || isIgnoredElement(target);
}

function formatMatchStatus(query: string, count: number, active: number) {
  if (query.length === 0) return "";
  if (count === 0) return "No results";
  return `${active + 1}/${count}`;
}

interface SearchSnapshot {
  index: ThreadTextIndex | null;
  list: Element | null;
}

function isSideSurface(threadWindow: HTMLElement): boolean {
  return threadWindow.hasAttribute(SURFACE_TONE_ATTRIBUTE);
}

interface ThreadTextIndexState {
  index: ThreadTextIndex | null;
  requestRefresh: () => void;
}

function useThreadTextIndex(threadWindow: HTMLElement): ThreadTextIndexState {
  const sdk = useSdk();
  const { threadId } = useBbContext();
  const threadsRef = useRef(sdk.threads);
  const [loaded, setLoaded] = useState<{
    threadId: string;
    index: ThreadTextIndex;
  } | null>(null);
  const indexRef = useRef<ThreadTextIndex | null>(null);
  const lastRefreshRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const targetThreadId = isSideSurface(threadWindow) ? null : threadId;
  const index =
    loaded !== null && loaded.threadId === targetThreadId ? loaded.index : null;

  const publish = useCallback((forThread: string, next: ThreadTextIndex) => {
    indexRef.current = next;
    setLoaded({ threadId: forThread, index: next });
  }, []);

  useEffect(() => {
    threadsRef.current = sdk.threads;
  });

  useEffect(() => {
    indexRef.current = null;
    if (targetThreadId === null) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    lastRefreshRef.current = Date.now();
    loadThreadTextIndex(threadsRef.current, targetThreadId, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) publish(targetThreadId, next);
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [publish, targetThreadId]);

  const requestRefresh = useCallback(() => {
    const previous = indexRef.current;
    const signal = controllerRef.current?.signal;
    if (targetThreadId === null || previous === null || signal === undefined) {
      return;
    }
    const now = Date.now();
    if (now - lastRefreshRef.current < THREAD_FIND_INDEX_REFRESH_INTERVAL_MS) {
      return;
    }
    lastRefreshRef.current = now;
    refreshLatestThreadText(
      threadsRef.current,
      targetThreadId,
      previous,
      signal,
    )
      .then((refreshed) => {
        if (!signal.aborted) publish(targetThreadId, refreshed);
      })
      .catch(() => {});
  }, [publish, targetThreadId]);

  return { index, requestRefresh };
}

interface ThreadFindResults {
  matches: readonly ThreadFindMatch[];
  activeIndex: number;
  status: string;
  step: (direction: 1 | -1) => void;
}

export function useThreadFindResults(
  threadWindow: HTMLElement,
  query: string,
): ThreadFindResults {
  const scrollRequestRef = useRef<"first-visible" | "active" | null>(null);
  const anchorRef = useRef<ThreadFindAnchor | null>(null);
  const observedRef = useRef(new Map<string, ObservedRowMatches>());
  const snapshotRef = useRef<SearchSnapshot>({ index: null, list: null });
  const mountRef = useRef<{ rowId: string; controller: AbortController }>(null);
  const [matches, setMatches] = useState<readonly ThreadFindMatch[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const { index, requestRefresh } = useThreadTextIndex(threadWindow);

  const runSearch = useCallback(() => {
    if (!threadWindow.isConnected) {
      closeThreadFind();
      return;
    }
    const list = threadWindow.querySelector(TIMELINE_ROW_LIST_SELECTOR);
    const ranges =
      list === null ? [] : findTextMatches(list, query, isIgnoredElement);
    const rows = list === null ? [] : listTopLevelRows(list);
    const rowIds = rows.map(rowIdOf);
    const usableIndex =
      index !== null && indexMatchesMountedRows(rowIds, index) ? index : null;
    const positions = positionMountedRows(rowIds, usableIndex);
    const mountedRows = new Map<Element, MountedMatchRow>(
      rows.map((row, order) => [
        row,
        { id: rowIds[order] ?? null, position: positions[order] ?? order },
      ]),
    );
    const next = collectThreadFindMatches({
      ranges,
      rowOfRange: (range) => {
        const row =
          list === null ? null : topLevelRowOf(range.startContainer, list);
        return row === null ? null : (mountedRows.get(row) ?? null);
      },
      mountedRows: [...mountedRows.values()],
      index: usableIndex,
      query,
      observed: observedRef.current,
    });
    snapshotRef.current = { index: usableIndex, list };
    if (
      usableIndex !== null &&
      rowIds.some(
        (id) => id !== null && resolveRowPosition(usableIndex, id) === null,
      )
    ) {
      requestRefresh();
    }
    setMatches(next);
    if (scrollRequestRef.current === "first-visible") {
      const scroller =
        list === null ? null : findVerticalScroller(list, threadWindow);
      setActiveIndex(
        firstMatchAtOrBelowViewTop(
          next,
          (range) => isRangeBelowViewTop(range, scroller),
          lastRowPositionAboveViewBottom(rows, positions, scroller),
        ),
      );
      scrollRequestRef.current = "active";
      return;
    }
    setActiveIndex(resolveAnchoredIndex(next, anchorRef.current));
  }, [index, query, requestRefresh, threadWindow]);

  useEffect(() => {
    scrollRequestRef.current = "first-visible";
    anchorRef.current = null;
    observedRef.current = new Map();
  }, [query, threadWindow]);

  useEffect(() => {
    const frame = requestAnimationFrame(runSearch);
    return () => cancelAnimationFrame(frame);
  }, [runSearch]);

  useEffect(() => {
    if (query.length === 0) return;
    let timeout: number | null = null;
    const observer = new MutationObserver((records) => {
      if (records.every(isIgnoredMutation)) return;
      if (timeout !== null) window.clearTimeout(timeout);
      timeout = window.setTimeout(runSearch, THREAD_FIND_RESEARCH_DELAY_MS);
    });
    observer.observe(threadWindow, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    return () => {
      observer.disconnect();
      if (timeout !== null) window.clearTimeout(timeout);
    };
  }, [query, runSearch, threadWindow]);

  useEffect(() => {
    const active = matches[activeIndex];
    if (active !== undefined) anchorRef.current = anchorOf(active);
    const ranges = matches.flatMap((match) =>
      match.kind === "dom" ? [match.range] : [],
    );
    paintThreadFindHighlights(
      ranges,
      active?.kind === "dom" ? active.range : undefined,
    );
  }, [activeIndex, matches]);

  useEffect(
    () => () => {
      mountRef.current?.controller.abort();
      clearThreadFindHighlights();
    },
    [],
  );

  useEffect(() => {
    if (scrollRequestRef.current !== "active") return;
    const active = matches[activeIndex];
    if (active === undefined) return;
    if (active.kind === "dom") {
      scrollRequestRef.current = null;
      mountRef.current?.controller.abort();
      mountRef.current = null;
      revealRange(active.range, threadWindow);
      return;
    }
    if (mountRef.current?.rowId === active.rowId) return;
    mountRef.current?.controller.abort();
    const { index: searchedIndex, list } = snapshotRef.current;
    const scroller =
      list === null ? null : findVerticalScroller(list, threadWindow);
    if (searchedIndex === null || list === null || scroller === null) {
      scrollRequestRef.current = null;
      return;
    }
    const controller = new AbortController();
    mountRef.current = { rowId: active.rowId, controller };
    void scrollUntilRowMounted({
      list,
      scroller,
      rowId: active.rowId,
      targetPosition: active.position,
      rowCount: searchedIndex.rowIds.length,
      positionOf: (rowId) => resolveRowPosition(searchedIndex, rowId),
      signal: controller.signal,
    }).then((row) => {
      if (controller.signal.aborted) return;
      mountRef.current = null;
      if (row === null) {
        scrollRequestRef.current = null;
        return;
      }
      runSearch();
    });
  }, [activeIndex, matches, runSearch, threadWindow]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (matches.length === 0) return;
      scrollRequestRef.current = "active";
      setActiveIndex(
        (previous) => (previous + direction + matches.length) % matches.length,
      );
    },
    [matches.length],
  );

  return {
    matches,
    activeIndex,
    status: formatMatchStatus(query, matches.length, activeIndex),
    step,
  };
}
