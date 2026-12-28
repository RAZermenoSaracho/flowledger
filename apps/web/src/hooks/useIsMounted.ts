import { useCallback, useEffect, useRef } from "react";

/**
 * Tells whether the calling component is still on screen, for work that finishes after an await:
 * a late success must not move a user who has already gone elsewhere.
 */
export function useIsMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return useCallback(() => mounted.current, []);
}
