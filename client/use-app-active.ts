import { useEffect, useState } from "react";
import { AppState } from "react-native";

/**
 * Paseo 当前是否在前台可见。Paseo 原生用量摘要也用 AppState 判断可见性：切到后台或
 * 锁屏时停止定时轮询，回到前台后再按原来的节奏续上。Web 端 react-native-web 的
 * AppState 会跟随页面可见性变化。
 */
export function useAppActive(): boolean {
  const [active, setActive] = useState(() => AppState.currentState === "active");
  useEffect(() => {
    const sync = () => setActive(AppState.currentState === "active");
    const subscription = AppState.addEventListener("change", sync);
    // 订阅建立前状态可能已经变过，挂载后再对齐一次，避免按旧状态决定是否轮询。
    sync();
    return () => subscription.remove();
  }, []);
  return active;
}
