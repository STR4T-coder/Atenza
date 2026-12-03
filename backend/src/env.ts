export interface AuthUser {
  id: string
  email?: string
}

export interface Env {
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
  SUPABASE_SERVICE_ROLE_KEY: string
  ALLOWED_ORIGINS?: string
  ANDROID_SHA256_CERT_FINGERPRINT?: string
  ANDROID_PACKAGE_NAME?: string
}

export interface Variables {
  token: string
  authUser: AuthUser
}

export type AppEnv = {
  Bindings: Env
  Variables: Variables
}
