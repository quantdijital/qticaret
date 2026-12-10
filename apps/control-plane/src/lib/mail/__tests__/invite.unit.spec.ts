import { enrolmentEmail, enrolmentLink, inviteEmail, inviteLink, ownerInviteEmail } from "../invite"
import { headerText } from "../transport"

describe("invitation e-mail", () => {
  it("puts the token after # so no access log or Referer sees it", () => {
    const link = inviteLink("tok.en-1", "https://ust.example.com/")

    expect(link).toBe("https://ust.example.com/invite#token=tok.en-1")
  })

  it("names the role and escapes the link in HTML", () => {
    const email = inviteEmail("a@quant.test", "finance", 'https://x.test/invite#token=a"<b>')

    expect(email.text).toContain("finans")
    expect(email.html).not.toContain('"<b>')
    expect(email.html).toContain("&quot;&lt;b&gt;")
    expect(email.template).toBe("cp.staff_invite")
  })

  it("sends a reset's enrolment link to its own page, the token after #", () => {
    const link = enrolmentLink("tok-1", "https://ust.example.com")
    const email = enrolmentEmail("a@quant.test", link)

    expect(link).toBe("https://ust.example.com/enrol#token=tok-1")
    expect(email.text).toContain(link)
    expect(email.template).toBe("cp.staff_enrol")
  })

  it("gives a new shop's owner the link and the panel's address, never a Mağaza No", () => {
    const link = "https://atolye.platform.example/invite#token=tok-1"
    const email = ownerInviteEmail(
      "sahip@atolye.example",
      "Atölye <Bıçak>",
      link,
      "https://atolye.platform.example"
    )

    expect(email.subject).toBe("Atölye <Bıçak> mağazanız hazır: yönetim paneline giriş")
    expect(email.text).toContain(link)
    expect(email.text).toContain("Yönetim panelinizin adresi: https://atolye.platform.example.")
    expect(email.text).not.toMatch(/Mağaza No|numara/)
    expect(email.html).toContain("Atölye &lt;Bıçak&gt;")
    expect(email.template).toBe("cp.owner_invite")
  })

  it("keeps a header on one line, without invisible characters", () => {
    expect(headerText("a\r\nBcc: x@y‮", 100)).toBe("a Bcc: x@y")
  })
})
