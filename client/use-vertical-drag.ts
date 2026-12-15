import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, PanResponder, type PanResponderInstance } from "react-native";
import { findDragTargetIndex, moveIdToIndex } from "./order";

/** 被挤开的卡片滑到让位位置的时长。 */
const SHIFT_DURATION_MS = 160;
/** 松手后所有卡片滑回最终槽位的时长。 */
const SETTLE_DURATION_MS = 180;
/** 拖动开始时卡片“抬起”的时长。 */
const LIFT_DURATION_MS = 120;
/** 拖动时的轻微放大，配合阴影和边框给出手感反馈。 */
const LIFT_SCALE = 1.02;

export interface VerticalDragReorderOptions {
  /** 当前顺序的 id 列表；拖动过程中列表顺序保持不变，松手后才提交新顺序。 */
  ids: readonly string[];
  /** 相邻卡片之间的垂直间距，用来计算每张卡片的槽位和让位距离。 */
  gap: number;
  /** 设置尚未就绪或正在保存时为 false，避免在读写冲突时开始拖动。 */
  enabled?: boolean;
  /** 松手并真正换位后回调最终顺序；拖动过程不重排列表，避免节点移动打断手势。 */
  onReorder: (nextIds: string[]) => void;
}

/** 应用到卡片根节点（Animated.View）上的拖动样式。 */
export interface VerticalDragItemStyle {
  transform: Array<{ translateY: Animated.Value } | { scale: Animated.Value }>;
  zIndex?: number;
  elevation?: number;
  shadowColor?: string;
  shadowOpacity?: number;
  shadowRadius?: number;
  shadowOffset?: { width: number; height: number };
}

export interface VerticalDragController {
  readonly draggingId: string | null;
  /** 把某张卡片的实测高度记下来；卡片 onLayout 时调用。 */
  measureItem(id: string, height: number): void;
  /** 取某张卡片当前的动画样式（跟随手指的位移、让位动画）。 */
  getItemStyle(id: string): VerticalDragItemStyle;
  /** 为某张卡片的拖动手柄创建 PanResponder；调用方在组件里用 useMemo 保持实例稳定。 */
  createHandleResponder(id: string): PanResponderInstance;
}

interface DragSession {
  id: string;
  /** 拖动开始时的顺序；拖动期间不变，松手时才提交新顺序。 */
  initialOrder: readonly string[];
  fromIndex: number;
  targetIndex: number;
  /** 拖动开始时该卡片在列表中的垂直起点。 */
  startTop: number;
  /** 最近一次移动事件里的累计位移，松手时据此计算卡片当前的视觉位置。 */
  lastDy: number;
}

/**
 * 带过渡动画的竖向拖动排序。
 *
 * 拖动期间不改 React 列表顺序，只通过 Animated 位移让拖动卡片跟随手指、让相邻卡片
 * 平移让位；松手时才一次性提交新顺序，并用“先保持当前视觉位置、再归零偏移”的方式
 * 让所有卡片平滑滑到最终槽位。这样节点不会在手势中途被重排，鼠标/触摸的拖动不会
 * 因为 DOM 位置变化而丢失。
 */
export function useVerticalDragReorder({
  ids,
  gap,
  enabled = true,
  onReorder,
}: VerticalDragReorderOptions): VerticalDragController {
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const gapRef = useRef(gap);
  gapRef.current = gap;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const heightsRef = useRef(new Map<string, number>());
  const offsetsRef = useRef(new Map<string, Animated.Value>());
  const liftRef = useRef(new Animated.Value(1));
  const sessionRef = useRef<DragSession | null>(null);
  const settlingRef = useRef(false);
  const mountedRef = useRef(true);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const getOffset = useCallback((id: string) => {
    let value = offsetsRef.current.get(id);
    if (!value) {
      value = new Animated.Value(0);
      offsetsRef.current.set(id, value);
    }
    return value;
  }, []);

  const slotTops = useCallback((order: readonly string[]) => {
    const heights = heightsRef.current;
    const gapNow = gapRef.current;
    const tops: number[] = [];
    let top = 0;
    for (const itemId of order) {
      tops.push(top);
      // 高度在首次渲染后的 onLayout 里写入；没量到时按 0 处理，只影响阈值估算。
      top += (heights.get(itemId) ?? 0) + gapNow;
    }
    return tops;
  }, []);

  const measureItem = useCallback((id: string, height: number) => {
    if (!Number.isFinite(height) || height <= 0) return;
    heightsRef.current.set(id, height);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const value of offsetsRef.current.values()) value.stopAnimation();
      liftRef.current.stopAnimation();
    };
  }, []);

  /** 停止某项的让位动画并读取它此刻的位移，用作松开时保持视觉位置的起点。 */
  const readOffset = useCallback(
    (id: string): number => {
      let current = 0;
      getOffset(id).stopAnimation((value) => {
        current = value;
      });
      return current;
    },
    [getOffset],
  );

  /**
   * 根据新的目标槽位，让夹在拖动起点和终点之间的其他卡片平移让位；所有位移都用
   * Animated.timing 从当前值动画到目标值，连续多次越过卡片也不会跳。
   */
  const shiftSiblingsForTarget = useCallback(
    (session: DragSession, targetIndex: number) => {
      const { id, initialOrder, fromIndex } = session;
      const shiftDistance = (heightsRef.current.get(id) ?? 0) + gapRef.current;
      for (let index = 0; index < initialOrder.length; index += 1) {
        const itemId = initialOrder[index]!;
        if (itemId === id) continue;
        let targetShift = 0;
        if (targetIndex > fromIndex && index > fromIndex && index <= targetIndex) {
          // 向下拖：起点和终点之间的卡片整体上移，腾出被拖动卡片的空位。
          targetShift = -shiftDistance;
        } else if (targetIndex < fromIndex && index >= targetIndex && index < fromIndex) {
          // 向上拖：中间卡片整体下移。
          targetShift = shiftDistance;
        }
        const value = getOffset(itemId);
        value.stopAnimation();
        Animated.timing(value, {
          toValue: targetShift,
          duration: SHIFT_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start();
      }
    },
    [getOffset],
  );

  const finish = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;
    settlingRef.current = true;

    const nextOrder = moveIdToIndex(session.initialOrder, session.id, session.targetIndex);
    const changed = nextOrder.some((id, index) => id !== session.initialOrder[index]);
    const initialTops = slotTops(session.initialOrder);
    const finalTops = slotTops(nextOrder);
    const finalIndexById = new Map(nextOrder.map((id, index) => [id, index]));

    // 先记下每张卡片此刻的视觉位置，再换算成相对“最终槽位”的起始偏移。这样等
    // React 切到新顺序时，各卡片的外观位置先保持不变，再由动画滑到偏移 0。
    const visualTops = new Map<string, number>();
    for (let index = 0; index < session.initialOrder.length; index += 1) {
      const itemId = session.initialOrder[index]!;
      if (itemId === session.id) {
        visualTops.set(itemId, session.startTop + session.lastDy);
      } else {
        visualTops.set(itemId, (initialTops[index] ?? 0) + readOffset(itemId));
      }
    }

    const animations: Animated.CompositeAnimation[] = [];
    for (const itemId of nextOrder) {
      const finalIndex = finalIndexById.get(itemId) ?? 0;
      const finalTop = finalTops[finalIndex] ?? 0;
      const visualTop = visualTops.get(itemId) ?? finalTop;
      const value = getOffset(itemId);
      value.stopAnimation();
      value.setValue(visualTop - finalTop);
      animations.push(
        Animated.timing(value, {
          toValue: 0,
          duration: SETTLE_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      );
    }
    animations.push(
      Animated.timing(liftRef.current, {
        toValue: 1,
        duration: SETTLE_DURATION_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    );

    if (changed) {
      onReorderRef.current(nextOrder);
    }

    Animated.parallel(animations).start(() => {
      settlingRef.current = false;
      if (mountedRef.current) setDraggingId(null);
    });
  }, [readOffset, slotTops]);

  const createHandleResponder = useCallback(
    (id: string) => {
      return PanResponder.create({
        onStartShouldSetPanResponder: () =>
          enabledRef.current && sessionRef.current === null && !settlingRef.current,
        onMoveShouldSetPanResponder: () =>
          enabledRef.current && sessionRef.current === null && !settlingRef.current,
        // 拖动手柄一旦接管手势就不让滚动容器或底部抽屉中途抢走。
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const currentIds = idsRef.current;
          const startIndex = currentIds.indexOf(id);
          if (startIndex < 0) return;

          // 开始新拖动前把遗留位移归零，避免上一轮残余偏移带进来。
          for (const value of offsetsRef.current.values()) {
            value.stopAnimation();
            value.setValue(0);
          }
          const dragValue = getOffset(id);
          dragValue.stopAnimation();
          dragValue.setValue(0);

          liftRef.current.stopAnimation();
          liftRef.current.setValue(1);
          Animated.timing(liftRef.current, {
            toValue: LIFT_SCALE,
            duration: LIFT_DURATION_MS,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: false,
          }).start();

          const tops = slotTops(currentIds);
          sessionRef.current = {
            id,
            initialOrder: [...currentIds],
            fromIndex: startIndex,
            targetIndex: startIndex,
            startTop: tops[startIndex] ?? 0,
            lastDy: 0,
          };
          setDraggingId(id);
        },
        onPanResponderMove: (_event, gesture) => {
          const session = sessionRef.current;
          if (!session) return;
          session.lastDy = gesture.dy;

          const heights = heightsRef.current;
          const draggedHeight = heights.get(session.id) ?? 0;
          const draggedCenter = session.startTop + gesture.dy + draggedHeight / 2;

          // 列表顺序在拖动期间不变，所以每张卡片的槽位始终是初始位置。
          const tops = slotTops(session.initialOrder);
          const targetIndex = findDragTargetIndex({
            order: session.initialOrder,
            tops,
            heights,
            draggedId: session.id,
            draggedCenter,
          });

          if (targetIndex !== session.targetIndex) {
            session.targetIndex = targetIndex;
            shiftSiblingsForTarget(session, targetIndex);
          }

          // 拖动卡片直接按手指位移移动，视觉上紧贴指针。
          const dragValue = getOffset(session.id);
          dragValue.stopAnimation();
          dragValue.setValue(gesture.dy);
        },
        onPanResponderRelease: finish,
        onPanResponderTerminate: finish,
      });
    },
    [finish, getOffset, shiftSiblingsForTarget, slotTops],
  );

  const getItemStyle = useCallback(
    (id: string): VerticalDragItemStyle => {
      const offset = getOffset(id);
      if (draggingId === id) {
        return {
          transform: [{ translateY: offset }, { scale: liftRef.current }],
          zIndex: 20,
          elevation: 6,
          shadowColor: "#000000",
          shadowOpacity: 0.22,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 },
        };
      }
      return { transform: [{ translateY: offset }] };
    },
    [draggingId, getOffset],
  );

  return { draggingId, measureItem, getItemStyle, createHandleResponder };
}
