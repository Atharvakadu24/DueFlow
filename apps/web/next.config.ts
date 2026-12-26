import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@dueflow/engine", "@dueflow/importer"],
};

export default nextConfig;
