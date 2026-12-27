import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@dueflow/engine", "@dueflow/importer", "@dueflow/synth"],
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
};

export default nextConfig;
