/**
 * Face ID / Touch ID / fingerprint in the store app (adr/0094 §9), with
 * the device's passcode as the way out when the biometry fails or is not
 * set up. Used by the app lock only.
 *
 * TODO(adr/0094 Ek §4): step-up ("Face ID ile onayla" in the reauth
 * dialog) needs a secret that Face ID unlocks from the Keychain and the
 * server accepts as a proof; the server has no such path yet (a later,
 * separate decision). Until then the dialog keeps the password and 2FA
 * code (lib/reauth.ts); nothing here may stand in for a proof.
 */

/** The device's way of knowing its owner, for the setting's label. */
export type BiometryKind = "faceId" | "touchId" | "fingerprint" | "face" | "iris" | "none"

export interface DeviceSecurity {
  kind: BiometryKind
  /** A biometry is set up and usable. */
  biometry: boolean
  /** A passcode is set: the lock can always be opened with it. */
  passcode: boolean
}

export type VerifyOutcome = "ok" | "cancelled" | "failed" | "unavailable"

export interface VerifyTexts {
  reason: string
  cancel: string
}

const plugin = () => import("@aparajita/capacitor-biometric-auth")

export async function deviceSecurity(): Promise<DeviceSecurity> {
  const { BiometricAuth, BiometryType } = await plugin()
  const result = await BiometricAuth.checkBiometry()
  const kinds: Record<number, BiometryKind> = {
    [BiometryType.faceId]: "faceId",
    [BiometryType.touchId]: "touchId",
    [BiometryType.fingerprintAuthentication]: "fingerprint",
    [BiometryType.faceAuthentication]: "face",
    [BiometryType.irisAuthentication]: "iris",
  }
  return {
    kind: result.isAvailable ? (kinds[result.biometryType] ?? "none") : "none",
    biometry: result.isAvailable,
    passcode: result.deviceIsSecure,
  }
}

/** Whether the device can prove its owner at all: a biometry or a passcode. */
export const canVerify = (security: DeviceSecurity) => security.biometry || security.passcode

/** Asks the device for its owner; never throws. */
export async function verifyOwner(texts: VerifyTexts): Promise<VerifyOutcome> {
  const { BiometricAuth, BiometryErrorType } = await plugin()
  try {
    await BiometricAuth.authenticate({
      reason: texts.reason,
      cancelTitle: texts.cancel,
      allowDeviceCredential: true,
      androidTitle: texts.reason,
    })
    return "ok"
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (
      code === BiometryErrorType.userCancel ||
      code === BiometryErrorType.appCancel ||
      code === BiometryErrorType.systemCancel
    ) {
      return "cancelled"
    }
    if (
      code === BiometryErrorType.biometryNotAvailable ||
      code === BiometryErrorType.biometryNotEnrolled ||
      code === BiometryErrorType.noDeviceCredential ||
      code === BiometryErrorType.passcodeNotSet
    ) {
      return "unavailable"
    }
    return "failed"
  }
}
