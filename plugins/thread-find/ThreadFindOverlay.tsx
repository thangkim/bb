import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Button } from "@bb/shared-ui/button";
import { Icon } from "@bb/shared-ui/icon";
import {
  handleFindInputKeyDown,
  useFindShortcut,
} from "./thread-find-keyboard.js";
import { useBarPosition } from "./thread-find-position.js";
import {
  closeThreadFind,
  getThreadFindSession,
  subscribeThreadFind,
  type ThreadFindSession,
} from "./thread-find-store.js";
import { useThreadFindResults } from "./use-thread-find-results.js";

interface ThreadFindBarProps {
  session: ThreadFindSession;
  query: string;
  onQueryChange: (query: string) => void;
}

function ThreadFindBar({ session, query, onQueryChange }: ThreadFindBarProps) {
  const { threadWindow } = session;
  const inputRef = useRef<HTMLInputElement>(null);
  const position = useBarPosition(threadWindow);
  const { matches, activeIndex, status, step } = useThreadFindResults(
    threadWindow,
    query,
  );

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [session.request]);

  const close = useCallback(() => {
    const closed = closeThreadFind();
    const restoreTarget = closed?.restoreFocus ?? null;
    if (restoreTarget?.isConnected) restoreTarget.focus();
  }, []);

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) =>
    handleFindInputKeyDown(event, { step, close });

  if (position === null) return null;
  return (
    <div
      role="search"
      data-thread-find=""
      style={{ top: position.top, right: position.right }}
      className="fixed z-40 flex items-center gap-1 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <Icon
        name="Search"
        className="ml-1.5 size-3.5 text-muted-foreground"
        aria-hidden
      />
      <input
        ref={inputRef}
        type="text"
        aria-label="Find in thread"
        placeholder="Find in thread"
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={handleInputKeyDown}
        className="h-7 w-48 min-w-0 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
      />
      <span
        aria-live="polite"
        className="min-w-12 text-right text-xs tabular-nums text-muted-foreground"
      >
        {status}
      </span>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label="Previous match"
        disabled={matches.length === 0}
        onClick={() => step(-1)}
        className="size-7"
      >
        <Icon name="ChevronUp" className="size-3.5" />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label="Next match"
        disabled={matches.length === 0}
        onClick={() => step(1)}
        className="size-7"
      >
        <Icon name="ChevronDown" className="size-3.5" />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label="Close find"
        onClick={close}
        className="size-7"
      >
        <Icon name="X" className="size-3.5" />
      </Button>
    </div>
  );
}

export function ThreadFindOverlay() {
  const session = useSyncExternalStore(
    subscribeThreadFind,
    getThreadFindSession,
  );
  const [query, setQuery] = useState("");
  useFindShortcut();
  useEffect(
    () => () => {
      closeThreadFind();
    },
    [],
  );
  if (session === null) return null;
  return (
    <ThreadFindBar session={session} query={query} onQueryChange={setQuery} />
  );
}
