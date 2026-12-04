// Design with Blip: sending a turn. The message shows at once ("pending"); Groq's per-minute limit waits
// with a countdown and sends the same message again by itself (or Cancel); other failures say so and keep
// the message so "Try again" resends it.
import { useEffect, useRef, useState } from "react";
import { TurnError, type TurnInput, type TurnResult, turnErrorText, useSendTurn } from "./chat-api";

export function useBlipSend(onDone: (r: TurnResult, input: TurnInput) => void) {
  const send = useSendTurn();
  const [wait, setWait] = useState<number | null>(null);
  // The whole wait (the countdown ring is full at the start).
  const [waitTotal, setWaitTotal] = useState(0);
  const [pending, setPending] = useState<TurnInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<TurnInput | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  function go(input: TurnInput) {
    last.current = input;
    setPending(input);
    setError(null);
    send.mutate(input, {
      onSuccess: (r) => {
        setPending(null);
        done.current(r, input);
      },
      onError: (e) => {
        if (e instanceof TurnError && e.code === "rate_limited") {
          const s = Math.min(Math.max(e.retryAfter ?? 20, 3), 90);
          setWaitTotal(s);
          setWait(s);
          return;
        }
        setError(turnErrorText(e));
      },
    });
  }

  useEffect(() => {
    if (wait === null) return;
    const t = setTimeout(() => {
      if (wait > 1) return setWait(wait - 1);
      setWait(null);
      if (last.current) go(last.current);
    }, 1000);
    return () => clearTimeout(t);
    // go is stable enough: it only reads refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wait]);

  return {
    send: go,
    busy: send.isPending || wait !== null,
    thinking: send.isPending,
    wait,
    waitTotal,
    pending,
    error,
    retry: () => last.current && go(last.current),
    cancel: () => {
      setWait(null);
      setPending(null);
      setError(null);
    },
  };
}
