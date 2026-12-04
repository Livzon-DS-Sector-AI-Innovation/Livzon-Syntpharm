import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    ignores: ["public/**/*.js", "public/**/*.mjs"],
  },
  {
    rules: {
      // Rules with zero violations - keep as error
      "react/no-unescaped-entities": "error",
      "react/jsx-key": "error",
      "prefer-const": "error",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      "react-hooks/react-compiler": "off",
      
      // Rules with existing violations - revert to warn
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "react-hooks/set-state-in-effect": "error",
      
      // React Compiler rules - disable to avoid build failures
      "react-hooks/static-components": "off",
      "react-hooks/immutability": "off",
      "react-hooks/purity": "off",

      // ── 统一异常显示门禁 ───────────────────────────────────────────
      // 1) 禁止静态引用 antd 的 message / notification：它们不吃 ConfigProvider
      //    主题，也无法经过统一归一，改用 `useAppError()`。
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "antd",
              importNames: ["message", "notification"],
              message:
                "请改用 useAppError()（@/components/common/AppErrorProvider），保证提示文案统一且不泄露原始报错。",
            },
          ],
        },
      ],
      // 2) 禁止把异常的原始 message 直接当作提示内容（可能是英文/SQL/状态码）。
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name=/^(error|warning)$/] > MemberExpression[property.name='message']",
          message:
            "不要把 err.message 直接上屏，请使用 formatError(err, '操作失败') 或 useAppError().showError(err)。",
        },
        // 对象形式：`message.error({ content: err.message })` /
        // `notification.error({ description: err.message })` 的 MemberExpression
        // 藏在 ObjectExpression 里，上面那条直接子级选择器匹配不到。
        {
          selector:
            "CallExpression[callee.property.name=/^(error|warning)$/] > ObjectExpression > Property > MemberExpression[property.name='message']",
          message:
            "不要把 err.message 直接上屏，请使用 formatError(err, '操作失败') 或 useAppError().showError(err)。",
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(error|warning|success)$/] > CallExpression[callee.name='String']",
          message: "不要把异常对象直接转字符串上屏，请使用 formatError(...)。",
        },
        // 3) 唯一入口：`App.useApp()` 拿到的是未归一的 antd 原生实例，
        //    绕开它才能保证 error/warning 一定经过语义层。
        {
          selector: "CallExpression[callee.object.name='App'][callee.property.name='useApp']",
          message:
            "请改用 useAppError()（@/components/common/AppErrorProvider）；唯一豁免是 AppErrorProvider 自身。",
        },
      ],
    },
  },
  // Ignore auto-generated type files
  {
    files: ["src/types/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  // 构建/运维脚本不是用户界面，统一异常显示门禁不适用
  {
    files: ["scripts/**/*.{js,mjs,cjs}"],
    rules: {
      "no-restricted-syntax": "off",
      "no-restricted-imports": "off",
    },
  },
  // 唯一入口必须直连 App.useApp()：只豁免「禁用 App.useApp」这一条，
  // err.message / String(err) 两条门禁在该文件内继续生效。
  {
    files: ["src/components/common/AppErrorProvider.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name=/^(error|warning)$/] > MemberExpression[property.name='message']",
          message:
            "不要把 err.message 直接上屏，请使用 formatError(err, '操作失败') 或 useAppError().showError(err)。",
        },
        // 对象形式：`message.error({ content: err.message })` /
        // `notification.error({ description: err.message })` 的 MemberExpression
        // 藏在 ObjectExpression 里，上面那条直接子级选择器匹配不到。
        {
          selector:
            "CallExpression[callee.property.name=/^(error|warning)$/] > ObjectExpression > Property > MemberExpression[property.name='message']",
          message:
            "不要把 err.message 直接上屏，请使用 formatError(err, '操作失败') 或 useAppError().showError(err)。",
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(error|warning|success)$/] > CallExpression[callee.name='String']",
          message: "不要把异常对象直接转字符串上屏，请使用 formatError(...)。",
        },
      ],
    },
  },
];

export default config;
