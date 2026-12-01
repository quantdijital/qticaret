import { smtpFailure } from "../../mail/smtp"
import { mailWarning } from "../owner-invite"

describe("an owner invitation that did not go", () => {
  it("tells a refused address from a mail server not reached", () => {
    const refused = smtpFailure(
      Object.assign(new Error("550 no such user"), {
        code: "EENVELOPE",
        command: "RCPT TO",
      })
    )
    const login = smtpFailure(Object.assign(new Error("535 Invalid login"), { code: "EAUTH" }))

    expect(mailWarning(refused)).toBe("provisioning.mail_rejected")
    expect(mailWarning(Object.assign(new Error("mail.smtp_address"), { code: "x" }))).toBe(
      "provisioning.mail_rejected"
    )
    expect(mailWarning(login)).toBe("provisioning.mail_failed")
    const sender = smtpFailure(
      Object.assign(new Error("553 sender refused"), { code: "EENVELOPE", command: "MAIL FROM" })
    )
    expect(mailWarning(sender)).toBe("provisioning.mail_failed")
    expect(mailWarning(new Error("mailpit answered 500"))).toBe("provisioning.mail_failed")
  })
})
