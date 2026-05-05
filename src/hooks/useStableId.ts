import { useMemo } from "react";

export function useStableId(prefix?: string) {
  return useMemo(() => {
    const id = crypto.randomUUID();
    return prefix ? `${prefix}-${id}` : id;
  }, [prefix]);
}

