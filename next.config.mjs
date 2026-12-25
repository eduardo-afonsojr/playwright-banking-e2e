/** @type {import('next').NextConfig} */
const nextConfig = {
  // Otherwise `next dev` writes an AGENTS.md file into the repository.
  agentRules: false,
  // Sends the page title with the page for every visitor, not only for bots.
  // Streamed separately, it could vanish for 0.3 s when the page refreshed
  // after a transfer.
  htmlLimitedBots: /.*/,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
