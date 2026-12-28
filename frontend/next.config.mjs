/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false, agentFeedback: false },
  // Egress supplies a short-lived room token in its template URL. Do not log query strings.
  logging: { incomingRequests: false },
  distDir: process.env.MEETIVOX_BUILD_DIR || '.next',
  typescript: { tsconfigPath: process.env.MEETIVOX_TSCONFIG || 'tsconfig.json' },
  async headers() { return [
    { source: '/recording-renderer', headers: [{key:'Referrer-Policy',value:'no-referrer'},{key:'Cache-Control',value:'private, no-store'},{key:'X-Robots-Tag',value:'noindex, nofollow'},{key:'Permissions-Policy',value:'camera=(), microphone=()'}] },
    { source: '/webinar/:slug/join', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'Cache-Control', value: 'no-store' }] }]; },
  async redirects() {
    return [
      { source: '/login/:path*', destination: '/sign-in/:path*', permanent: false },
      { source: '/signup/:path*', destination: '/sign-up/:path*', permanent: false },
    ];
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;

