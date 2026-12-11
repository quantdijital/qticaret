import { useTranslation } from "react-i18next"
import { SettingsTabs } from "@/features/settings/components/settings-tabs"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { useCan, useSupportSession } from "@/features/auth/api/staff"
import { FraudBlocksCard } from "@/features/settings/components/fraud-blocks-card"
import { FraudRulesCard } from "@/features/settings/components/fraud-rules-card"
import { PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { spanOf } from "@qticaret/admin-ui/lib/page-spans"
import { MyMfaCard } from "@/features/settings/components/my-mfa-card"
import { MyProfileCard } from "@/features/settings/components/my-profile-card"
import { MySignInCard } from "@/features/settings/components/my-sign-in-card"
import { MyPushCard } from "@/features/settings/components/my-push-card"
import { MySummaryEmailCard } from "@/features/settings/components/my-summary-email-card"
import { SupportAccessCard } from "@/features/settings/components/support-access-card"
import { TeamMfaCard } from "@/features/settings/components/team-mfa-card"
import { TeamSection } from "@/features/settings/components/team-section"
import { AppLockCard } from "@/features/native/app-lock-card"

/**
 * Settings > Security (F12.6, adr/0040; F15.6, adr/0044), in tabs (the
 * owner, 2026-10-31): one's own account (profile, sign-in address and
 * password, sessions, 2FA; the owner, 2026-11-06); the team, its members and
 * invitations (the owner, 2026-11-23: Ekip is a tab here) and whether it must use 2FA; when
 * an order is held for review and who the shop turns away (owner and admin).
 */
export function SecurityPage() {
  const { t } = useTranslation()
  const fraud = useCan("fraud")
  const team = useCan("team")
  // The support switch and its sessions are the owner's (`security`); a support session has
  // no account of its own to show (adr/0061 Ek "Destek erişimi")
  const owner = useCan("security")
  const support = useSupportSession() !== null
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("settings.security.title")}
        description={t("settings.security.description")}
      />
      <SettingsTabs
        label={t("settings.security.title")}
        tabs={[
          ...(support
            ? []
            : [
                {
                  key: "account",
                  label: t("settings.security.tabs.account"),
                  content: (
                    <PageGrid>
                      <MyProfileCard className={spanOf(12)} />
                      <MySignInCard className={spanOf(6)} />
                      <MyMfaCard className={spanOf(6)} />
                      {/* The store app's lock, on this device only (adr/0094 §9) */}
                      <AppLockCard className={spanOf(12)} />
                      <MySummaryEmailCard className={spanOf(12)} />
                      <MyPushCard className={spanOf(12)} />
                    </PageGrid>
                  ),
                },
              ]),
          {
            key: "team",
            label: t("settings.security.tabs.team"),
            // The members and invitations for those who may see them (adr/0040), as Ekip was
            content: (
              <>
                {team ? <TeamSection /> : null}
                <TeamMfaCard />
              </>
            ),
          },
          {
            key: "fraud",
            label: t("settings.security.tabs.fraud"),
            content: (
              <>
                <FraudRulesCard />
                {fraud ? <FraudBlocksCard /> : null}
              </>
            ),
          },
          ...(owner
            ? [
                {
                  key: "support",
                  label: t("settings.security.tabs.support"),
                  content: <SupportAccessCard />,
                },
              ]
            : []),
        ]}
      />
    </div>
  )
}
