/**
 * What customer messages say in English (docs/24 §3 E, E2), key for key
 * with the Turkish catalog in `texts.ts`; a return's and a booking's in
 * their own files. The team's own alerts (`staff*`) stay Turkish: the panel
 * is Turkish (docs/24 §3 A). A test holds every customer key here with the
 * same `{{values}}` as its Turkish twin.
 */
export const MESSAGE_TEXTS_EN: Readonly<Record<string, string>> = {
  "footer.unsubscribe": "I no longer want these messages",
  "footer.stock":
    "You received this e-mail because you asked {{shop}} to tell you when a product is back in stock.",
  "footer.order": "This e-mail was sent about your order at {{shop}}.",
  "footer.account": "This e-mail was sent about your {{shop}} account.",
  "footer.gift_card": "This e-mail was sent about a gift card bought for you at {{shop}}.",
  "gift_card.subject": "Your {{shop}} gift card",
  "gift_card.subject_from": "{{sender}} sent you a {{shop}} gift card",
  "gift_card.preheader": "Your code is in this e-mail; use it when you shop at {{shop}}.",
  "gift_card.heading": "{{name}}, you have a gift card",
  "gift_card.greeting": "Hello",
  "gift_card.intro": "Your gift card to use at {{shop}} is below.",
  "gift_card.intro_from": "{{sender}} sent you a gift card to use at {{shop}}.",
  "gift_card.message": "Message",
  "gift_card.card": "Gift card worth {{value}}",
  "gift_card.how_to":
    "Enter the code in the gift card field at checkout and the amount comes off your order. The card does not expire; you can use any remaining balance on later orders.",
  "gift_card.shop": "Start shopping",
  "gift_card.keep_safe": "Do not share the code with anyone: whoever knows it can use the card.",
  "footer.commercial":
    "You received this e-mail because you agreed to commercial messages from {{shop}}. You can withdraw your consent at any time from your account or by writing to {{contact}}.",
  "campaign.test_subject": "[Test] {{subject}}",
  "campaign.test_sms": "[Test] {{text}}",
  "campaign.mersis": "MERSIS {{mersis}}",
  "design.coupon": "Discount code",
  "announcement.button": "Go to the shop",
  "announcement.sms": "{{shop}}: {{title}} {{body}} To opt out, contact the shop.",
  "order.subtotal": "Subtotal",
  "order.shipping": "Shipping",
  "order.discount": "Discount",
  "order.total": "Total",
  "order.address": "Delivery address",
  "order.view": "View order",
  "order.addon": "{{label}}: {{value}}",
  "order.addon_paid": "{{label}}: {{value}} (+{{amount}})",
  "order.non_withdrawable": "Personalised item: no right of withdrawal",
  "consent_confirm.subject": "Confirm your consent to marketing messages",
  "consent_confirm.preheader": "{{shop}} is asking before sending you marketing messages.",
  "consent_confirm.intro":
    "Consent to {{shop}}'s marketing and offer messages was given for this address. If it was you, confirm it with the button below.",
  "consent_confirm.button": "Confirm my consent",
  "consent_confirm.ignore":
    "If you did not make this request, ignore this message; you will not receive marketing messages unless you confirm.",
  "consent_confirm.sms":
    "{{shop}}: Consent to marketing SMS was given. To confirm: {{url}} If it wasn't you, ignore this.",
  "consent_revoke.subject": "Confirm withdrawing your consent to marketing messages",
  "consent_revoke.intro":
    "A request was made to withdraw this address's consent to {{shop}}'s marketing messages. If it was you, confirm it with the button below.",
  "consent_revoke.button": "Withdraw my consent",
  "consent_revoke.sms":
    "{{shop}}: A request was made to withdraw your marketing SMS consent. To confirm: {{url}}",
  "stock_confirm.subject": "Confirm your stock alert",
  "stock_confirm.preheader": "Shall {{shop}} let you know when the product is back in stock?",
  "stock_confirm.heading": "Confirm your stock alert",
  "stock_confirm.intro":
    "You asked us to let you know when {{product}} is back in stock. Click the button below to confirm.",
  "stock_confirm.button": "Confirm alert",
  "stock_confirm.ignore":
    "If you did not make this request, ignore this e-mail; you will not receive stock messages unless you confirm.",
  "back_in_stock.subject": "{{product}} is back in stock",
  "back_in_stock.preheader": "News from {{shop}}: the product you were waiting for is here.",
  "back_in_stock.heading": "{{product}} is back in stock",
  "back_in_stock.intro":
    "{{product}}, which you were waiting for, is on sale again. Stock may be limited.",
  "back_in_stock.button": "Go to product",
  "back_in_stock.once":
    "This alert is sent once; you will not get another message about this product.",
  "cart_reminder.subject": "The items in your cart are waiting for you",
  "cart_reminder.preheader": "{{shop}} has kept your cart for you.",
  "cart_reminder.heading": "{{name}}, don't forget your cart",
  "cart_reminder.intro": "The items you added to your cart at {{shop}} are still waiting for you.",
  "cart_reminder.button": "Back to my cart",
  "cart_reminder.note":
    "The link is valid for {{days}} days and opens your cart once. Prices and stock are shown as they are when you return.",
  "order_invoiced.subject": "Your invoice is ready (#{{number}})",
  "order_invoiced.preheader": "The invoice for your {{shop}} order has been issued.",
  "order_invoiced.heading": "{{name}}, your invoice is ready",
  "order_invoiced.intro":
    "The {{document}} invoice for your order #{{number}} has been issued with number {{invoice}}. You can download it from your order page.",
  "order_invoiced.button": "View invoice",
  "order_note.subject": "A note about your order (#{{number}})",
  "order_note.preheader": "{{shop}} has written to you about your order.",
  "order_note.heading": "{{name}}, we have a note about your order",
  "order_note.intro": "A note from the {{shop}} team about your order #{{number}}:",
  "order_note.button": "View my order",
  "order_link.subject": "The link to your order (#{{number}})",
  "order_link.preheader": "View your {{shop}} order.",
  "order_link.heading": "{{name}}, here is your order",
  "order_link.intro":
    "To view, cancel or request a return for your order #{{number}}, click the button below. The link is valid for {{days}} days.",
  "order_link.ignore":
    "If you did not ask for this link, ignore this e-mail; it was sent to this address only.",
  "bank.title": "Bank transfer details",
  "bank.holder": "Account holder: {{holder}}",
  "bank.bank": "Bank: {{bank}}",
  "bank.iban": "IBAN: {{iban}}",
  "bank.reference": "Reference: #{{number}}",
  "order_placed.subject": "We've received your order (#{{number}})",
  "order_placed.preheader": "{{shop}} has received your order.",
  "order_placed.heading": "{{name}}, thank you for your order",
  "order_placed.intro": "We've received your order #{{number}}. We'll let you know when it ships.",
  "order_placed.intro_unshipped": "We've received your order #{{number}}. Its details are below.",
  "order_placed.bank_transfer":
    "To prepare your order, send the payment of {{total}} to the account below and write your order number as the reference.",
  "order_placed.bank_deadline":
    "Pay by: {{deadline}}. If the payment does not arrive, the order is cancelled.",
  "order_placed.cod": "You will pay ({{total}}) to the courier when your order is delivered.",
  "order_placed.contracts":
    "The distance sales contract and pre-contract information form you accepted are on your order page; you can open and save them at any time.",
  "parcel.title": "Shipment",
  "parcel.contents": "Items in the parcel",
  "parcel.carrier": "Carrier: {{carrier}}",
  "parcel.tracking": "Tracking number: {{number}}",
  "parcel.follow": "Track your parcel",
  "order_shipped.subject": "Your order has shipped (#{{number}})",
  "order_shipped.preheader": "{{shop}} has sent your order on its way.",
  "order_shipped.heading": "{{name}}, your order is on its way",
  "order_shipped.intro": "Your order #{{number}} has been handed to the carrier.",
  "order_shipped.sms": "{{shop}}: Your order #{{number}} is on its way with {{carrier}}.",
  "order_shipped.sms_link":
    "{{shop}}: Your order #{{number}} is on its way with {{carrier}}. Track: {{url}}",
  "order_delivered.subject": "Your order has been delivered (#{{number}})",
  "order_delivered.preheader": "Your {{shop}} order has reached you.",
  "order_delivered.heading": "{{name}}, your order has been delivered",
  "order_delivered.intro": "Your order #{{number}} has been delivered. Enjoy it.",
  "order_delivered.returns":
    "If something is wrong, you can open a return or exchange request from the order page in your account within 14 days of delivery.",
  "migration_invite.subject": "{{shop}} has a new home: open your account",
  "migration_invite.preheader": "Your previous orders are waiting for you in the new shop.",
  "migration_invite.heading": "Our shop has moved",
  "migration_invite.intro":
    "{{shop}} has moved to a new platform. As you have shopped with us before, we invite you to open your account here.",
  "migration_invite.orders":
    "When you open your account with the same e-mail address, your previous orders and addresses appear in it.",
  "migration_invite.button": "Open my account",
  "migration_invite.password":
    "For your security your old password was not moved; you will set a new one when you open your account.",
  "migration_invite_sign_in.subject": "Bring your previous orders to your account",
  "migration_invite_sign_in.preheader": "Signing in is all it takes.",
  "migration_invite_sign_in.heading": "Our shop has moved",
  "migration_invite_sign_in.intro":
    "Our shop has moved to a new platform. To bring your previous orders and addresses to your account, simply sign in.",
  "migration_invite_sign_in.button": "Sign in",
  "password_reset.subject": "Reset your password",
  "password_reset.preheader": "A password reset link for your {{shop}} account.",
  "password_reset.heading": "Password reset request",
  "password_reset.intro":
    "We received a request to reset the password for your {{shop}} account. The link below is valid for 15 minutes.",
  "password_reset.button": "Reset my password",
  "password_reset.ignore":
    "If you did not make this request, ignore this e-mail; your password will not change.",
  "verify_email.subject": "Verify your e-mail address",
  "verify_email.preheader": "Your {{shop}} verification code.",
  "verify_email.heading": "Verify your e-mail address",
  "verify_email.intro": "Verify your e-mail address to complete your {{shop}} account.",
  "verify_email.button": "Verify my e-mail",
  "verify_email.code_hint":
    "If the button does not open, paste this code into the verification page:",
  "verify_email.code_title": "Verification code",
  "verify_email.expires": "The code is valid until {{at}}.",
  "verify_email.ignore": "If you did not make this request, ignore this e-mail.",
  "payment_failed.subject": "Your payment could not be completed",
  "payment_failed.preheader": "Your {{shop}} order has not been placed yet.",
  "payment_failed.heading": "{{name}}, your payment could not be completed",
  "payment_failed.intro":
    "Your payment of {{total}} was not approved by your bank or the payment provider; your order was not placed and no money was taken from your card. Your cart is still there, so you can try again.",
  "payment_failed.button": "Back to cart",
  "payment_failed.note":
    "If the problem continues, try another card or payment method, or contact your bank.",
  "order_placed.sms":
    "{{shop}}: We've received your order #{{number}}. Total {{total}}. Thank you.",
  "payment_link.subject": "{{shop}}: your order is ready ({{number}})",
  "payment_link.preheader": "Total {{total}}; your payment link is in this e-mail.",
  "payment_link.heading": "{{name}}, your order is ready",
  "payment_link.intro":
    "The items of order {{number}} prepared for you at {{shop}} are below. You can pay securely via the link.",
  "payment_link.discount": "Discount",
  "payment_link.total": "Total",
  "payment_link.button": "Go to payment",
  "payment_link.note":
    "The link is valid for {{validity}}. If you did not ask for this order, ignore this e-mail.",
  "payment_link.sms":
    "{{shop}}: Your order is ready, total {{total}}. Payment link (valid for {{validity}}): {{url}}",
  "payment_link.hours": "{{count}} hours",
  "payment_link.days": "{{count}} days",
}
