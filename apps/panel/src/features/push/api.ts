import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { AlertGroup } from "@/features/notifications/api"
import { sdk } from "@/lib/sdk"

/** One of the member's own devices, as their settings show it: never its subscription. */
export interface PushDevice {
  id: string
  kind: "web" | "fcm"
  label: string
  groups: AlertGroup[]
  last_seen_at: string
  created_at: string | null
}

/** `GET /admin/staff/me/push-devices` (adr/0094 §4). */
export interface MyPushDevices {
  /** Whether push works on this server (its VAPID pair is set). */
  enabled: boolean
  /** The server's public key a browser subscribes with; null while push is off. */
  public_key: string | null
  /** Whether the store app's push works on this server (its FCM account is set, adr/0094 §9). */
  fcm_enabled: boolean
  /** The alert groups the member's role sees: what a device may get. */
  groups: AlertGroup[]
  devices: PushDevice[]
}

/** A browser's subscription, as `PushSubscription.toJSON()` gives it. */
export interface PushSubscriptionBody {
  endpoint: string
  expirationTime?: number | null
  keys: { p256dh: string; auth: string }
}

export type TestOutcome = "sent" | "gone" | "failed"

const BASE = "/admin/staff/me/push-devices"
export const PUSH_DEVICES_KEY = ["push-devices", "me"] as const

export const myPushDevicesQuery = () =>
  queryOptions({
    queryKey: PUSH_DEVICES_KEY,
    queryFn: () => sdk.client.fetch<MyPushDevices>(BASE),
    staleTime: 30_000,
  })

/** This browser's subscription saved for the caller (again: renewed, its groups kept). */
export const registerPushDevice = (body: { subscription: PushSubscriptionBody; label: string }) =>
  sdk.client.fetch<{ device: PushDevice }>(BASE, { method: "POST", body })

/** The store app's FCM registration token and its phone (adr/0094 §9). */
export interface AppPushDeviceBody {
  kind: "fcm"
  token: string
  platform: "ios" | "android"
  label: string
}

/** This phone's FCM token saved for the caller (again: renewed, its groups kept). */
export const registerAppPushDevice = (body: AppPushDeviceBody) =>
  sdk.client.fetch<{ device: PushDevice }>(BASE, { method: "POST", body })

export function useRegisterPushDevice() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: registerPushDevice,
    onSuccess: () => client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY }),
  })
}

/** The alert groups one of the caller's devices gets. */
export function useSetPushGroups() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, groups }: { id: string; groups: AlertGroup[] }) =>
      sdk.client.fetch<{ device: PushDevice }>(`${BASE}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { groups },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY }),
  })
}

/** Removes one of the caller's devices: it gets no more pushes. */
export const removePushDevice = (id: string) =>
  sdk.client.fetch<{ id: string; deleted: boolean }>(`${BASE}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  })

export function useRemovePushDevice() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: removePushDevice,
    onSuccess: () => client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY }),
  })
}

/** A test push to one of the caller's devices (a few a quarter hour). */
export function useTestPush() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ sent: boolean; outcome: TestOutcome }>(
        `${BASE}/${encodeURIComponent(id)}/test`,
        { method: "POST", body: {} }
      ),
    // A device found gone was removed by the server
    onSuccess: (answer) => {
      if (answer.outcome === "gone") {
        void client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY })
      }
    },
  })
}
