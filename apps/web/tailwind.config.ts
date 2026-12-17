import type { Config } from "tailwindcss";

import preset from "@pharmix/ui/tailwind-preset";

const config: Config = {
  presets: [preset as Config],
  content: ["./src/**/*.{ts,tsx,mdx}", "../../packages/ui/src/**/*.{ts,tsx,css}"],
};

export default config;
