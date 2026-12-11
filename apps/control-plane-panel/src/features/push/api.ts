import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"

/** The control plane's push groups (lib/cp-push/groups.ts), in its order. */
export const PUSH_GROUPS = ["operations", "health", "billing", "support"] as const
export type PushGroup = (typeof PUSH_GROUPS)[number]

/** One of the member's own devices, as their account page shows it: never its subscription. */
export interface PushDevice {
  id: string
  label: string
  groups: PushGroup[]
  last_seen_at: string
  created_at: string | null
}

/** `GET /admin/cp/me/push-devices` (adr/0094 Ek 2026-12-11). */
export interface MyPushDevices {
  /** Whether push works on this server (its VAPID pair is set). */
  enabled: boolean
  /** The server's public key a browser subscribes with; null while push is off. */
  public_key: string | null
  /** The push groups the member's role sees: what a device may get. */
  groups: PushGroup[]
  devices: PushDevice[]
}

/** A browser's subscription, as `PushSubscription.toJSON()` gives it. */
export interface PushSubscriptionBody {
  endpoint: string
  expirationTime?: number | null
  keys: { p256dh: string; auth: string }
}

export type TestOutcome = "sent" | "gone" | "failed"

export const PUSH_DEVICES_PATH = "/admin/cp/me/push-devices"
export const PUSH_DEVICES_KEY = ["push-devices", "me"] as const

const devicePath = (id: string) => `${PUSH_DEVICES_PATH}/${encodeURIComponent(id)}`

export const myPushDevicesQuery = () =>
  queryOptions({
    queryKey: PUSH_DEVICES_KEY,
    queryFn: () => api<MyPushDevices>(PUSH_DEVICES_PATH),
    staleTime: 30_000,
  })

/** This browser's subscription saved for the caller (again: renewed, its groups kept). */
export const registerPushDevice = (body: { subscription: PushSubscriptionBody; label: string }) =>
  api<{ device: PushDevice }>(PUSH_DEVICES_PATH, { method: "POST", body })

export function useRegisterPushDevice() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: registerPushDevice,
    onSuccess: () => client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY }),
  })
}

/** The push groups one of the caller's devices gets (a POST on the device: the route table has no PATCH). */
export function useSetPushGroups() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, groups }: { id: string; groups: PushGroup[] }) =>
      api<{ device: PushDevice }>(devicePath(id), { method: "POST", body: { groups } }),
    onSuccess: () => client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY }),
  })
}

/** Removes one of the caller's devices: it gets no more pushes. */
export const removePushDevice = (id: string) =>
  api<{ id: string; deleted: boolean }>(devicePath(id), { method: "DELETE" })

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
      api<{ sent: boolean; outcome: TestOutcome }>(`${devicePath(id)}/test`, {
        method: "POST",
        body: {},
      }),
    // A device found gone was removed by the server
    onSuccess: (answer) => {
      if (answer.outcome === "gone") {
        void client.invalidateQueries({ queryKey: PUSH_DEVICES_KEY })
      }
    },
  })
}
