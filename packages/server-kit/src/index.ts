// Server code shared by the shop backend and the control plane (adr/0061 §1.2).
// Nothing here knows Medusa or a shop: Medusa-specific code stays in the apps.

export { PiiKeyError, decryptPii, encryptPii, hashPii, parseKey } from "./crypto/pii"
export { keyFingerprint, openSecret, sealSecret } from "./crypto/secrets"
export { CanonicalJsonError, canonicalJson, canonicalJsonDeep } from "./crypto/canonical-json"
export {
  EnvelopeError,
  KEK_ID_PATTERN,
  createLocalKeyWrapper,
  kekFingerprint,
  parseKekList,
} from "./crypto/key-wrapper"
export type { EnvelopeErrorCode, KeyWrapper, WrappedKey } from "./crypto/key-wrapper"
export {
  ENVELOPE_VERSION,
  isSerializedEnvelope,
  needsRewrap,
  openEnvelope,
  openEnvelopeText,
  parseEnvelope,
  rewrapEnvelope,
  sealEnvelope,
  serializeEnvelope,
} from "./crypto/envelope"
export type { Envelope, EnvelopeContext } from "./crypto/envelope"

export { newWebhookSecret, signBody, signatureHeader } from "./signing/webhook"
export {
  SigningKeyError,
  ed25519KeyId,
  generateEd25519KeyPair,
  parsePublicKeys,
  parseSigningKey,
  privateKeyFromSeed,
  privateKeySeed,
  publicKeyFromRaw,
  rawPublicKey,
  signerFromPrivateKey,
} from "./signing/ed25519"
export type { Ed25519Signer } from "./signing/ed25519"
export { MemoryNonceStore, RedisNonceStore } from "./signing/nonce-store"
export type { NonceRedisClient, NonceStore } from "./signing/nonce-store"
export {
  DEFAULT_MAX_SKEW_SECONDS,
  DEFAULT_NONCE_TTL_SECONDS,
  SIGNED_REQUEST_HEADERS,
  SIGNED_REQUEST_SCHEME,
  bodyDigest,
  canonicalRequest,
  precheckSignedRequest,
  signRequest,
  verifySignedRequest,
} from "./signing/request"
export type {
  IncomingSignedRequest,
  RequestParts,
  SignRequestInput,
  SignedRequestErrorCode,
  VerifiedRequest,
  VerifyRequestOptions,
} from "./signing/request"
export {
  SIGNED_DOCUMENT_SCHEME,
  canonicalDocument,
  signDocument,
  verifyDocument,
} from "./signing/document"
export type { DocumentSignature, DocumentVerifyErrorCode } from "./signing/document"
export { SVIX_ID, SVIX_TOLERANCE_SECONDS, svixHeader, verifySvixSignature } from "./signing/svix"
export type { SvixSignedInput } from "./signing/svix"
export {
  RESEND_TAGS,
  parseResendEvent,
  recipientsOf,
  resendEvent,
  resendTagOf,
  suppressionOf,
} from "./email/resend-report"
export type { ResendEvent, ResendSuppression } from "./email/resend-report"

export { safeEqual } from "./security/timing-safe"
export { COMMON_PASSWORDS } from "./security/password/common"
export { MAX_PASSWORD, MIN_PASSWORD, passwordProblem } from "./security/password/policy"
export type { PasswordProblem } from "./security/password/policy"
export {
  PROOF_BURST,
  SCOPED_PROOF_CEILING,
  TOTP_CODE,
  USED_CODE_MS,
  WRONG_PROOF_LIMITS,
  countScopedWrongProof,
  countWrongProof,
  firstCodeUse,
  proofBurstExceeded,
  proofsLocked,
  scopedProofsLocked,
} from "./security/proofs"
export { STEP_UP_TTL_MS, checkStepUpProof, issueStepUpProof, stepUpKey } from "./security/step-up"
export {
  BASE_BITS,
  CHALLENGE_TTL_MS,
  MAX_BITS,
  checkChallenge,
  issueChallenge,
  solveChallenge,
  solves,
} from "./security/proof-of-work"
export type { Challenge, ChallengeCheck } from "./security/proof-of-work"
export {
  SIGN_IN_LOCK_POLICY,
  applyAttempt,
  createMemorySignInLockStore,
  createRedisSignInLockStore,
  lockFor,
  withSignInLockFallback,
} from "./security/sign-in-lock"
export type {
  LockRedisClient,
  SignInAttempt,
  SignInLockPolicy,
  SignInLockState,
  SignInLockStore,
} from "./security/sign-in-lock"
export { signInEmailOf, signInLockGuard } from "./security/sign-in-lock-guard"
export type {
  FinishingResponse,
  LockedEvent,
  SignInIdentity,
  SignInLockGuardOptions,
} from "./security/sign-in-lock-guard"
export type { StepUpCheck } from "./security/step-up"
export { REDACTED, isSensitiveKey, redactDeep, redactText } from "./logging/redact"
export { errorSummary } from "./logging/error-summary"
export { codeSummary, failureCode, keyMessage, loggableCode } from "./logging/failure-code"

// Ek C13 review L2: the SSRF address rule and the cancellable resolver (from the backend's safe-fetch)
export { isBlockedAddress } from "./http/address-policy"
export { raceAbort, systemResolver } from "./http/resolver"
export type { Resolver } from "./http/resolver"
export { authIdentityField, authRouteKind } from "./http/auth-routes"
export type { AuthRouteKind } from "./http/auth-routes"
export {
  HOST_COOKIE_PREFIX,
  assertSessionCookie,
  hasCookie,
  regenerateSession,
  rotateSessionAtSignIn,
  sessionCookieName,
  sessionCookieProblem,
} from "./http/session-cookie"
export type { SessionCookieConfig } from "./http/session-cookie"
export { HSTS_HEADER, REQUEST_ID_HEADER, SECURITY_HEADERS, isValidRequestId } from "./http/headers"
export { INTERNAL_ERROR_BODY, classifyDbMessage } from "./http/error-body"
export type { DbErrorKind } from "./http/error-body"
export {
  decodedSegment,
  isAmbiguousTarget,
  routePathKeepingCaseOf,
  routePathOf,
  targetPath,
} from "./http/path"

export { ipBucket } from "./rate-limit/ip"
export { perIpScale, retryAfterSeconds } from "./rate-limit/limits"
export type { Limit, RateLimitCheck, RateLimitProfile } from "./rate-limit/limits"
export { createMemoryStore, createRedisStoreWith, withFallback } from "./rate-limit/store"
export type {
  CountingRedisClient,
  FallbackOptions,
  RateLimitStore,
  WindowCount,
} from "./rate-limit/store"

export { createRedisClient } from "./redis/client"
export { tenantNamespace } from "./redis/namespace"
export { TAX_ID_KINDS, detectTaxIdKind, isValidTckn, isValidVkn, maskTaxId } from "./tr/tax-id"
export type { TaxIdKind } from "./tr/tax-id"
export { istanbulDateTime } from "./tr/date-time"
export {
  EnvValidationError,
  NODE_ENVS,
  SECRET_MIN_LENGTH,
  isBareOrigin,
  isHttpOrigin,
  isLocalEnv,
  isLoopbackUrl,
  key256,
  nodeEnv,
  originList,
  parseEnvWith,
  secret,
} from "./env"
