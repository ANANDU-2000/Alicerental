/**
 * Digital Asset Links for the Android app (com.alicohaven.app). When the APK's signing
 * certificate fingerprint is listed here, Chrome opens the app full screen without an address
 * bar. Set ANDROID_CERT_SHA256 (one or more fingerprints, comma separated, as printed by the
 * Android build) in the deployment's environment. Unset, the list is empty and the app still
 * works, with an address bar.
 */
export const dynamic = "force-dynamic";

export function GET() {
  const prints = (process.env.ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body = prints.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.alicohaven.app", sha256_cert_fingerprints: prints } }]
    : [];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
