import { reportedAddress } from "../report-address"

describe("an old-site address in the migration report", () => {
  it.each([
    ["credentials", "https://user:pass@eski.example.com/a.jpg", "https://eski.example.com/a.jpg"],
    ["a query", "https://eski.example.com/a.jpg?token=abc&ver=2", "https://eski.example.com/a.jpg"],
    ["a fragment", "https://eski.example.com/a.jpg#x", "https://eski.example.com/a.jpg"],
    ["a port and path kept", "http://127.0.0.1:4100/up/a.png", "http://127.0.0.1:4100/up/a.png"],
    ["no URL at all", "/up/a.png?sig=1#y", "/up/a.png"],
  ])("leaves out %s", (_label, address, expected) => {
    expect(reportedAddress(address)).toBe(expected)
  })
})
