"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface DragHandleProps {
  isDragging: boolean;
  "data-drag-handle": "true";
}

interface SortableMenuListProps<T extends string> {
  items: T[];
  enabled: boolean;
  onReorder: (nextItems: T[]) => void;
  renderItem: (id: T, dragHandleProps: DragHandleProps | null, isDragging: boolean) => ReactNode;
  className?: string;
}

export default function SortableMenuList<T extends string>({
  items,
  enabled,
  onReorder,
  renderItem,
  className = "",
}: SortableMenuListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemsRef = useRef<T[]>(items);
  const onReorderRef = useRef(onReorder);

  const [draggingId, setDraggingId] = useState<T | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);

  const draggingIdRef = useRef<T | null>(null);
  const pointerYRef = useRef<number>(0);
  const grabOffsetRef = useRef<number>(0);
  const currentOffsetRef = useRef<number>(0);
  const prevTopsRef = useRef<Map<string, number> | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    onReorderRef.current = onReorder;
  }, [onReorder]);

  const getItemElements = (): Map<string, HTMLElement> => {
    const map = new Map<string, HTMLElement>();
    const container = containerRef.current;
    if (!container) return map;

    const children = container.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i] as HTMLElement;
      const itemId = child.dataset.sortableId;
      if (itemId) map.set(itemId, child);
    }
    return map;
  };

  // FLIP animation for siblings + drift-free offset adjustment for dragged element
  useLayoutEffect(() => {
    const prevTops = prevTopsRef.current;
    const activeId = draggingIdRef.current;
    if (!prevTops) return;

    prevTopsRef.current = null;
    const elMap = getItemElements();

    elMap.forEach((el, id) => {
      if (id === activeId) {
        const prevTransform = el.style.transform;
        el.style.transition = "none";
        el.style.transform = "none";
        const layoutTop = el.getBoundingClientRect().top;
        const nextOffset = pointerYRef.current - grabOffsetRef.current - layoutTop;
        currentOffsetRef.current = nextOffset;
        el.style.transform = prevTransform;
        setDragOffsetY(nextOffset);
        return;
      }

      const oldTop = prevTops.get(id);
      if (oldTop === undefined) return;

      el.style.transition = "none";
      el.style.transform = "none";
      const newTop = el.getBoundingClientRect().top;
      const delta = oldTop - newTop;

      if (Math.abs(delta) > 0.5) {
        el.style.transform = `translate3d(0, ${delta}px, 0)`;
        void el.offsetHeight;
        el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = "translate3d(0, 0, 0)";
      }
    });
  }, [items]);

  useEffect(() => {
    if (!draggingId) return;

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";

    const handlePointerMove = (ev: PointerEvent) => {
      const activeId = draggingIdRef.current;
      if (!activeId) return;

      const elMap = getItemElements();
      pointerYRef.current = ev.clientY;
      const draggedEl = elMap.get(activeId);
      if (!draggedEl) return;

      const draggedRect = draggedEl.getBoundingClientRect();
      const layoutTop = draggedRect.top - currentOffsetRef.current;
      const nextOffset = ev.clientY - grabOffsetRef.current - layoutTop;
      currentOffsetRef.current = nextOffset;
      setDragOffsetY(nextOffset);

      const visualTop = ev.clientY - grabOffsetRef.current;
      const visualCenter = visualTop + draggedRect.height / 2;

      const list = itemsRef.current;
      const currentIdx = list.indexOf(activeId);
      if (currentIdx === -1) return;

      let targetIdx = currentIdx;

      if (currentIdx > 0) {
        const prevId = list[currentIdx - 1];
        const prevEl = elMap.get(prevId);
        if (prevEl) {
          const prevRect = prevEl.getBoundingClientRect();
          if (visualCenter < prevRect.top + prevRect.height * 0.55) {
            targetIdx = currentIdx - 1;
          }
        }
      }

      if (targetIdx === currentIdx && currentIdx < list.length - 1) {
        const nextId = list[currentIdx + 1];
        const nextEl = elMap.get(nextId);
        if (nextEl) {
          const nextRect = nextEl.getBoundingClientRect();
          if (visualCenter > nextRect.top + nextRect.height * 0.45) {
            targetIdx = currentIdx + 1;
          }
        }
      }

      if (targetIdx !== currentIdx) {
        const snapshot = new Map<string, number>();
        elMap.forEach((el, id) => {
          snapshot.set(id, el.getBoundingClientRect().top);
        });
        prevTopsRef.current = snapshot;

        const reordered = [...list];
        const [moved] = reordered.splice(currentIdx, 1);
        reordered.splice(targetIdx, 0, moved);
        itemsRef.current = reordered;
        onReorderRef.current(reordered);
      }
    };

    const handlePointerUp = () => {
      draggingIdRef.current = null;
      currentOffsetRef.current = 0;
      setDraggingId(null);
      setDragOffsetY(0);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    return () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [draggingId]);

  const handleContainerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (!target) return;

    const handleEl = target.closest("[data-drag-handle='true']");
    if (!handleEl) return;

    const itemEl = handleEl.closest("[data-sortable-id]") as HTMLElement | null;
    if (!itemEl || itemEl.parentElement !== containerRef.current) return;

    const id = itemEl.dataset.sortableId as T | undefined;
    if (!id) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = itemEl.getBoundingClientRect();
    pointerYRef.current = e.clientY;
    grabOffsetRef.current = e.clientY - rect.top;
    currentOffsetRef.current = 0;
    draggingIdRef.current = id;
    setDragOffsetY(0);
    setDraggingId(id);
  };

  return (
    <div ref={containerRef} onPointerDown={handleContainerPointerDown} className={className}>
      {items.map((id) => {
        const isDragging = draggingId === id;
        const dragHandleProps: DragHandleProps | null = enabled
          ? { isDragging, "data-drag-handle": "true" }
          : null;
        return (
          <div
            key={id}
            data-sortable-id={id}
            style={
              isDragging
                ? {
                    transform: `translate3d(0, ${dragOffsetY}px, 0) scale(1.02)`,
                    zIndex: 30,
                    position: "relative",
                    transition: "box-shadow 150ms ease",
                  }
                : undefined
            }
            className={
              isDragging
                ? "rounded-[3px] bg-white shadow-lg ring-1 ring-[#15803d]/40"
                : "relative"
            }
          >
            {renderItem(id, dragHandleProps, isDragging)}
          </div>
        );
      })}
    </div>
  );
}
