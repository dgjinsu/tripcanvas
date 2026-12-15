import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, type ErrorContext } from "../api/errorMessages";

/**
 * 단추 하나가 부르는 비동기 동작. 도는 동안 `busy`이고, 실패하면 안내 글을 `error`에 둔다.
 * 끝나기 전에 화면이 닫히면 상태를 바꾸지 않는다.
 */
export function useAsyncAction(context: ErrorContext) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        await action();
        return true;
      } catch (failure) {
        if (mounted.current) {
          setError(errorMessage(failure, context));
        }
        return false;
      } finally {
        if (mounted.current) {
          setBusy(false);
        }
      }
    },
    [context],
  );

  return { busy, error, run, clearError: () => setError(null) };
}
