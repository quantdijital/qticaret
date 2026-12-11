import { useTranslation } from "react-i18next"
import { PageColumn, PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ColorModeCard } from "@/features/account/components/color-mode-card"
import { MfaCard } from "@/features/account/components/mfa-card"
import { ProfileCard } from "@/features/account/components/profile-card"
import { PushCard } from "@/features/account/components/push-card"
import { SessionsCard } from "@/features/account/components/sessions-card"
import { useMe } from "@/features/auth/api"
import { InstallCard } from "@/features/push/install-card"

/**
 * "Hesabım": one's own name, 2FA, light or dark, sessions and push
 * notifications; every member, whatever the role.
 */
export function AccountPage() {
  const { t } = useTranslation()
  const me = useMe()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("account.title")} description={t("account.text")} />
      <InstallCard />
      {me ? (
        <PageGrid>
          <PageColumn span={6}>
            <ProfileCard me={me} />
            <MfaCard me={me} />
          </PageColumn>
          <PageColumn span={6}>
            <ColorModeCard me={me} />
            <SessionsCard />
            <PushCard />
          </PageColumn>
        </PageGrid>
      ) : null}
    </div>
  )
}
