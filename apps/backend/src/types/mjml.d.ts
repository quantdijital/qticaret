// mjml@5 ships no types: the one call we make (docs/27 M3, lib/email-design/render.ts)
declare module "mjml" {
  interface MjmlError {
    line: number
    message: string
    tagName: string
    formattedMessage: string
  }
  interface MjmlOptions {
    validationLevel?: "strict" | "soft" | "skip"
    fonts?: Record<string, string>
    keepComments?: boolean
    beautify?: boolean
    minify?: boolean
    ignoreIncludes?: boolean
  }
  function mjml2html(
    input: string,
    options?: MjmlOptions
  ): Promise<{ html: string; errors: MjmlError[] }>
  export = mjml2html
}
