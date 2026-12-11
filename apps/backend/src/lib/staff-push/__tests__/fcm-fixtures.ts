import { generateKeyPairSync } from "node:crypto"

/** A throwaway RSA key and a service account's key file around it: never a real account. */
export const FCM_KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 })

export const FCM_KEY_FILE = {
  // A generated test key (above), not a real account (Semgrep reads the shape alone)
  // nosemgrep: generic.secrets.security.detected-google-gcm-service-account.detected-google-gcm-service-account
  type: "service_account",
  project_id: "qt-test-project",
  private_key_id: "a".repeat(40),
  private_key: FCM_KEYS.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  client_email: "push-sender@qt-test-project.iam.gserviceaccount.com",
  client_id: "1234567890",
  token_uri: "https://oauth2.googleapis.com/token",
}

export const base64Of = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString("base64")

/** The variable as the control plane passes it. */
export const FCM_ENV = { STAFF_PUSH_FCM_SERVICE_ACCOUNT: base64Of(FCM_KEY_FILE) }

/** An app registration token's shape (not a real one). */
export const FCM_TOKEN = `dGVzdC10b2tlbg:APA91b${"x".repeat(140)}`
