import { defineTranslations } from "@getpaseo/plugin/client";
import en from "./locales/en.json";
import zhCN from "./locales/zh-CN.json";

/**
 * 运行时文案资源。英文是源语言，其它语言缺键时自动回退到英文；
 * 简体中文覆盖插件里所有用户可见的固定文案。
 */
export const messages = defineTranslations({
  resources: {
    en,
    "zh-CN": zhCN,
  },
});
