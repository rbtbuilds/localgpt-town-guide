import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // voyageai@0.2.1 ships broken ESM exports (extended/index.mjs imports
  // "../Client" / "../api" / "../errors", which don't exist relative to that
  // file). Marking it server-external makes Next use Node's resolver, which
  // finds the package's working CJS entry. The Anthropic SDK is
  // server-only and gains nothing from bundling.
  serverExternalPackages: ["voyageai", "@anthropic-ai/sdk"],
};

export default nextConfig;
