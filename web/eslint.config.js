import js from "@eslint/js";
import prettier from "eslint-config-prettier/flat";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist", "coverage", "playwright-report", "test-results"]),
  {
    files: ["**/*.{ts,tsx,js}"],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["*.js"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["*.{ts,js}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["e2e/**/*.ts", "perf/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    // 브라우저에 그대로 주는 가짜 카카오 지도 SDK
    files: ["e2e/fakes/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    // 서비스 워커(결정 0077). 빌드 때 vite.serviceWorker.ts가 값을 채워 dist/sw.js로 낸다
    files: ["sw/*.js"],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  prettier,
]);
