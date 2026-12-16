import { useEffect, useState } from "react";

const MINUTE_MS = 60_000;

/**
 * 对齐 Paseo 原生用量卡片的分钟时钟：到下一个整分钟先跳一次，之后每 60 秒更新一次。
 * enabled 为假（例如应用在后台）时不挂定时器；重新启用时会立即对齐当前时间。
 * 弹窗关闭后组件卸载，清理函数会同时清掉 timeout 和 interval。
 */
export function useMinuteTick(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    // 切回前台时先对齐一次，避免继续用后台时的旧时间渲染倒计时。
    setNow(Date.now());
    let interval: ReturnType<typeof setInterval> | null = null;
    const untilNextMinute = MINUTE_MS - (Date.now() % MINUTE_MS);
    const timeout = setTimeout(() => {
      setNow(Date.now());
      interval = setInterval(() => setNow(Date.now()), MINUTE_MS);
    }, untilNextMinute);
    return () => {
      clearTimeout(timeout);
      if (interval !== null) clearInterval(interval);
    };
  }, [enabled]);

  return now;
}
