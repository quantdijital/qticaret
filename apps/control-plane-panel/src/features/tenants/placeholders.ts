/**
 * The examples a shop's fields show (docs/18 §9: a value or a format,
 * never the label again), shared by the new-shop wizard and the shop
 * page's dialogs; keys under `common.placeholder`.
 */
export const COMPANY_PLACEHOLDERS = {
  legal_name: "common.placeholder.legalName",
  tax_office: "common.placeholder.taxOffice",
  tax_number: "common.placeholder.taxNumber",
  tckn: "common.placeholder.tckn",
  address_line: "common.placeholder.addressLine",
  district: "common.placeholder.district",
  city: "common.placeholder.city",
  postal_code: "common.placeholder.postalCode",
} as const

export const CONTACT_PLACEHOLDERS = {
  name: "common.placeholder.personName",
  email: "common.placeholder.email",
  phone: "common.placeholder.phone",
} as const
