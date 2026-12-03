import type { Env } from '../env'

export interface AssetLink {
  relation: string[]
  target: {
    namespace: 'android_app'
    package_name: string
    sha256_cert_fingerprints: string[]
  }
}

/**
 * Android App Links verification payload, mirroring the legacy Flask
 * `/.well-known/assetlinks.json` endpoint. Returns an empty array until a
 * signing fingerprint is configured, so the endpoint is harmless when unused.
 */
export function buildAssetLinks(env: Partial<Env>): AssetLink[] {
  const fingerprints = (env.ANDROID_SHA256_CERT_FINGERPRINT ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

  if (fingerprints.length === 0) return []

  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: env.ANDROID_PACKAGE_NAME || 'ph.edu.digits.attendance',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]
}
