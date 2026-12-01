import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  output: process.env.CLOUD_RUN_BUILD === "true" ? "standalone" : undefined,
  outputFileTracingRoot: path.resolve(import.meta.dirname),
};

export default nextConfig;
