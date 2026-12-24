"use client";

import { cn } from "cn";
import {
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";

type HoldInput = { pointerId: number } | { key: string };

type HoldButtonProps = Omit<
  ComponentProps<typeof Button>,
  | "nativeButton"
  | "onClick"
  | "onContextMenu"
  | "onKeyDown"
  | "onKeyUp"
  | "onLostPointerCapture"
  | "onPointerCancel"
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerUp"
  | "render"
  | "type"
> & {
  holdTime?: number;
  onHold: () => void;
};

function HoldButton({
  children,
  className,
  disabled = false,
  holdTime = 2000,
  onHold,
  onBlur,
  style,
  "aria-describedby": describedBy,
  ...props
}: HoldButtonProps) {
  const hintId = useId();
  const [holding, setHolding] = useState(false);
  const active = useRef<(HoldInput & { timer: number }) | null>(null);
  const onComplete = useRef(onHold);

  const cancelHold = useCallback(() => {
    if (!active.current) return;
    window.clearTimeout(active.current.timer);
    active.current = null;
    setHolding(false);
  }, []);

  useLayoutEffect(() => {
    onComplete.current = onHold;
  }, [onHold]);

  useLayoutEffect(() => {
    if (disabled) cancelHold();
  }, [cancelHold, disabled]);

  useLayoutEffect(() => {
    function handleVisibilityChange() {
      if (document.hidden) cancelHold();
    }

    window.addEventListener("blur", cancelHold);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearTimeout(active.current?.timer);
      window.removeEventListener("blur", cancelHold);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [cancelHold]);

  function startHold(input: HoldInput) {
    if (disabled || active.current) return false;
    const timer = window.setTimeout(() => {
      // Keep the input active until release so one press can only confirm once.
      onComplete.current();
    }, holdTime);
    active.current = { ...input, timer };
    setHolding(true);
    return true;
  }

  function isActivePointer(event: PointerEvent<HTMLButtonElement>) {
    const input = active.current;
    return input && "pointerId" in input && input.pointerId === event.pointerId;
  }

  function endPointerHold(event: PointerEvent<HTMLButtonElement>) {
    if (isActivePointer(event)) cancelHold();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape") cancelHold();
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) startHold({ key: event.key });
  }

  function handleKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
    const input = active.current;
    if (input && "key" in input && input.key === event.key) {
      event.preventDefault();
      cancelHold();
    }
  }

  return (
    <Button
      {...props}
      type="button"
      data-slot="hold-button"
      data-holding={holding && !disabled ? "" : undefined}
      disabled={disabled}
      aria-describedby={describedBy ? `${describedBy} ${hintId}` : hintId}
      className={cn(
        "group/hold-button relative isolate touch-manipulation active:not-aria-[haspopup]:translate-y-0",
        className,
      )}
      style={{ ...style, "--hold-time": `${holdTime}ms` } as CSSProperties}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        if (startHold({ pointerId: event.pointerId })) {
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onPointerMove={(event) => {
        if (!isActivePointer(event)) return;
        const { left, right, top, bottom } =
          event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < left ||
          event.clientX >= right ||
          event.clientY < top ||
          event.clientY >= bottom
        ) {
          cancelHold();
        }
      }}
      onPointerUp={endPointerHold}
      onPointerCancel={endPointerHold}
      onLostPointerCapture={endPointerHold}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={(event) => {
        cancelHold();
        onBlur?.(event);
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 origin-left scale-x-0 rounded-[inherit] bg-current opacity-15 group-data-holding/hold-button:scale-x-100 motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out motion-safe:group-data-holding/hold-button:duration-(--hold-time) motion-safe:group-data-holding/hold-button:ease-linear rtl:origin-right"
      />
      {children}
      <span id={hintId} className="sr-only" aria-hidden="true">
        Hold for {holdTime / 1000} {holdTime === 1000 ? "second" : "seconds"}.
        Use Space or Enter on a keyboard.
      </span>
    </Button>
  );
}

export { HoldButton };
