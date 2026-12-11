import path from "node:path";
import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

/**
 * Everything is served by this site: fonts are bundled, face-tracking models live in /public and
 * Gemini is only called from the server. Inline scripts and styles are Next.js's own bootstrap;
 * blob: is the AudioWorklet that reads the microphone; 'wasm-unsafe-eval' is TensorFlow.js.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * The scratchpad's runner is a worker that has to evaluate a candidate's code. It gets its own
 * policy: no network of any kind and no other resources, so a snippet can compute and nothing else.
 * The page that starts it keeps the strict policy above.
 */
const runnerCsp = "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'";

/**
 * The Python runner is a module worker that loads Pyodide from this site and nothing else. Candidate code is Python, not
 * JavaScript, so it gets no eval. It can fetch from this site, which only ever reaches what the candidate can already
 * reach in their own browser.
 */
const pythonCsp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Microphone and camera are needed for answers and on-device video analysis; everything else is off.
  { key: "Permissions-Policy", value: "microphone=(self), camera=(self), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite"],
  // Face tracking runs only in the browser. Its package points bundlers at a Node.js build that
  // needs native TensorFlow, so always use the browser build instead.
  webpack(config) {
    config.resolve.alias = { ...config.resolve.alias, "@vladmandic/human$": path.join(process.cwd(), "node_modules/@vladmandic/human/dist/human.esm.js") };
    return config;
  },
  async headers() {
    return [
      { source: "/((?!scratch-worker\\.js$|scratch-py-worker\\.js$).*)", headers: securityHeaders },
      {
        source: "/scratch-py-worker.js",
        headers: [
          { key: "Content-Security-Policy", value: pythonCsp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      // About 13 MB, fetched only when someone switches the scratchpad to Python. The names carry no version, so a day, not a year.
      { source: "/pyodide/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
      {
        source: "/scratch-worker.js",
        headers: [
          { key: "Content-Security-Policy", value: runnerCsp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      // A company's page opens these in a window and listens for "interview complete", which needs the
      // opener link that a same-origin policy cuts. Nothing here opens windows or posts messages out.
      ...["/embed/:path*", "/interview/:path*"].map((source) => ({ source, headers: [{ key: "Cross-Origin-Opener-Policy", value: "unsafe-none" }] })),
    ];
  },
};

export default nextConfig;
