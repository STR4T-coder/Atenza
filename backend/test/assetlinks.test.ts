import { describe, expect, it } from 'vitest'
import { buildAssetLinks } from '../src/lib/assetlinks'

describe('buildAssetLinks', () => {
  it('returns an empty payload when no fingerprint is configured', () => {
    expect(buildAssetLinks({})).toEqual([])
  })

  it('uses the default package name and configured fingerprint', () => {
    const payload = buildAssetLinks({ ANDROID_SHA256_CERT_FINGERPRINT: 'AA:BB:CC' })
    expect(payload).toHaveLength(1)
    expect(payload[0]?.target.package_name).toBe('ph.edu.digits.attendance')
    expect(payload[0]?.target.sha256_cert_fingerprints).toEqual(['AA:BB:CC'])
  })

  it('supports multiple comma-separated fingerprints and a custom package', () => {
    const payload = buildAssetLinks({
      ANDROID_SHA256_CERT_FINGERPRINT: 'AA, BB ,,CC',
      ANDROID_PACKAGE_NAME: 'ph.edu.test',
    })
    expect(payload[0]?.target.sha256_cert_fingerprints).toEqual(['AA', 'BB', 'CC'])
    expect(payload[0]?.target.package_name).toBe('ph.edu.test')
  })
})
