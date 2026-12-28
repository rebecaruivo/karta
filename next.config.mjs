/** @type {import('next').NextConfig} */
const nextConfig = {
  // A rota de áudio ficava em /api/voz. Abas abertas antes da mudança ainda chamam o endereço antigo.
  async rewrites() {
    return [{ source: "/api/voz", destination: "/api/v2/voz" }];
  },
  async redirects() {
    return [
      { source: "/v2", destination: "/", permanent: true },
      { source: "/v2/:path*", destination: "/:path*", permanent: true },
      { source: "/baralho/:id/estudar", destination: "/estudar/:id", permanent: true },
    ];
  },
};
export default nextConfig;
