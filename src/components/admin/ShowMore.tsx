import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const PAGE = 50;

/** Shows long lists a page at a time; `resetKey` (the active search/filter) starts over from the top. */
export function usePagedList<T>(list: T[], resetKey: string) {
  const [count, setCount] = useState(PAGE);
  useEffect(() => setCount(PAGE), [resetKey]);
  return { visible: list.slice(0, count), remaining: Math.max(0, list.length - count), showMore: () => setCount((c) => c + PAGE) };
}

export function ShowMore({ remaining, onClick }: { remaining: number; onClick: () => void }) {
  if (remaining <= 0) return null;
  return (
    <div className="border-t border-border p-3 text-center">
      <Button variant="ghost" onClick={onClick}>
        Mostrar mais ({remaining} restantes)
      </Button>
    </div>
  );
}
