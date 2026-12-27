export type FloatingChatEdge = "top" | "right" | "bottom" | "left";

export interface FloatingChatPlacement {
  edge: FloatingChatEdge;
  offset: number;
  width: number;
}

export const FLOATING_CHAT_MARGIN = 20;
export const FLOATING_CHAT_MIN_WIDTH = 320;
export const FLOATING_CHAT_MAX_WIDTH = 960;
const FLOATING_CHAT_COLLAPSE_WIDTH = 240;
export const FLOATING_CHAT_ICON_SIZE = 44;
export const DEFAULT_FLOATING_CHAT: FloatingChatPlacement = {
  edge: "bottom",
  offset: 1,
  width: 480,
};

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

export function floatingChatBounds(
  area: { width: number; height: number; top: number },
  width: number,
  height: number,
) {
  const margin = FLOATING_CHAT_MARGIN;
  const availableWidth = Math.max(0, area.width - margin * 2);
  const availableHeight = Math.max(0, area.height - area.top - margin * 2);
  return {
    left: margin,
    top: area.top + margin,
    width: Math.min(width, availableWidth),
    height: Math.min(height, availableHeight),
    travelX: Math.max(0, availableWidth - width),
    travelY: Math.max(0, availableHeight - height),
  };
}

export function floatingChatAnchor(placement: FloatingChatPlacement) {
  const offset = clamp(placement.offset, 1);
  return {
    x: placement.edge === "left" ? 0 : placement.edge === "right" ? 1 : offset,
    y: placement.edge === "top" ? 0 : placement.edge === "bottom" ? 1 : offset,
  };
}

export function floatingChatPosition(
  placement: FloatingChatPlacement,
  bounds: ReturnType<typeof floatingChatBounds>,
) {
  const anchor = floatingChatAnchor(placement);
  return {
    left: bounds.left + bounds.travelX * anchor.x,
    top: bounds.top + bounds.travelY * anchor.y,
  };
}

export function dockFloatingChat(
  placement: FloatingChatPlacement,
  bounds: ReturnType<typeof floatingChatBounds>,
  left: number,
  top: number,
): FloatingChatPlacement {
  const x = clamp(left - bounds.left, bounds.travelX);
  const y = clamp(top - bounds.top, bounds.travelY);
  const distances = {
    left: x,
    right: bounds.travelX - x,
    top: y,
    bottom: bounds.travelY - y,
  };
  let edge = placement.edge;
  // A full-height chat touches top and bottom everywhere. Prefer the edge the drag reached.
  if (bounds.travelY === 0 && bounds.travelX > 0 && (x === 0 || x === bounds.travelX)) {
    edge = x === 0 ? "left" : "right";
  }
  if (bounds.travelX === 0 && bounds.travelY > 0 && (y === 0 || y === bounds.travelY)) {
    edge = y === 0 ? "top" : "bottom";
  }
  for (const candidate of ["top", "right", "bottom", "left"] as const) {
    if (distances[candidate] < distances[edge]) edge = candidate;
  }
  const horizontal = edge === "top" || edge === "bottom";
  const travel = horizontal ? bounds.travelX : bounds.travelY;
  return {
    ...placement,
    edge,
    offset:
      travel === 0
        ? floatingChatAnchor(placement)[horizontal ? "x" : "y"]
        : (horizontal ? x : y) / travel,
  };
}

export function floatingChatResizeLimit(
  bounds: ReturnType<typeof floatingChatBounds>,
  left: number,
  side: "left" | "right",
) {
  const leftSpace = left - bounds.left;
  const available = side === "left" ? leftSpace : bounds.travelX - leftSpace;
  return Math.min(FLOATING_CHAT_MAX_WIDTH, bounds.width + available);
}

export function resizeFloatingChat(
  placement: FloatingChatPlacement,
  area: { width: number; height: number; top: number },
  side: "left" | "right",
  delta: number,
) {
  const bounds = floatingChatBounds(area, Math.max(FLOATING_CHAT_MIN_WIDTH, placement.width), 0);
  const position = floatingChatPosition(placement, bounds);
  const requestedWidth = bounds.width + (side === "left" ? -delta : delta);
  const width = Math.min(
    Math.max(FLOATING_CHAT_MIN_WIDTH, requestedWidth),
    floatingChatResizeLimit(bounds, position.left, side),
  );
  const nextBounds = floatingChatBounds(area, width, 0);
  const left = side === "left" ? position.left + bounds.width - width : position.left;
  return {
    placement: {
      ...placement,
      width,
      offset:
        placement.edge === "top" || placement.edge === "bottom"
          ? nextBounds.travelX === 0
            ? placement.offset
            : clamp(left - nextBounds.left, nextBounds.travelX) / nextBounds.travelX
          : placement.offset,
    },
    collapse: requestedWidth <= FLOATING_CHAT_COLLAPSE_WIDTH,
  };
}
