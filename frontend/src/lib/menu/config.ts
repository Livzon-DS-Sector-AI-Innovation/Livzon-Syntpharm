/**
 * 菜单壳层的少量静态配置。
 *
 * 放在 lib 而不是 Sidebar 内，避免壳层组件里散落业务模块的硬编码判断。
 */

/** 仅做服务端重定向到首个子菜单的模块，无需额外补「模块总览」子项 */
export const REDIRECT_ONLY_MODULE_ROOTS: ReadonlySet<string> = new Set(['equipment'])