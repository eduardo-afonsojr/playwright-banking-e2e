/** @type {import('next').NextConfig} */
const nextConfig = {
  // Otherwise `next dev` writes an AGENTS.md file into the repository.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
