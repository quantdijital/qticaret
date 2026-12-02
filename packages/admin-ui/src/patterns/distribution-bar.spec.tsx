import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { DistributionBar } from "./distribution-bar"

describe("DistributionBar", () => {
  const portions = [
    { key: "healthy", label: "Sağlıklı", value: 30, tone: "success" as const },
    { key: "failing", label: "Yanıt vermiyor", value: 0, tone: "warning" as const },
    { key: "unhealthy", label: "Sağlıksız", value: 2, tone: "danger" as const },
  ]

  it("names every part with its count, so colour never carries it alone", () => {
    render(<DistributionBar label="Sağlık" portions={portions} />)
    expect(
      screen.getByRole("img", { name: "Sağlık: Sağlıklı 30, Yanıt vermiyor 0, Sağlıksız 2" })
    ).toBeInTheDocument()
    expect(screen.getByText("Yanıt vermiyor")).toBeInTheDocument()
  })

  it("wraps only the parts that hold something (a link to their list)", () => {
    render(
      <DistributionBar
        label="Sağlık"
        portions={portions}
        wrap={(portion, children) => <a href={`#${portion.key}`}>{children}</a>}
      />
    )
    expect(screen.getAllByRole("link")).toHaveLength(2)
  })
})
