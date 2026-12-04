/** A sign-in page's address with a migration invite's key along (`?davet=`, F14 G6); as it is without one. */
export const withInvite = (href: string, invite: string | null): string =>
  invite ? `${href}?${new URLSearchParams({ davet: invite }).toString()}` : href
