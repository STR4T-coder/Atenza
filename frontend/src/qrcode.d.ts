// Minimal ambient types for the `qrcode` package (no @types/qrcode installed).
declare module 'qrcode' {
  interface QrRenderOptions {
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'
    margin?: number
    width?: number
    color?: { dark?: string; light?: string }
  }

  const QRCode: {
    toDataURL(text: string, options?: QrRenderOptions): Promise<string>
    toString(text: string, options?: QrRenderOptions): Promise<string>
  }

  export default QRCode
}
