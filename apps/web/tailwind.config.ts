import type { Config } from "tailwindcss";

// The preset is a plain CJS file so it can be shared with any tool.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const preset = require("@pharmix/ui/tailwind-preset") as Partial<Config>;

const config: Config = {
  presets: [preset as Config],
  content: ["./src/**/*.{ts,tsx,mdx}", "../../packages/ui/src/**/*.{ts,tsx,css}"],
};

export default config;
