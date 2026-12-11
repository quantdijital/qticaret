/** English texts of the API's error keys; the same keys as `tr.ts`. */
export const SERVER_ERROR_MESSAGES_EN: Readonly<Record<string, string>> = {
  "async_job.already_running": "One of these jobs is already queued or running.",
  "async_job.input_invalid": "The job's options are not valid.",
  "async_job.cancelled": "The job was cancelled.",
  "async_job.not_open": "The job has already finished; it cannot be cancelled.",
  "async_job.not_queued": "The job has already started.",
  "async_job.not_yours": "Only whoever started this job, or the shop's owner, can cancel it.",
  "async_job.result_unavailable": "This job has no result to download, or it expired.",
  "async_job.unknown": "Job not found.",
  "async_job.type_unknown": "There is no such job type.",
  "audit_log.kind_invalid": "The entry kind is not valid.",
  "sample_catalog.not_for_sale":
    "This is a sample product; it shows in the store but cannot be bought.",
  "sample_catalog.unknown": "This sector pack has no sample content.",
  "sample_catalog.pack_not_applied": "This sector pack was not applied to your store.",
  "sample_catalog.already_loaded": "This sample content is already loaded.",
  "sample_catalog.loading": "The sample content is loading; try again once it is done.",
  "sample_catalog.busy":
    "The sample content is being loaded or removed right now; try again in a moment.",
  "sample_catalog.metadata_reserved": "Sample content marks are set by the store only.",
  "sample_catalog.booked_meanwhile":
    "A sample product was booked or ordered meanwhile; refresh the list and try again.",
  "billing_profile.unknown": "This customer has no billing details.",
  "billing_profile.tax_id_invalid": "The tax or national ID number is not valid.",
  "billing_profile.tax_office_required": "Enter the tax office.",
  "bank_transfer.not_configured":
    "The shop has not turned on bank transfer or entered its account.",
  "bank_transfer.iban_invalid":
    "The IBAN is not valid. Check the 26-character IBAN starting with TR.",
  "bank_transfer.incomplete":
    "Turning on bank transfer needs the account holder, the bank name and the IBAN.",
  "payments.return_urls_required": "Card payments need return addresses.",
  "payments.return_urls_unexpected": "This way to pay takes no return addresses.",
  "cart.metadata_reserved": "This line detail is set by the shop only.",
  "cart.sales_channel_refused": "This cart cannot be completed in this storefront.",
  "bank_transfer.not_this_order": "This order was not paid by bank transfer.",
  "bank_transfer.order_canceled": "A cancelled order's transfer cannot be confirmed.",
  "notifications.read_target": "Choose the notifications to mark read, or mark them all.",
  "orders.cancel_after_packing":
    "An order packed or shipped cannot be cancelled; once it arrives, ask for a return.",
  "orders.cancel_contact_shop":
    "An order paid by bank transfer cannot be cancelled here; contact the shop to cancel it and get the money back.",
  "orders.gift_card_used":
    "A gift card from this order has been used, so the order cannot be cancelled; contact the shop about a refund.",
  "orders.ship_canceled_refund":
    "This order's cancellation has already been refunded; it cannot be shipped. Cancel the order.",
  "orders.edit_nothing": "Nothing was chosen to change.",
  "orders.edit_items_invalid": "The edited lines are not this order's, or one was chosen twice.",
  "orders.edit_after_packing": "An order packed, shipped or cancelled cannot be edited.",
  "orders.edit_invoiced":
    "This order's invoice is issued or on its way; the order can no longer be edited.",
  "orders.billing_invoiced":
    "This order's invoice is issued or on its way; its billing address can no longer be changed.",
  "orders.edit_payment_unsupported":
    "This order's lines cannot be edited: only orders paid by card can. For cash on delivery and bank transfer, cancel the order and place a new one.",
  "orders.edit_difference_changed":
    "The edit's price difference changed; refresh the preview and try again.",
  "orders.edit_difference_due":
    "The shopper owes a difference; collect it and tick it before saving.",
  "orders.edit_price_kurus": "A price may have at most two decimals.",
  "orders.use_order_edit": "Orders are edited from the edit dialog on the order page only.",
  "orders.ship_items_invalid":
    "The chosen lines do not match what is left to ship: at most what is left of each line can go.",
  "orders.tracking_invalid":
    "Invalid tracking: a carrier name, a 4–40 character tracking number and an https link.",
  "orders.nothing_to_deliver": "No parcel of the shop's own delivery waits to be delivered.",
  "orders.deliver_failed": "The order could not be marked delivered; try again on its page.",
  "orders.wholesaler_filter_denied": "Only the shop owner and admins can filter by wholesaler.",
  "orders.range_invalid":
    "Invalid date range: days as YYYY-MM-DD, and the start cannot come after the end.",
  "orders.note_unknown": "Note not found; it may have been removed.",
  "orders.note_not_yours": "Only the note's author or the shop owner can remove it.",
  "orders.note_empty": "A note cannot be empty.",
  "orders.note_too_long": "A note can be at most 2000 characters.",
  "orders.ship_failed": "The order could not be shipped; try again from its page.",
  "orders.payment_awaited":
    "The order's payment has not come yet; it can be shipped once the transfer is confirmed.",
  "cash_on_delivery.disabled": "The shop does not offer cash on delivery.",
  "cash_on_delivery.over_limit": "An order of this amount cannot be paid on delivery.",
  "cash_on_delivery.shipping_unsupported":
    "The chosen courier does not collect on delivery; pick another to pay at the door.",
  "cash_on_delivery.fee_line_locked":
    "The cash on delivery fee cannot be changed in the cart; pick another way to pay.",
  "cash_on_delivery.fee_mismatch": "The cash on delivery fee changed; start the payment again.",
  "cash_on_delivery.fee_invalid": "A share is at most 100%.",
  "chargebacks.order_unpaid":
    "This order has no captured card payment; no chargeback can be recorded.",
  "chargebacks.changed": "The record changed meanwhile; refresh and try again.",
  "chargebacks.amount_exceeds_paid": "The disputed amount cannot exceed what was paid.",
  "chargebacks.amount_invalid": "Enter the amount with at most two decimals.",
  "chargebacks.already_open": "This payment already has an open chargeback.",
  "chargebacks.transition_invalid":
    "The chargeback cannot move to this state; a closed one does not reopen.",
  "chargebacks.unknown": "Chargeback not found.",
  "brands.description_invalid":
    "The description is too long or holds characters that cannot be used.",
  "brands.logo_unknown": "Choose the logo from the media library: it must be an image there.",
  "brands.name_invalid": "Enter the brand's name (120 characters at most).",
  "brands.name_taken": "A brand with this name already exists.",
  "brands.unknown": "Brand not found.",
  "popups.unknown": "Pop-up not found.",
  "popups.text_invalid":
    "The text is too long or holds characters that cannot be used (plain text; the body at most 500 characters and 8 lines).",
  "popups.link_invalid":
    "The link must be a path on the shop (starting with /) or an https address.",
  "popups.promotion_required": "Choose a discount for a campaign pop-up.",
  "popups.promotion_not_allowed": "Only a campaign pop-up takes a discount.",
  "popups.promotion_unknown": "The chosen discount was not found.",
  "popups.button_incomplete": "Give the button both its words and its link, or leave both empty.",
  "popups.button_link_not_allowed":
    "A newsletter pop-up's button sends the form; it takes no link.",
  "popups.pages_required": "Choose at least one kind of page for the pop-up.",
  "popups.trigger_value_invalid":
    "The delay must be 0 to 120 seconds, the scroll share 1 to 100 percent.",
  "popups.frequency_days_required": "Enter every how many days it shows (1–365).",
  "popups.dates_invalid": "The end must come after the start.",
  "popups.image_unknown": "The picture must come from the media library: an image in the library.",
  "bulk_edit.addon_template_unknown": "The chosen add-on template was not found.",
  "bulk_edit.alt_not_filled":
    "Some images' alt text could not be written; add it on the product page.",
  "bulk_edit.category_unknown": "The chosen category was not found.",
  "bulk_edit.cost_out_of_range": "The new cost is over the limit.",
  "bulk_edit.no_cost": "Its variants have no cost; enter one before changing it by a percent.",
  "bulk_edit.no_location": "No default warehouse is set for stock.",
  "bulk_edit.no_price": "Its variants have no TRY price; enter a price first.",
  "bulk_edit.price_out_of_range": "The new price would fall below zero or pass the limit.",
  "bulk_edit.product_missing": "Product not found; it may have been deleted.",
  "bulk_edit.sale_out_of_range":
    "The amount off is equal to or more than a variant's regular price.",
  "bulk_edit.sale_refused": "The sale price could not be applied to this product.",
  "bulk_edit.stock_negative": "The new stock would fall below zero.",
  "bulk_edit.stock_out_of_range": "The new stock would pass the limit.",
  "bulk_edit.stock_untracked": "This product's stock is not tracked.",
  "bulk_edit.tag_unknown": "There is no tag with this name.",
  "cart.address_required": "An address is needed to complete the order.",
  "cart.insufficient_stock": "There are not as many of this item in stock as you asked for.",
  "cart.max_quantity": "At most {limit} of {title} can be bought in one order.",
  "cart.out_of_stock":
    "This item just sold out: {{name}}. Remove it from your cart or lower its quantity.",
  "cart.shipping_changed":
    "The shipping price changed with your basket; choose shipping again and retry.",
  "cart.shipping_not_needed": "Nothing in the cart needs shipping; remove the shipping method.",
  "catalog_import.attribute_invalid":
    "The value does not fit this attribute (one of its options, a number or Yes/No).",
  "catalog_import.attribute_required": "A required attribute of the template is empty.",
  "catalog_import.attribute_unknown": "The product's template has no such attribute.",
  "catalog_import.brand_unknown": "No brand has this handle.",
  "catalog_import.vat_unknown":
    "No VAT rate has this name or percentage; write its name as the VAT rates screen lists it (e.g. KDV %10) or its percentage (e.g. 10).",
  "catalog_import.vat_ambiguous":
    "Several VAT rates have this percentage; write the rate's name as the VAT rates screen lists it.",
  "catalog_import.category_unknown": "One of the categories has no such handle.",
  "catalog_import.collection_unknown": "No collection has this handle.",
  "catalog_import.column_repeated": "This column is in the file twice; the second was not read.",
  "catalog_import.columns_missing":
    'The file has no "Tanıtıcı" or "Ürün adı" column; use the template.',
  "catalog_import.dimension_invalid":
    "A measurement is zero or a positive number (3 decimals at most).",
  "catalog_import.handle_exists":
    'A product already has the handle made from this title; fill in "Tanıtıcı" to update it.',
  "catalog_import.handle_invalid":
    "A handle holds only lowercase letters, digits and hyphens (e.g. ceramic-mug).",
  "catalog_import.handle_or_title_required": "The row has neither a handle nor a product name.",
  "catalog_import.handle_repeated":
    "Two rows without a handle have the same product name; give them handles.",
  "catalog_import.no_location":
    "The shop has no default warehouse, so stock cannot be written. Add one under Settings > Warehouses.",
  "catalog_import.no_measures": "No measures; shipping is priced by the default parcel.",
  "catalog_import.option_incomplete": "An option's name and value go together.",
  "catalog_import.option_unknown": "The product has no option of this name.",
  "catalog_import.option_value_unknown":
    "A new option value; add it to the product in the panel first.",
  "catalog_import.options_differ": "A product's rows carry the same option names.",
  "catalog_import.price_invalid":
    "A price is zero or a positive amount (2 decimals at most, e.g. 1.250,50).",
  "catalog_import.product_field_conflict":
    "Another row of the same product gives this field another value.",
  "catalog_import.sku_repeated": "This SKU was used earlier in the file.",
  "catalog_import.sku_taken": "Another product's variant uses this SKU.",
  "catalog_import.status_invalid": 'The status is "Taslak" or "Yayında".',
  "catalog_import.stock_invalid":
    "Stock is zero or a positive whole number; write Takipsiz for a variant whose stock is not counted.",
  "catalog_import.stock_untracked":
    "This variant does not track its stock; no quantity can be set.",
  "catalog_import.stock_untracked_reserved":
    "Open orders hold this variant's stock; its tracking cannot be turned off until they are settled.",
  "catalog_import.template_change":
    "The product has another attribute template; change it in the panel.",
  "catalog_import.template_required": "Choose an attribute template to fill attributes.",
  "catalog_import.template_unknown": "No attribute template has this handle.",
  "catalog_import.text_invalid": "Text cannot hold invisible control characters.",
  "catalog_import.text_too_long": "The text is too long for this field.",
  "catalog_import.title_required": "A new product needs a product name.",
  "catalog_import.variant_repeated": "Two rows have the same option values.",
  "catalog_import.variant_unmatched":
    "The row matches none of the product's variants; give its SKU or all of the product's options.",
  "catalog_import.write_failed": "The product could not be saved.",
  "catalog.handle_invalid": "The handle may contain only lowercase letters, digits and hyphens.",
  "catalog.handle_required": "No handle could be made from the title; enter one yourself.",
  "catalog.kind_disabled": "Turn on digital and service products in Settings > Features first.",
  "catalog.mpn_invalid": "The MPN contains invalid characters.",
  "catalog.primary_category_not_assigned":
    "The primary category must be one of the product's categories.",
  "catalog.product_unknown": "Product not found.",
  "catalog.successor_loop": "This choice would create a redirect loop.",
  "catalog.successor_self": "A product cannot succeed itself.",
  "catalog.successor_unknown": "The selected product was not found.",
  "catalog.linked_self": "A product cannot be linked to itself.",
  "catalog.linked_unknown": "One of the linked products was not found.",
  "catalog.linked_duplicate": "The same product cannot be in the list twice.",
  "catalog.variant_image_unknown": "A variant picture is not among the product's pictures.",
  "catalog.variant_image_variant_unknown":
    "A variant picture names a variant the product does not have.",
  "catalog.variant_images_invalid": "The variant pictures could not be read.",
  "catalog.variant_unknown": "The variant does not belong to this product.",
  "catalog.variants_too_many": "At most 500 variants can be saved at once.",
  "content.author_invalid":
    "The author name must be at most 120 characters, without disallowed characters.",
  "content.author_bio_invalid":
    "The bio must be at most 2000 characters, without disallowed characters.",
  "content.author_handle_taken":
    "Another author uses this address; write a different name or address.",
  "content.author_job_title_invalid":
    "The job title must be at most 120 characters, without disallowed characters.",
  "content.author_link_invalid":
    "The link must be a valid address starting with https; LinkedIn, Instagram and X links must be on that site.",
  "content.author_name_invalid":
    "An author name is required, at most 120 characters, without disallowed characters.",
  "content.author_post_only": "Authors can be added to blog posts only.",
  "content.author_unknown": "Author not found; reload the list and choose again.",
  "content.author_user_unknown": "The chosen staff account was not found.",
  "content.body_invalid":
    "The content holds an element or format that is not allowed; reload the page and try again.",
  "content.card_unknown":
    "One of the product or category cards in the content no longer exists; remove it.",
  "content.token_unknown":
    "The text has details that are not known: {{tokens}}. Available: {mağaza_adı}, {telefon}, {e_posta}, {adres}, {whatsapp}, {ücretsiz_kargo_eşiği}.",
  "content.excerpt_invalid":
    "The summary must be at most 500 characters, without disallowed characters.",
  "content.image_alt_invalid": "The cover image's alt text must be at most 300 characters.",
  "content.image_unknown":
    "Images must come from the shop's media library; upload the image to add it.",
  "content.landing_category_unknown": "Category not found.",
  "content.landing_category_unlisted": "The category has no address yet; save the category first.",
  "content.landing_exists": "A page for this category and filter already exists.",
  "content.landing_facet_unknown":
    "Filter not found: choose a brand or a filterable choice attribute.",
  "content.landing_unknown": "Filter page not found.",
  "content.tags_too_many": "A post can have at most 50 tags.",
  "content.term_description_invalid":
    "The description must be at most 1000 characters, without disallowed characters.",
  "content.term_description_too_long": "The description's text may be at most 5000 characters.",
  "content.term_handle_taken":
    "Another category or tag uses this address; write a different name or address.",
  "content.term_name_invalid":
    "A name is required, at most 120 characters, without disallowed characters.",
  "content.term_unknown":
    "The chosen category or tag was not found; reload the list and choose again.",
  "content.terms_post_only": "Categories and tags can be added to blog posts only.",
  "content.title_invalid":
    "A title is required, at most 200 characters, without disallowed characters.",
  "content.too_large":
    "The content is too long or too deeply nested; a page can hold at most 200,000 characters and a few levels of nested lists.",
  "content.unknown": "Content not found.",
  "content.changed_meanwhile": "The content changed meanwhile; open it again and retry.",
  "content.page_text_in_editor":
    "A page's text is edited in the theme editor, in the page's sections; only its title, address, cover and status are saved here.",
  "errors.busy": "The record is being updated by another action; try again in a few seconds.",
  "errors.conflict": "The record changed meanwhile; reload and try again.",
  "errors.csrf_rejected": "The request failed a security check; reload the page and try again.",
  "errors.duplicate": "Another record already uses this value.",
  "errors.invalid_data": "The data is not valid; check the fields.",
  "errors.invalid_limit": "The page size must be a plain number.",
  "errors.invalid_reference": "The selected record was not found.",
  "errors.invalid_request": "The request could not be understood.",
  "errors.length_required": "The request size is required.",
  "errors.limit_too_large": "Too many records were asked for at once.",
  "errors.not_found": "The record was not found.",
  "errors.provider_unavailable": "The connected service cannot be reached; try again shortly.",
  // The admin API's provider failure; the dashboard names the service (messages/provider.ts)
  "provider.failed": "The connected service did not complete the request; try again shortly.",
  "errors.request_too_large": "The file or data sent is too large.",
  "errors.temporarily_unavailable": "The service is temporarily unavailable; try again shortly.",
  "errors.too_many_requests": "Too many attempts. Wait a moment and try again.",
  "errors.users_only": "Only signed-in admin users can do this.",
  "features.disabled": "This feature is turned off.",
  "features.not_in_package":
    "This feature is not in your package; upgrade your package to turn it on.",
  "features.platform_owned": "This feature is managed by the platform.",
  "features.unknown": "There is no such feature.",
  "gift_cards.code_prefix":
    "A card code's prefix is up to 20 letters, digits or dashes; the rest of the code is drawn at random.",
  "gift_cards.guest_account":
    "Store credit is for customers with an account; a guest could not spend it.",
  "gift_cards.no_expiry": "Gift cards do not expire; a card cannot be given a last day.",
  "gift_card.sale_disabled":
    "The shop does not sell gift cards right now; remove the gift card from the cart.",
  "gift_card.recipient_required": "Enter the recipient's e-mail for every gift card in the cart.",
  "gift_card.not_payable_with_credit":
    "A gift card cannot be bought with a gift card or store credit; remove the card or the credit from the cart.",
  "gift_card.not_gift_line": "This line is not a gift card.",
  "gift_card.recipient_email_invalid": "The recipient's e-mail address is not valid.",
  "gift_card.text_too_long": "A name may be 60 characters at most, a message 300.",
  "gift_card.text_invalid": "The text contains a character that cannot be used.",
  "gift_card.text_link": "Names and the message cannot contain a link, a web address or an e-mail.",
  "gift_card.unknown": "No gift card was found for this code.",
  "catalog.gift_card_disabled": "Turn on gift cards in Settings > Features first to sell them.",
  "catalog.gift_card_kind": "A gift card is a digital product; its kind cannot change.",
  "catalog.core_gift_card":
    "To make a product a gift card, use the 'Gift card' option on the product page.",
  "cart.line_unknown": "This line is not in the cart.",
  "cart.prices_changed":
    "The price of some items in the cart changed. Check the new total and start the payment again.",
  "catalog.description_blocks":
    "A product description takes no pictures or product and category cards; add pictures to the product's images.",
  "catalog.description_one_of":
    "Send the description either as plain text or as formatted text, not both.",
  "catalog.listing_description_blocks":
    "A description takes no pictures or product and category cards; headings, paragraphs, lists, tables and links are fine.",
  "catalog.summary_blocks":
    "A short description takes paragraphs, small headings (H3, H4), lists, bold, italic and links; no large headings, quotes, tables or pictures.",
  "catalog.summary_too_long": "A short description has 1,500 characters at most.",
  "catalog.summary_link":
    "Links in the short description go to the shop's own pages or to addresses starting with https://.",
  "catalog.addons_disabled":
    "Add-ons are off. Turn them on in Settings > Features; remove items with add-ons from the cart.",
  "addons.id_invalid": "The add-on's id is not valid.",
  "addons.id_duplicate": "The same id is used twice.",
  "addons.label_invalid": "A name is 1-60 characters, without invisible characters.",
  "addons.help_invalid": "A description is at most 160 characters.",
  "addons.price_invalid": "A price is between 0 and 10,000 TL, with at most two decimals.",
  "addons.max_quantity_invalid": "The limit per line is between 1 and 99.",
  "addons.text_rules_invalid": "A text's length is between 1 and 200 characters.",
  "addons.choices_invalid": "A choice add-on has 2-10 options.",
  "addons.too_many": "A product has at most 5 add-ons.",
  "addon_templates.name_invalid":
    "The template name must be 1-60 characters without invisible characters.",
  "addon_templates.duplicate": "The same template is chosen twice.",
  "addon_templates.id_unknown":
    "An add-on or choice id the template does not have was sent. Reload and try again.",
  "addon_templates.unknown": "Add-on template not found.",
  "addon_templates.too_many":
    "This change would give some products more than 5 add-ons; remove add-ons from them first.",
  // adr/0076: dated products
  "catalog.booking_disabled":
    "Turn on both dated products and digital and service products in Settings > Features first.",
  "catalog.booking_kind":
    "A dated product must be a service; stop selling it by date before changing its kind.",
  "catalog.booking_range_unavailable":
    "Selling by date range (stays, rentals) is not available yet.",
  "booking.product_not_dated":
    "This product is not sold by date; set it to sell by departure first.",
  "booking.variant_unknown": "The variant chosen is not this product's.",
  "booking.program_text_invalid":
    "A program step's label, title or picture text holds characters that are not allowed.",
  "booking.program_title_required": "Every program step needs a title.",
  "booking.program_body_invalid":
    "A program step's text may hold only paragraphs and lists, up to 2000 characters.",
  "booking.program_image_unknown": "A program picture must be one of the media library's images.",
  "booking.program_tag_unknown": "A program tag is not one of the listed ones.",
  "booking.program_too_long": "A program holds at most 30 steps.",
  "booking.slot_unknown": "The departure was not found.",
  "booking.slot_full": "Not enough places are left on this departure.",
  "booking.slot_closed": "This departure is closed for sale.",
  "booking.slot_dates_invalid": "The end must come after the start.",
  "booking.capacity_below_sold": "The capacity cannot go below the places sold and held in carts.",
  "booking.units_invalid": "The number of people must be a whole number from 1 to 10,000.",
  "booking.hold_minutes_invalid": "A hold lasts from 1 to 120 minutes.",
  "booking.hold_missing": "The places held in your cart have expired; choose the date again.",
  "booking.hold_used": "These held places belong to another order.",
  "booking.unknown": "The booking was not found.",
  "booking.cancellation_tiers_invalid":
    "Cancellation tiers cannot repeat a day count; ten tiers at most.",
  "booking.pax_ages_invalid": "The lowest age cannot be above the highest.",
  "booking.pax_invalid": "Place counts can be set for 100 variants at most.",
  "booking.timezone_invalid": "The time zone is not valid (e.g. Europe/Istanbul).",
  "booking.price_adjustment_invalid":
    "A price difference is at most 1,000,000 TL with at most two decimals, for 100 variants at most.",
  "booking.use_booking_route":
    "This product is booked by date: choose a departure and the number of people on its page.",
  "booking.sales_closed": "Sales for this departure have closed.",
  "booking.max_units": "At most {{max}} places can be booked in one cart.",
  "booking.client_share":
    "No more places can be held from this connection now; at most {{max}} on this departure.",
  "booking.currency_unsupported":
    "This departure can only be booked in Turkish lira; change the cart's currency.",
  "booking.price_unavailable": "This option has no price in your cart's currency.",
  "booking.hold_expired": "The places held in your cart have expired; choose the date again.",
  "booking.hold_mismatch":
    "The places held no longer match your cart; choose the date and people again.",
  "booking.price_changed": "The price of a booking in your cart has changed; review your cart.",
  "booking.region_unknown": "The region was not found.",
  "booking.quantity_too_high": "At most 100 of one option can be booked.",
  "booking.too_many_free_units": "At most 2 free guests can come with each person taking a place.",
  "booking.order_edit_unavailable":
    "Dated products cannot be changed by an order edit; cancel the order if need be.",
  "booking.travelers_missing": "Enter the details of every traveler before paying.",
  "booking.travelers_invalid": "A traveler's details are missing or not valid; check the form.",
  "booking.traveler_unknown": "Traveler not found.",
  "booking.traveler_search_invalid": "The name, birth date or number is not valid; check them.",
  "booking.cancel_too_late":
    "The service day has come; this booking can no longer be cancelled. Contact the shop.",
  "booking.cancel_unavailable":
    "This product has no cancellation terms; contact the shop to cancel.",
  "booking.cancel_by_contact": "This shop takes cancellations and changes by phone or e-mail.",
  "booking.cancel_unpaid": "Cancel an unpaid order as a whole.",
  "booking.cancel_unknown": "No booking to cancel was found on this order.",
  "booking.voucher_unknown": "No booking was found on this order.",
  "booking.use_booking_cancel":
    "A dated order is cancelled booking by booking; the refund follows the cancellation terms.",
  "booking.order_change_unsupported":
    "A dated product is not returned or exchanged; cancel the booking instead.",
  "booking.slot_cancelled": "This departure was cancelled; it cannot be opened again.",
  "booking.cancel_refund_invalid": "The refund's way is not known.",
  "booking.refund_due_invalid": "The share to refund is not valid.",
  "booking.departure_cancelled_unpaid":
    "A departure of this order was cancelled before it was paid; no money can be taken. Cancel the order.",
  "booking.use_departure_cancel": 'Use "Cancel departure" to cancel it; its bookings are refunded.',
  // adr/0076 Ek 2026-11-23: call-me requests
  "booking.online_not_offered":
    "This product is not sold online; leave a request on its page and the shop will call you.",
  "booking.request_not_offered": "This product takes no requests.",
  "booking.request_slot_invalid": "The chosen departure no longer takes requests for this product.",
  "booking.request_when_invalid": "Choose one departure, a day or a month; not a past date.",
  "booking.request_people_invalid": "A request for this product can be for at most {{max}} people.",
  "addons.required_must_be_free": "A paid add-on cannot be required.",
  "addons.not_addon_line": "This product has no add-ons.",
  "addons.unknown": "The product has no such add-on or option.",
  "addons.duplicate": "The same add-on is picked twice.",
  "addons.text_required": "Enter the text for this add-on.",
  "addons.text_too_long": "The text is longer than this add-on allows.",
  "addons.charset": "The text may hold only letters, digits and spaces.",
  "addons.text_link": "The text may not hold a link, a web address or an e-mail address.",
  "addons.required": "Pick the add-on this product requires.",
  "addons.max_quantity": "A line with this add-on cannot hold that many units.",
  "addons.line_locked":
    "A line with add-ons keeps its details; change the picks in the product's add-on fields.",
  "addons.unavailable":
    "An add-on of an item in the cart is no longer sold. Change the pick or remove it.",
  "integration_credentials.check_failed":
    "The provider gave an unexpected answer; nothing was saved. Try again in a while.",
  "integration_credentials.invalid": "The value is not valid.",
  "integration_credentials.key_missing":
    "The server has no encryption key for provider accounts; tell the platform team.",
  "integration_credentials.provider_unreachable":
    "The provider cannot be reached just now. Your working connection stays; save the new details in a while.",
  "integration_credentials.secret_invalid":
    "The value must be 8–128 characters without spaces; copy it from the provider's console.",
  "integration_credentials.secrets_required":
    "Enter every secret field; all are asked again when the account number changes or the stored ones cannot be read.",
  "integration_credentials.unknown_provider": "There is no such payment or integration provider.",
  "iyzico.not_configured": "The shop has not connected its iyzico account yet.",
  "iyzico.basket_total_mismatch":
    "The basket could not be sent to iyzico consistently; start the payment again.",
  "iyzico.signature_mismatch":
    "iyzico's answer could not be verified; the payment was not accepted.",
  "iyzico.test_mode_mismatch":
    "This payment was taken in iyzico's other mode (sandbox/live); the connected account cannot refund it.",
  "iyzico.refund_outcome_unknown":
    "iyzico's answer to a refund was lost; no further refund of this payment can be made. Check the payment's refunds in iyzico's panel and tell the platform team.",
  "iyzico.refund_exceeds_line":
    "iyzico refused the amount: it is more than what is left of the payment.",
  "iyzico.refund_not_supported":
    "This card's bank takes no refunds; pay the customer back another way.",
  "iyzico.refund_same_day":
    "iyzico makes no partial refund on the day of the payment; try again tomorrow, or refund it whole.",
  "shipping.additional_data_reserved": "This request cannot carry the platform's own fields.",
  "shipping.cod_single_parcel":
    "An order paid at the door ships with a carrier as one parcel: the courier collects the whole amount with one parcel.",
  "shipping.no_rate":
    "This parcel is past the shop's shipping price table; shipping cannot be priced.",
  "shipping.birfatura_not_connected":
    "To manage shipping from BirFatura, first pick BirFatura in Settings > E-invoicing and make its connection password.",
  "exchange_rates.currency_missing":
    "The rates bulletin has no {{currency}}; the last rate stays in use.",
  "exchange_rates.rate_jump":
    "The {{currency}} rate moved too far in a day; the last rate stays in use until it is checked.",
  "foreign_price.currency_mismatch":
    "A fixed price can only be set in the currency sold abroad ({{currency}}).",
  "foreign_price.variant_not_found": "This product has no such variant.",
  "foreign_price.no_price_set": "This variant has no price; enter its lira price first.",
  "international.legal_not_ready":
    "Selling abroad cannot be turned on yet: the platform admin turns it on once the English pre-information and distance sales contract and the lawyer's and accountant's answers are in.",
  "international.english_legal_missing":
    "Selling abroad can't be turned on yet: first approve the English pre-information form and distance sales contract in Settings > Legal texts > English.",
  "international.english_orders_paused": "This store can't take orders in English right now.",
  "international.turkey_address_in_lira":
    "Sales to a Turkish address are in lira; the cart must be in the Turkey region.",
  "international.turkey_not_allowed":
    "Turkey cannot be in the international region: sales to a Turkish address are always in lira.",
  "international.country_invalid": "A country code is a two-letter ISO code (e.g. de, us).",
  "international.country_repeated": "A country can be in the list once.",
  "international.countries_empty": 'Pick at least one country, or "all but Turkey".',
  "international.margin_invalid": "The rate margin is 0% to 100%, with two decimals at most.",
  "international.sales_closed": "Selling abroad is closed for now; this cart cannot be paid for.",
  "international.credit_not_allowed":
    "Gift cards and store credit are in lira and cannot pay for a cart in another currency; remove them.",
  "international.promotion_currency":
    "This discount is in another currency and cannot be used on this cart; remove the code.",
  "international.addons_lira_only":
    "Add-ons are sold in lira and cannot go on a cart in another currency; remove them.",
  "international.promotion_minimum":
    "This discount's minimum basket is in lira and cannot be used on a cart in another currency; remove the code.",
  "international.residency_required":
    "Before paying, tell us whether you are a Turkish citizen and whether you live in Turkey.",
  "international.resident_in_lira":
    "Turkish citizens living in Turkey pay for services given in Turkey in Turkish lira. Please complete your cart in lira on the Turkish site.",
  "international.residency_not_asked": "This cart needs no citizenship and residence declaration.",
  "shipping.lira_only":
    "Shipping prices are in lira; shipping cannot be priced for a cart in this currency.",
  "gift_cards.lira_only": "Gift cards and store credit are made in lira (try) only.",
  "gift_card.lira_only":
    "Gift cards are sold in lira only; remove the gift card from a cart in another currency.",
  "payments.currency_unsupported": "This way to pay does not take the cart's currency.",
  "shipping.manager_owner_only": "Only the store owner can change where shipping is managed.",
  "shipping.days_order": "The fewest days cannot be more than the most.",
  "shipping.return_path_invalid":
    "The return page must be one of your shop's pages: a path starting with / (e.g. /sayfa/iade).",
  "shipping.return_path_required": "Enter the return page's path to print the return details.",
  "shipping.rate_table_order": "The price table's desi limits must rise, with at most one decimal.",
  "shipping.setup_incomplete":
    "The shop has several warehouses and none is the default (or none at all); choose the default warehouse under Settings > Locations.",
  "shipping.manual_flat_only": "An option the shop ships itself can only have a flat price.",
  "shipping.class_unknown":
    "This shipping class no longer exists; pick one under Settings > Shipping, or Standard.",
  "shipping.class_key_taken": "Two shipping classes use the same key.",
  "shipping.amount_invalid": "Enter the amount with at most two decimals.",
  "returns.unknown": "Return request not found.",
  "returns.status_invalid": "The return request is not in a state for this.",
  "returns.items_invalid":
    "The chosen items do not match what can be returned: at most what was shipped and not yet returned of each.",
  "returns.withdrawal_excluded":
    "This product has no right of withdrawal (made to order, digital content delivered or a service performed); it can come back only as damaged, wrong or not as described.",
  "returns.refusal_not_sealed":
    "Only goods that cannot be returned for health or hygiene reasons once their protective seal is opened can be refused for coming back opened.",
  "returns.window_closed": "The return period for this order is over, or it has not shipped yet.",
  "returns.gift_card_used":
    "A card of this gift card line has been spent, so its right of withdrawal is gone.",
  "returns.gift_card_separate":
    "Gift card lines are asked for in a request of their own, and only as money back.",
  "returns.already_open": "This order already has an open return request.",
  "returns.exchange_variant_invalid":
    "An exchange needs another option of the same product that is for sale.",
  "returns.exchange_same_variant":
    "An exchange needs a different option; pick another size or colour.",
  "returns.exchange_out_of_stock": "The option asked for is out of stock.",
  "returns.exchange_price_changed":
    "The exchange's price difference changed; look at the new one and approve again.",
  "returns.exchange_difference_due":
    "The shopper owes a difference; collect it and tick it before approving.",
  "returns.exchange_no_shipping": "The order has no shipping option to send the exchange with.",
  "returns.exchange_awaiting_return":
    "The new item ships once the exchanged one reaches the warehouse; receive the return first.",
  "orders.edit_balance_open":
    "The order has a balance apart from this edit (an earlier refund or collection); its lines cannot be edited.",
  "orders.edit_reference_invalid": "The edit key is invalid; close the dialog and open it again.",
  "returns.exchange_incomplete":
    "An exchange is received only once every item asked has come back; talk to the shopper about the missing one.",
  "returns.exchange_discounted_price":
    "An item bought with a discount can be swapped only for an option at the same price; otherwise ask for a return and place a new order.",
  "returns.exchange_balance_open":
    "The order has a balance apart from the exchange; it cannot be approved.",
  "returns.use_return_requests":
    "Returns, exchanges and claims are handled from the return requests screen only.",
  "returns.carrier_refused": "The carrier did not open the return; try again shortly.",
  "returns.cancel_handed_over":
    "The customer has handed the parcel to the carrier; the request cannot be cancelled. Receive it once it arrives.",
  "returns.cancel_received":
    "Items of this request have been received; the request cannot be cancelled.",
  "returns.cancel_exchange_collected":
    "The customer paid a difference on this exchange; it cannot be cancelled here. Receive the item, or refund the difference by hand and ask the shop's admin.",
  "returns.refund_failed":
    'The items were received but the refund failed; use "Try the refund again".',
  "aras.customer_code_invalid": "The customer code may hold up to 20 letters and digits.",
  "aras.service_url_invalid":
    "The service address must be one of Aras Kargo's own https addresses (araskargo.com.tr).",
  "shipping.carrier_unknown": "This parcel's carrier is not known; it cannot be tracked.",
  "shipping.carrier_not_connected":
    "The shipping service is not connected. Connect the account under Settings > Shipping.",
  "shipping.no_offer":
    "No carrier offer came for this shipment. The chosen service may not carry this parcel.",
  "shipping.option_invalid": "The shipping option does not belong to this service.",
  "shipping.option_in_use":
    "Orders waiting to ship use this shipping option; they must be shipped first.",
  "shipping.use_ship_route":
    'Shipments with this service are opened with "Ship" on the order page.',
  "shipping.address_incomplete":
    "The delivery address is incomplete for shipping. Complete it on the order page.",
  "shipping.receiver_abroad":
    "The delivery address is outside Türkiye; a domestic carrier does not ship there. Correct the address or send the order as the shop's own parcel.",
  "shipping.receiver_name_missing":
    "The delivery address names no receiver, and neither the billing address nor the customer's account has a name. Add one to the delivery address on the order page.",
  "shipping.receiver_name_short":
    "Yurtiçi Kargo needs the receiver's name to be at least 5 characters with 4 letters. Complete it in the delivery address on the order page.",
  "shipping.receiver_address_missing":
    "The delivery address has no street address (neighbourhood, street, number). Complete it on the order page.",
  "shipping.receiver_address_short":
    "Yurtiçi Kargo needs at least 10 letters or digits in the street address. Add the neighbourhood, street and number on the order page.",
  "shipping.receiver_place_missing":
    "The delivery address has no province or district; the carrier routes the parcel by them. Complete it on the order page.",
  "shipping.receiver_phone_missing":
    "The delivery address has no phone a courier can dial (10 digits with the area code), and neither the billing address nor the customer's account has one. Add one on the order page.",
  "shipping.fulfillment_invalid": "That shipment is not a valid one to print a label for.",
  "shipping.label_unavailable": "This shipment has no label.",
  "aras.merchant_invalid":
    "Aras Kargo did not accept this user name. Copy it again from the integration details Aras gave.",
  "aras.secret_invalid":
    "Aras Kargo did not accept this user name and password. Copy them again from Aras's integration document; test and live accounts differ.",
  "customers.unknown": "Customer not found.",
  "customer_groups.unknown": "Customer group not found.",
  "customers.email_is_login":
    "A member's e-mail is their sign-in address; only the customer can change it from their account.",
  "customers.email_taken": "A guest customer with this e-mail already exists.",
  "customers.phone_invalid": "The phone number is not valid; write it as 0532 123 45 67.",
  "customers.guest_only":
    "Only guest customers are added from the panel; the customer opens their own account.",
  "customers.note_too_long": "A note can be at most 2000 characters.",
  "translations.locale_unsupported":
    "A translation is only stored in one of the storefront's languages (e.g. en).",
  "translations.entity_type_invalid": "Translation status is not kept for this kind of record.",
  "translations.ids_invalid": "Name between 1 and 100 records.",
  "translations.value_invalid":
    "A translation holds text only, without control characters: a name or title up to 255 characters, a description up to 20,000.",
  "abandoned_carts.unknown": "The cart was not found or became an order.",
  "abandoned_carts.no_email": "This cart has no e-mail address.",
  "abandoned_carts.wholesale": "This cart is a wholesaler's; wholesalers get no cart reminders.",
  "abandoned_carts.no_consent":
    "The customer has not consented to commercial e-mail; reminders go to those who did.",
  "abandoned_carts.suppressed": "Nothing is sent to this address (it is on the block list).",
  "abandoned_carts.reminded": "A reminder was already sent for this cart.",
  "abandoned_carts.reminded_lately": "This address got a cart reminder in the last week.",
  "abandoned_carts.no_storefront":
    "Enter the shop's domain in the SEO settings first, for the reminder's link.",
  "messages.unknown": "Message not found.",
  "messages.not_resendable": "This message cannot be sent again.",
  "messages.sent_recently": "This message was just sent; try again in 10 minutes.",
  "account.login_email_missing":
    "This sign-in has no e-mail address; the account could not be opened.",
  "messaging.consent_evidence_required":
    "Write how the consent was given, in at least 10 characters.",
  "carts.unknown": "The cart was not found or is already completed.",
  "checkout.order_note_too_long": "The order note may be at most 500 characters.",
  "customer_segments.rules_empty": "Choose at least one rule for the segment.",
  "wishlist.full": "Your saved list is full; remove a few products first.",
  "wishlist.product_unknown": "The product was not found.",
  "messaging.email_domain_refuses":
    "This e-mail address's domain takes no mail; check the address.",
  "cart_reminders.link_invalid":
    "This link is invalid, expired or already used. You can reach your cart from the shop.",
  "marketing_feeds.unknown": "Feed not found.",
  "maintenance.not_enabled":
    "Maintenance mode is off. This link can only be made while the shop is in maintenance.",
  "maintenance.bypass_unknown": "The maintenance link is not valid or has expired.",
  "maintenance.shop_closed":
    "The shop is closed for maintenance and is not taking orders or forms right now. Please try again a little later.",
  "consents.link_invalid":
    "This link is invalid, expired or already used. You can give your consent from your account or by subscribing again.",
  "stock_alerts.link_invalid":
    "This link is invalid, expired or already used. You can ask again from the product page.",
  "publish_schedule.not_draft": "Only a draft can be scheduled; this product is already live.",
  "publish_schedule.past": "Choose a publish time later than now.",
  "publish_schedule.too_far": "A publish can be scheduled up to one year ahead.",
  "publish_schedule.failed":
    "The scheduled publish could not be completed; publish the product by hand or schedule it again.",
  "stock_alerts.not_tracked": "Stock alerts are not available for this product.",
  "stock_alerts.in_stock": "This product is in stock now; you can order it.",
  "stock_alerts.email_required": "Write your e-mail address so we can tell you.",
  "stock_tracking.variant_unknown": "The variant was not found on this product; reload the page.",
  "stock_tracking.reserved":
    "Open orders hold stock of this variant; stock tracking can be turned off once they are done.",
  "stock_tracking.dated":
    "A product sold by date cannot track stock; its departures decide the places.",
  "stock_tracking.no_location": "The shop has no default location; add one before tracking stock.",
  "stock_tracking.kit": "A kit's stock is counted from its parts; its count cannot be set here.",
  "stock_tracking.shared_count": "Variants sharing one stock item cannot take different counts.",
  "stock_tracking.quantity_untracked": "A variant whose stock is not tracked takes no count.",
  "reviews.not_purchased": "You can review only products you have received.",
  "reviews.photo_unknown": "One of the photos was not found; add it again.",
  "reviews.photos_too_many": "A review takes at most 3 photos.",
  "reviews.photo_uploads_full":
    "You have uploaded too many photos that are not on a review yet; try again tomorrow.",
  "reviews.unknown": "The review was not found.",
  "reviews.reply_required": "The reply cannot be empty.",
  "reviews.reply_too_long": "A reply can be at most 1,000 characters.",
  "reviews.reply_invalid": "The reply has invisible control characters; type it again.",
  "reviews.reply_not_approved": "Only approved reviews can be replied to.",
  "reviews.reply_missing": "This review has no reply to remove.",
  "questions.unknown": "The question was not found.",
  "questions.answer_purchasers_only": "Only customers who received the product can answer.",
  "messaging.no_address": "The customer has no address or phone for this channel.",
  "messaging.suppression_unknown": "That address is not on the list.",
  "messaging.domains_unavailable":
    "A sender domain is verified only while e-mail goes through Resend (deployed shops).",
  "messaging.domain_exists": "A sender domain is already set; remove it first.",
  "messaging.domain_missing": "No sender domain has been added yet.",
  "messaging.domain_invalid": "Type the domain without https:// or a path, e.g. shop.example.com.",
  "messaging.local_part_invalid":
    "The part before @ may hold lower-case letters, digits, dots, dashes and underscores (up to 32).",
  "messaging.template_unknown": "There is no such message template.",
  // adr/0036 Ek 2026-11-10: the shop's words for its customer messages
  "messaging.template_not_editable": "This message's text cannot be changed.",
  "messaging.template_field_unknown": "This message has no such field.",
  "messaging.template_text_invalid":
    "The text has a character that cannot be used. The subject, preview line and title must be one line.",
  "messaging.template_text_too_long": "This field can be at most {{limit}} characters.",
  "messaging.template_token_unknown":
    "The text has details that are not known: {{tokens}}. Available in this message: {{available}}.",
  "messaging.template_token_missing":
    "This text must contain {{tokens}}; the customer reaches the link or code only through it.",
  "messaging.template_required":
    "This message is required by law or by the order itself; it cannot be turned off, only reworded.",
  "messaging.template_switched_elsewhere":
    "This message is turned on and off in Settings > Marketing > Abandoned carts.",
  "messaging.sms_too_long":
    "With each detail at its longest the text must not run past {{parts}} SMS; shorten it.",
  "messaging.recipient_invalid": "The address or phone number is not valid.",
  "messaging.email_off": "E-mail is not set up for this shop.",
  "messaging.smtp_missing": "Save your mail server's details first.",
  "messaging.smtp_test_address_missing": "A test e-mail needs your account's e-mail address.",
  "smtp.host_invalid":
    "Type the server as a domain name or an IP address, for example mail.shop.com.",
  "smtp.port_invalid": "A mail server's port is 25, 465, 587 or 2525.",
  "smtp.host_refused":
    "This server name leads to a local or internal address the shop cannot connect to. Type the server's public name (e.g. mail.shop.com); for a server on the same machine type localhost.",
  "smtp.plain_remote":
    "An unencrypted connection is only made to a server on the same machine. Choose SSL/TLS (465) or STARTTLS (587).",
  "smtp.from_email_invalid": "Type the sender as an e-mail address.",
  "smtp.username_invalid": "The user name must be one line.",
  "smtp.from_name_invalid": "The sender name must be one line.",
  "smtp.rate_invalid": "Sends per minute must be between 1 and 300.",
  "smtp.merchant_invalid":
    "No secure connection could be made to the server. Check the security choice (SSL/TLS for 465, STARTTLS for 587) and that the server name matches its certificate.",
  "smtp.secret_invalid":
    "The mail server did not accept this user name and password. Check them against the e-mail account in your server's panel.",
  "messaging.sms_off":
    "No SMS account is connected. Enter the Netgsm account under Settings > SMS.",
  "google.merchant_id_invalid": "The Merchant Center account number is digits only.",
  "google.merchant_invalid":
    "The connected Google account cannot reach this Merchant Center account. Check the number and your access to it.",
  "google.secret_invalid":
    "The Google connection no longer works; connect the Google account again.",
  "google.state_invalid": "The Google connection expired or was already used; connect again.",
  "google.no_refresh_token": "Google gave no lasting access; start the connection again.",
  "google.search_console_scope":
    "The Google account was connected without Search Console; connect it again for Search Console.",
  "google.gsc_site_invalid":
    "This Search Console property is not one the connected Google account can read.",
  "google.not_configured": "The Google connection is not set up for this shop yet.",
  "google.not_connected": "Connect the Google account first.",
  "reports.range_invalid":
    "The date range is not valid: it cannot start after it ends, lie in the future or run over 366 days.",
  "catalog_import.cost_invalid":
    "The cost must be between 0 and 10,000,000, with two decimals at most.",
  "webhook.event_scope":
    "This key cannot read the data of the chosen events: order and return events need order reading, the stock event needs catalog reading.",
  "webhook.events_required": "Pick at least one event for the subscription.",
  "webhook.limit": "At most 20 webhook subscriptions can be open; delete the unused ones.",
  "webhook.unknown": "No such webhook subscription.",
  "webhook.url_https": "The address must start with https.",
  "webhook.url_internal":
    "The address cannot point inside the shop's network or to a local server.",
  "webhook.url_invalid": "The address is not valid.",
  "webhook.url_port": "The address can use port 443 only.",
  "summary_email.nothing_to_save": "There is nothing to save.",
  "summary_email.not_sent": "The sample summary could not be sent; check the e-mail settings.",
  "staff_push.unknown": "No such device.",
  "staff_push.disabled": "Notifications are off on this server.",
  "staff_push.renew_unknown":
    "This device's notification record was not found; turn notifications on again in settings.",
  "staff_push.endpoint_invalid":
    "This browser's notification address was not accepted; try another browser.",
  "staff_push.keys_invalid": "This browser's notification keys are not valid; allow them again.",
  "staff_push.token_invalid":
    "This app's notification token is not valid; sign in to the app again.",
  "staff_push.label_invalid": "The device name is not valid.",
  "staff_push.groups_invalid": "The notification groups are not valid.",
  "staff.no_role": "Your account has no role in this shop; ask the shop's owner.",
  "staff.unknown": "No such team member.",
  "staff.remove_self": "You cannot remove yourself from the team.",
  "staff.invite_member": "This address already has an account.",
  "staff.invite_pending": "This address has an open invitation; send it again.",
  "staff.invite_failed": "The invitation could not be made.",
  "staff.invite_unknown": "No such invitation.",
  "staff.invite_invalid":
    "The invitation link is not valid or has expired; ask the shop's owner for a new one.",
  "staff.invite_login": "The account must use the invited e-mail address.",
  "staff.email_invalid": "The e-mail address is not valid.",
  "staff.name_required": "First and last name are required.",
  "staff.mfa_required": "Set up two-step verification, or sign in again with your code, to go on.",
  "staff.reset_self": "Turn your own two-step verification off from Settings > Security.",
  "staff.reauth_required": "Prove it is you again for this change.",
  "staff.reauth_failed": "The code or password is not right.",
  "staff.reauth_code_required":
    "This change takes the code from your authenticator app, not the password.",
  "staff.mfa_code_used": "This code was used; enter the app's next code.",
  "staff.reauth_locked": "Too many tries; try again a little later.",
  // adr/0094 Ek 2026-12-11: the staff app's sign-in
  "staff_app.session_ended": "Your app session has ended. Sign in again.",
  "staff_app.route_closed": "This cannot be done with an app session.",
  "staff_app.sign_in_required":
    "Your sign-in has expired. Sign in again with your e-mail and password.",
  "staff_app.refresh_invalid": "Your session could not be renewed. Sign in again.",
  "staff.sign_in_lockout": "Too many failed attempts. Try again in {{minutes}} min.",
  "staff.forbidden": "Your role does not allow this.",
  "staff.last_owner":
    "The shop's last owner cannot give up the role; make someone else owner first.",
  "api_key.delete_active": "An active key cannot be deleted; revoke it first.",
  "staff.password_wrong": "Your current password is not right.",
  "staff.password_same": "The new password cannot be your current one.",
  "staff.email_same": "This is already your sign-in address.",
  "staff.email_unavailable": "This e-mail address cannot be used; try another.",
  "staff.email_change_invalid":
    "The confirmation link is not valid, has expired or was used; ask again from the panel.",
  "staff.job_title_invalid": "The job title holds characters it cannot.",
  "staff.name_invalid": "The first or last name holds characters it cannot.",
  "api_key.fields_not_allowed": "A key cannot pick fields; each route returns its own.",
  "api_key.scope_denied": "This key is not allowed to do this.",
  "api_key.scopes_required": "Pick at least one permission for the key.",
  "api_key.title_invalid": "The key's name is not valid.",
  "api_key.unknown": "No such API key.",
  "accounting.adapter_unavailable": "This accounting program cannot be picked here.",
  "einvoice.waive_not_allowed":
    "Only a gider pusulası can be recorded as not needed; a company's return invoice is always recorded.",
  "einvoice.not_return": "This record is not a return's document.",
  "einvoice.not_sale":
    "A return's document is not entered as a sale invoice; enter it as the return's document.",
  "einvoice.return_not_pending":
    "The return's document no longer waits: it was entered, or recorded as not needed.",
  "einvoice.return_number_invalid":
    "The document number is letters, digits, spaces, dots, slashes or dashes (40 at most).",
  "einvoice.series_mismatch":
    "The invoice number must start with the web sales series set in Settings > E-Fatura.",
  "einvoice.provider_unavailable": "This invoicing program cannot be picked here.",
  "einvoice.currency_unsupported": "Only orders in Turkish lira are invoiced.",
  "einvoice.no_lines": "The order has no lines to invoice.",
  "einvoice.buyer_name_missing": "The billing address has no buyer name.",
  "einvoice.address_missing": "The order has no billing address.",
  "einvoice.tax_office_missing": "The corporate buyer has no tax office.",
  "einvoice.carrier_identity_missing":
    "The carrier's registered name and tax id are not entered (Settings > Shipping and delivery > the carrier's page).",
  "einvoice.store_url_missing": "The shop has no storefront address.",
  // adr/0072: BirFatura's pull and write-back
  "einvoice.phone_missing":
    "The order has no mobile phone; BirFatura takes no order without one. Enter the invoice by hand.",
  "einvoice.number_missing":
    "BirFatura issued the invoice but sent no number. Enter the number and the PDF by hand.",
  "einvoice.pdf_download_failed":
    "The invoice number was recorded but BirFatura's PDF could not be downloaded. Upload the PDF by hand.",
  "einvoice.parasut_unavailable": "Paraşüt cannot be connected on this server yet.",
  "einvoice.parasut_not_connected":
    "No Paraşüt account is connected (Settings > Shipping and delivery > the carrier's page).",
  "einvoice.parasut_disconnected":
    "Paraşüt refused the connection; connect the account again (Settings > Shipping and delivery > the carrier's page).",
  "einvoice.parasut_refresh_unknown":
    "Paraşüt's answer to a token refresh was lost; if it keeps failing, connect the account again.",
  "einvoice.parasut_code_refused":
    "Paraşüt did not accept this code. Get a new code from Paraşüt's page and paste it.",
  "einvoice.parasut_company_refused": "This Paraşüt account cannot reach this company number.",
  "einvoice.parasut_company_invalid": "A company number has digits only.",
  "einvoice.parasut_code_invalid":
    "The code looks wrong; paste the whole code from Paraşüt's page.",
  "einvoice.rate_limited": "Too many requests went to Paraşüt; it is tried again shortly.",
  "einvoice.unknown": "Invoice not found.",
  "einvoice.not_external": "This invoice is not issued by the shop's own program.",
  "einvoice.waived": "No invoice is issued for this sale (gift cards alone, an advance).",
  "einvoice.pdf_present": "This invoice already has its PDF.",
  "einvoice.birfatura_not_selected":
    "A BirFatura connection token is made only while BirFatura is the invoicing program (Settings > E-Invoice).",
  "einvoice.cancelled": "This invoice was cancelled.",
  "einvoice.already_issued": "This invoice was issued under another number.",
  "einvoice.number_taken": "This invoice number belongs to another invoice.",
  "einvoice.not_issued": "Enter the invoice number first, then upload its PDF.",
  "einvoice.number_invalid": "An invoice number takes GİB's form (e.g. ABC2026000000123).",
  "einvoice.uuid_invalid": "The ETTN looks wrong.",
  "einvoice.issued_at_invalid": "The issue date cannot be in the future.",
  "einvoice.pdf_invalid": "Only a PDF file can be uploaded.",
  "einvoice.pdf_missing": "This invoice has no PDF.",
  "einvoice.not_failed": "Only a stopped invoice can be tried again.",
  "einvoice.retry_failed": "The invoice could not be tried again; try again from the invoice list.",
  "einvoice.not_pending": "An invoice's contents can be read only while it waits to be issued.",
  "einvoice.number_year": "The year in the invoice number must be the issue date's year.",
  "einvoice.company_changed":
    "The invoice was opened in another Paraşüt company; the connected company changed. Look at Paraşüt.",
  "accounting.sync_unknown": "No such transfer record.",
  "accounting.source_missing": "The record to send is no longer there.",
  "accounting.month_invalid": "The month is not valid: one that has begun, two years back at most.",
  "catalog.cost_invalid":
    "The cost must be between 0 and 10,000,000 TL, with two decimals at most.",
  "statements.day_invalid":
    "This day cannot be checked: yesterday at the latest, a year back at most.",
  "statements.account_missing":
    "This payment provider is not connected; connect the account first.",
  // adr/0071 §12: the AI core; a service's own words are never shown
  "ai.no_service": "No connected AI service can do this. Connect a service under Settings > AI.",
  "ai.service_unavailable":
    "The chosen service is not connected or cannot do this. Pick another service from the list.",
  "ai.own_keys_not_in_plan":
    "Connecting your own AI key is not open to your shop; AI runs on platform credits.",
  "ai.key_rejected": "The service did not accept the API key. Check the key under Settings > AI.",
  "ai.provider_balance":
    "Your account at the service has no balance or quota left. Check your account in the service's own dashboard.",
  "ai.provider_busy": "The service is too busy right now (rate limit). Try again in a moment.",
  "ai.provider_quota":
    "Your account's quota at the service does not cover this job. Free use may not include it; turn on billing at the service, or try with another service.",
  "ai.provider_unavailable":
    "The service cannot be reached right now. Try again, or try with another service.",
  "ai.timeout": "The service did not answer in time. Try again, or try with another service.",
  "ai.content_blocked":
    "The service refused to write a suggestion for this content (content filter).",
  "ai.suggestion_refused": "No suitable suggestion came out. Try again.",
  "ai.provider_response_invalid": "The service gave an unexpected answer. Try again.",
  "ai.input_unsupported": "This image's type or size does not suit this task.",
  "ai.daily_limit_reached": "Today's AI usage limit has been reached. Try again tomorrow.",
  "ai.credits_exhausted": "You are out of AI credits. Add credits to continue.",
  "ai.credits_daily_cap": "Today's credit limit has been reached. Try again tomorrow.",
  "ai.platform_unavailable":
    "Platform credits cannot be used right now. Try again in a little while.",
  "ai.platform_busy": "Too many AI tasks are running right now. Try again in a moment.",
  "ai.credits_order_open":
    "You already have a credit top-up request waiting. You can open a new one once it is settled.",
  "ai.credits_pack_unknown": "This credit pack is no longer offered. Pick another from the list.",
  "ai.usage_range_invalid":
    "The date range is not valid: the start cannot be after the end, nor the end after today.",
  "ai.usage_range_too_old": "Usage is shown for up to 12 months back.",
  "email_credits.order_open":
    "You already have an e-mail pack request waiting. You can open a new one once it is settled.",
  "email_credits.pack_unknown":
    "This e-mail pack is no longer offered. Pick another from the list.",
  "support.unmanaged":
    "This shop is not connected to the platform; a support request cannot be opened.",
  "support.unavailable": "Support requests cannot be read right now. Try again shortly.",
  "support.request_unknown": "This support request was not found.",
  "support.thread_full":
    "This request has reached its message limit. Open a new request to continue.",
  "support.too_many_open":
    "You have reached the limit of open requests. Close finished ones first.",
  "support.daily_limit":
    "Today's limit of new requests is reached. Try tomorrow or write on an open request.",
  "support.closed": "This request is closed. Reopen it to write.",
  "support.invalid": "The request text is not valid. Write plain text within the limits.",
  "support.attachment_type":
    "Only JPEG, PNG or WebP images can be attached. SVG, GIF and HEIC are not accepted.",
  "support.attachment_too_large": "The image is too large. Each image may be at most 5 MB.",
  "support.attachments_too_many": "A message may carry at most 5 images.",
  "support.attachments_full":
    "This request has reached its image limit (30 images). Open a new request for more.",
  "support.attachment_unknown": "The image was not found or has expired. Add it again.",
  "support.attachments_pending_full":
    "Too many images are waiting to be sent. Send the pending message or remove some images first.",
  "email_credits.unavailable":
    "E-mail credits cannot be read right now. Try again in a little while.",
  "mailbox.invalid": "The mailbox request is not valid. Check the fields and try again.",
  "mailbox.unavailable": "Business e-mail cannot be read right now. Try again in a little while.",
  "mailbox.sender_not_ready":
    "Your sending domain's DNS records must be verified first; then you can turn on mailboxes.",
  "mailbox.forwarding_on":
    "Mailboxes cannot be turned on while e-mail forwarding is on. Turn forwarding off first.",
  "mailbox.mx_forwarding":
    "Your domain's MX record still points to the forwarding server. Enter the MX record shown, then try again.",
  "mailbox.not_enabled": "Turn on business e-mail first.",
  "mailbox.not_empty": "Delete every mailbox before turning business e-mail off.",
  "mailbox.limit_reached":
    "You have used all your mailboxes. Ask for more or delete one you no longer use.",
  "mailbox.taken": "This address is already in use. Pick another name.",
  "mailbox.reserved": "This address is reserved for the mail system; pick another name.",
  "mailbox.not_found": "This mailbox was not found. Refresh the page.",
  "mailbox.order_pending":
    "You already have a request for more mailboxes waiting. You can open a new one once it is settled.",
  "mailbox.weak_password":
    "The password must be at least 12 characters, with a letter and a digit, and no spaces; a common one, one found in a known breach or one holding the mailbox's name cannot be used.",
  "mailbox.provider_failed": "The mail server could not complete the request. Try again later.",
  "email_forwarding.invalid":
    "The forwarding request is not valid. Check the fields and try again.",
  "email_forwarding.not_found": "This forwarding record was not found. Reload the page.",
  "email_forwarding.sender_not_ready":
    "Your sending domain's DNS records must be verified first; then forwarding can be turned on.",
  "email_forwarding.mx_other":
    "Your domain's e-mail is with another provider (e.g. Google, Zoho). Forwarding would stop those mailboxes receiving, so it cannot be turned on.",
  "email_forwarding.mx_missing":
    "Your domain has no MX record. Add the MX record shown, then try again.",
  "email_forwarding.target_unverified":
    "This address is not confirmed yet. Enter the code sent to it.",
  "email_forwarding.target_on_domain":
    "Mail cannot be forwarded to an address on the shop's own domain; enter your personal address.",
  "email_forwarding.target_limit": "At most 5 target addresses. Remove one you no longer use.",
  "email_forwarding.target_exists": "This address is already added.",
  "email_forwarding.route_limit": "At most 20 forwards.",
  "email_forwarding.route_exists": "This address already has a forward.",
  "email_forwarding.route_reserved":
    "This address is reserved for forwarding; choose another name.",
  "email_forwarding.code_invalid":
    "Wrong code. Enter the 6-digit code from the e-mail sent to the address.",
  "email_forwarding.code_expired": "The code has expired. Send a new one.",
  "email_forwarding.code_attempts": "Too many wrong attempts. Send a new code.",
  "email_forwarding.resend_wait": "Wait a minute before asking for a new code.",
  "email_forwarding.code_limit":
    "Today's code limit for this address is reached. Try again tomorrow.",
  "email_forwarding.mailboxes_on":
    "Forwarding cannot be turned on while business e-mail (mailboxes) is on: both want your domain's mail. Delete the mailboxes and turn business e-mail off first.",
  "email_forwarding.unavailable":
    "Forwarding settings cannot be read right now. Try again in a little while.",
  "ai.unknown_entity": "The record the suggestion was asked for was not found.",
  "ai.unknown_task": "There is no such AI task.",
  "ai.suggestion_not_open": "This suggestion is no longer waiting for a decision.",
  "ai.candidate_unknown": "This suggestion has no such candidate.",
  "ai.no_choices":
    "There is no category to suggest: the shop needs a category shown on the storefront that the product is not in yet.",
  "ai.choices_too_long":
    "The shop's list is too long for this suggestion; nothing was sent to the AI. Shorten long tag, category or attribute option names.",
  "ai.no_empty_attributes":
    "There is no empty attribute to fill: the product's saved template needs an attribute shown on the storefront that has no value yet.",
  "ai.faq_item_invalid":
    "A question or answer cannot be added as it is: a question is one line ending in a question mark (at most 120 characters), an answer at most 400 characters, with no link, markup, personal data, price or all-caps words.",
  "ai.faq_not_product_faq": "This suggestion is not a product FAQ draft.",
  "ai.faq_all_published": "Every selected question is already published on the product page.",
  "ai.assistant_off": "The assistant is off for this shop.",
  "ai.assistant_no_tool_service":
    "No connected AI service can run the assistant. Connect one under Settings > AI.",
  "ai.assistant_turn_limit": "The assistant could not answer this. Try a shorter question.",
  "ai.assistant_daily_limit":
    "The assistant's limit for today has been reached. Try again tomorrow.",
  "ai.assistant_conversation_gone": "This conversation is gone; start a new one.",
  "ai.chat_conversation_full": "This conversation has grown too long. Start a new one to go on.",
  "ai.chat_turn_in_progress":
    "This message was already sent; its answer will show in the conversation.",
  // adr/0093 Ek 2026-12-04: the chat's approved actions
  "ai.action_not_found": "This action was not found.",
  "ai.action_expired": "This action waited too long for approval. Ask for it again.",
  "ai.action_not_open": "This action no longer waits for approval.",
  "ai.action_in_progress": "This action is being applied right now.",
  "ai.action_stale":
    "The records changed after the preview; nothing was applied. Ask for it again.",
  "ai.action_forbidden": "Your role cannot make this change.",
  "ai.action_failed": "Something went wrong while applying it; none or only some records changed.",
  "ai.action_interrupted":
    "The action stopped half way; what was written can be taken back with Undo.",
  "ai.action_forbidden_at_run":
    "Not run at its time: the person who approved it is no longer on the team, or their role no longer allows this change.",
  "ai.action_missed":
    "Its time was missed (the server was down then); it was not run late. Ask for it again if needed.",
  "ai.action_schedule_passed":
    "Its planned time has passed or is too near; nothing was planned. Ask for it again with a new time.",
  "ai.action_schedule_forbidden": "A support session cannot plan a change for later.",
  // PR #701 follow-up: a card that asks twice runs only with the second answer
  "ai.action_second_confirm_required":
    "This change needs a second approval; nothing was done. Approve it again.",
  "ai.action_approver_removed": "The plan was cancelled because its approver left the team.",
  "ai.action_feature_off": "The planned change did not run because the AI assistant is off.",
  "ai.chat_conversation_has_plans":
    "This conversation has a planned action. Cancel the plan first or wait for it to finish.",
  // adr/0093 Ek 2026-12-06: "Mağaza notları"
  "ai.note_text_invalid": "A note cannot be empty, or hold invisible characters or < > signs.",
  "ai.note_too_long": "A note can be at most 300 characters.",
  "ai.note_personal_data":
    "The note was not saved: it holds something like an e-mail, a phone, an IBAN, a card or an ID number. Notes hold no personal data.",
  "ai.notes_full": "At most 30 notes can be kept. Delete one before adding another.",
  "ai.notes_total_full":
    "All notes together cannot pass 4,000 characters. Shorten the notes or delete one.",
  "ai.note_not_found": "The note was not found; it may have been deleted.",
  "ai.action_undo_unavailable":
    "This cannot be undone: its time is up, it is not undoable, or the records changed meanwhile.",
  // adr/0093 Ek 2026-12-06: the search texts' fill stopped on the package's monthly AI operations
  "ai.action_ai_quota":
    "Your package's AI operations for this month are used up; no text was written.",
  "ai.faq_use_faq_route": "A FAQ draft is accepted by adding the selected questions.",
  // Aşama 9: reviews and questions
  "ai.reviews_off": "AI on reviews and questions is off. You can turn it on under Settings > AI.",
  "ai.feature_off": "This feature is off for the shop.",
  "ai.not_enough_reviews": "A summary needs at least 3 approved reviews of this product.",
  // Aşama 7: a scene the shop wrote
  "ai.scene_text_invalid":
    "A scene must be plain text: 200 characters at most (its name 40); no links, HTML or quotes.",
  "ai.scenes_full": "At most 12 scenes can be saved. Delete one to add another.",
  // adr/0074 §2: the shop's writing guidance
  "ai.guidance_too_long":
    "A writing guidance field is too long: audience 160 characters at most, the free note 1500, a task's note and each example 600, each word 40, a task's own instruction 3000.",
  "ai.guidance_words_full": "The preferred and avoided word lists take 20 items each at most.",
  "ai.guidance_examples_full": "A task takes at most 3 examples.",
  "ai.guidance_unknown_task":
    "Writing guidance can only be given for the tasks where AI writes text.",
  // adr/0074 §3: a task's own instruction
  "ai.guidance_craft_owner_only": "Only the store owner can change a task's instruction.",
  "ai.guidance_craft_base_unknown":
    "The default instruction has changed meanwhile. Reload the page and try again.",
  // adr/0074 §5 madde 7: the bulk SEO fill
  "ai.seo_fill_nothing":
    "No page has a missing or weak search text; those waiting for a decision are not asked again.",
  "ai.seo_fill_quota_short":
    "Not enough AI allowance left: this job needs {{needed}} operations, {{left}} are left. Try a narrower choice (title only or description only) or raise your allowance.",
  // adr/0071 §3: "Test the connection" refused the key of an AI service
  "deepseek.secret_invalid":
    "DeepSeek did not accept this API key. Copy it again from the API keys page of the DeepSeek platform.",
  "minimax.secret_invalid":
    "MiniMax did not accept this API key. Copy it again from the API keys page of the MiniMax platform.",
  "qwen.secret_invalid":
    "Qwen did not accept this API key. Copy it again from the API keys page of Alibaba Model Studio (Singapore region).",
  "gemini.secret_invalid":
    "Gemini did not accept this API key. Copy it again from the API keys page of Google AI Studio.",
  "meta.pixel_id_invalid": "The pixel id is digits only.",
  "meta.test_event_code_invalid": "The test event code is letters and digits only.",
  "meta.merchant_invalid": "Meta does not know this pixel, or the token cannot reach it.",
  "meta.secret_invalid": "Meta did not accept this access token.",
  "google_analytics.measurement_id_invalid":
    "The measurement id starts with G-, such as G-ABC123XYZ.",
  "netgsm.iys_brand_code_invalid": "The İYS brand code is digits only.",
  "netgsm.msgheader_invalid":
    "The sender name must be 2–11 characters; type your approved Netgsm header exactly.",
  "netgsm.merchant_invalid":
    "Netgsm took the login, but this sender name is not on the account. Type the approved header from the Netgsm panel exactly.",
  "netgsm.secret_invalid":
    "Netgsm did not accept this user code and password, or API access is off. Check API access and the IP allow list under Settings > API in the Netgsm panel.",
  "yurtici.merchant_invalid":
    "Yurtiçi Kargo did not accept the cash on delivery account's user name and password. Copy them again from the document Yurtiçi gave for that account.",
  "yurtici.secret_invalid":
    "Yurtiçi Kargo did not accept this user name and password. Copy them again from Yurtiçi's web service document; test and live accounts differ.",
  "yurtici.cod_account_missing":
    "Shipping an order paid at the door with Yurtiçi Kargo needs the cash on delivery account. Enter it under Settings > Shipping > Yurtiçi Kargo.",
  "dhlecommerce.unavailable":
    "The platform's DHL eCommerce app keys are not set on this server. Enter your own app keys or contact platform support.",
  "dhlecommerce.merchant_invalid":
    "DHL eCommerce did not accept this customer number. Copy it again from your contract or the Online Şube.",
  "dhlecommerce.secret_invalid":
    "DHL eCommerce did not accept this customer number and password. Enter the permanent password you sign in to the Online Şube with (not the temporary one e-mailed to you); test and live accounts differ.",
  "dhlecommerce.email_missing":
    "DHL eCommerce asks for the receiver's e-mail; the order has none and the shop's contact e-mail is not set. Add the customer's e-mail to the order, or set a contact e-mail under Settings > Store, and try again.",
  "dhlecommerce.withdraw_failed":
    "A parcel may have been opened at DHL eCommerce and could not be withdrawn. Before shipping again, look for this order's parcel in the Online Şube and cancel it there if it is open.",
  "dhlecommerce.place_unknown":
    "DHL eCommerce does not know the province or district of the delivery address. Correct them on the order's address and try again.",
  "dhlecommerce.branch_pending":
    'DHL eCommerce has not yet found the receiver\'s branch; nothing was shipped. Press "Ship" again in a few minutes.',
  "ptt.customer_id_invalid":
    "Enter the customer number PTT gave with your contract: 9 or 10 digits.",
  "ptt.merchant_invalid":
    "PTT Kargo did not accept this customer number. Copy it again from what the PTT Başmüdürlük gave with your contract.",
  "ptt.secret_invalid":
    "PTT Kargo did not accept this customer number and web service password. Copy them again from what the PTT Başmüdürlük gave with your contract.",
  "ptt.receiver_name_short":
    "PTT Kargo needs a receiver name of at least 5 characters. Write the receiver's full name in the order's delivery address.",
  "ptt.withdraw_failed":
    "A parcel may have been loaded at PTT Kargo and could not be deleted. Before shipping again, ask your PTT branch about this order's barcode and have it cancelled if it is loaded.",
  "ptt.already_accepted":
    "A PTT branch has already accepted this parcel, so it cannot be deleted online. Cancel it at a PTT branch; the shipment stays on the order and tracking follows it.",
  "ptt.barcode_range_missing":
    "No PTT barcode range is entered. Add the range PTT gave you in Settings > Shipping > PTT Kargo, then ship again.",
  "ptt.barcode_range_exhausted":
    "Your PTT barcode range is used up, so no parcel can be loaded. Ask PTT for a new range and add it in Settings > Shipping > PTT Kargo.",
  "ptt.barcode_range_invalid":
    "Enter both ends of the range as 12 digits, without the check digit.",
  "ptt.barcode_range_reversed": "The range's last number must not be below its first.",
  "n11.shipment_template_invalid":
    "Enter the name of a shipment template from the n11 Seller Panel, up to 100 characters.",
  "trendyol.seller_id_invalid":
    "Enter your Trendyol seller number in digits only. It is under Account Information > Integration Information in the Seller Panel.",
  "trendyol.merchant_invalid":
    "Trendyol did not accept this seller number with this API key. Copy the seller number again from the Integration Information page.",
  "trendyol.secret_invalid":
    "Trendyol did not accept the API key or the secret. Copy both again from the Integration Information page.",
  "marketplaces.trendyol_not_in_plan":
    "Your plan does not include the Trendyol marketplace integration.",
  "n11.secret_invalid":
    "N11 did not accept the app key or the app secret. Copy both again from n11 Seller Panel > My Account > API Accounts.",
  "n11.merchant_invalid":
    "N11 did not accept this app key. Copy it again from the API Accounts page.",
  "marketplaces.n11_not_in_plan": "Your plan does not include the N11 marketplace integration.",
  "marketplaces.n11_not_connected":
    "No N11 account is connected. Enter the API keys under Settings > Integrations.",
  "marketplaces.instance_unbound":
    "This marketplace account was connected on another installation. Save the account again under Settings > Integrations to use it here.",
  "marketplaces.not_connected":
    "The marketplace account is not connected on this installation yet. Save it under Settings > Integrations.",
  "marketplaces.paused": "The channel is paused; products and stock are not sent.",
  "marketplaces.channel_state_changed":
    "The channel's state changed meanwhile. Refresh the page and try again.",
  "marketplaces.pause_not_allowed":
    "The channel is stopped by your plan or by refused keys; it cannot be paused or resumed here. It opens on its own once that is cleared.",
  "marketplaces.suspended_auth":
    "The marketplace refuses the keys; the channel is stopped. The account is tried again every 30 minutes; you can renew the key.",
  "marketplaces.not_supported": "Category mapping is not available for this marketplace yet.",
  "marketplaces.trendyol_not_connected":
    "Connect your Trendyol account first: the seller number, the API key and the secret.",
  "marketplaces.catalog_empty":
    "Trendyol sent an empty category list; the stored list is kept. Try again a little later.",
  "marketplaces.category_unknown":
    "This Trendyol category is not in the stored list. Refresh the category list and pick it again.",
  "marketplaces.category_not_leaf":
    "Products go only in a lowest-level Trendyol category. Pick one of its subcategories.",
  "marketplaces.our_category_unknown": "This category was not found in your shop.",
  "marketplaces.binding_unknown_attribute":
    "Attribute {{attribute}} is not in this Trendyol category. Refresh the attribute list.",
  "marketplaces.binding_unknown_value":
    "Attribute {{attribute}} has a value that is not in Trendyol's list.",
  "marketplaces.binding_custom_not_allowed":
    "Attribute {{attribute}} takes no free text; pick a value from Trendyol's list.",
  "marketplaces.fixed_value_one":
    "For a fixed value, pick one from the list or type a text, not both.",
  "marketplaces.attribute_map_too_big": "A category can map at most 300 attributes.",
  "marketplaces.binding_values_too_many": "An attribute can map at most 1000 values.",
  "marketplaces.refresh_running":
    "Trendyol's category list is being refreshed now. The page updates itself when it is done.",
  "marketplaces.attributes_busy":
    "This category's attributes are being read from Trendyol now. Try again in a few seconds.",
  "marketplaces.listings_busy":
    "This channel's products are being sent or read now. Try again in a few minutes.",
  "marketplaces.listings_running":
    "Products are being sent to this channel. The tab updates itself when it is done.",
  "marketplaces.listings_none": "Choose at least one product to send.",
  "marketplaces.listing_waits_stock_choice":
    "This listing waits for your stock choice. Settle the stock difference first.",
  "marketplaces.vat_rate_unknown": "The VAT rate must be 0, 1, 10 or 20.",
  "marketplaces.retry_not_supported":
    "This issue cannot be tried again; it closes itself once its cause is fixed.",
  "marketplaces.issue_unknown": "This issue was not found or is closed.",
  "marketplaces.brand_unknown": "This brand was not found in your shop.",
  "marketplaces.ship_whole_package":
    'A marketplace order ships as a whole package. Report a product you cannot send as "not supplied" on the marketplace.',
  "marketplaces.ship_no_method":
    "This marketplace order has no shipping method (it was imported before shipping was set up). Ship the package from the marketplace's own panel; set up the default warehouse and shipping profile and the next orders come with one.",
  "marketplaces.fulfillment_busy":
    "This channel's package updates are being sent right now. Try again in a few seconds.",
  "marketplaces.package_not_open":
    "This order's package no longer takes this step (shipped, cancelled, or the step was already sent).",
  "marketplaces.cancel_not_allowed":
    "This package can no longer be cancelled; it is invoiced or shipped.",
  "marketplaces.cancel_lines_invalid": "The chosen lines cannot be cancelled in this package.",
  "marketplaces.cancel_pending":
    "A cancel is already waiting for this package; wait for it to reach the marketplace.",
  "marketplaces.claim_not_found": "Return claim not found.",
  "marketplaces.claim_not_waiting":
    "This return claim is not waiting for a decision; the list was refreshed.",
  "marketplaces.claim_reject_reason_required":
    "To reject, choose the marketplace's reason and write a description.",
  "marketplaces.claim_decision_invalid": "An approval carries no rejection reason or description.",
  "marketplaces.claim_refund_provider":
    "The marketplace order is not paid on the system provider; the return was not recorded.",
  "marketplaces.claim_lines_invalid":
    "The claim's lines do not fit the order (another order's line or more than is left); the return was not recorded.",
  "marketplaces.claims_busy": "Return claims are syncing; try again shortly.",
  "marketplaces.order_not_found": "This order is not a marketplace order.",
  "marketplaces.question_not_found": "This question was not found.",
  "marketplaces.question_answer_length": "The answer must be 10 to 2000 characters long.",
  "marketplaces.question_not_answerable":
    "This question cannot be answered now: its answer is being sent, awaits the marketplace's approval, or it is answered.",
  "marketplaces.question_answer_refused": "The marketplace refused the answer: {{text}}",
  "marketplaces.questions_busy":
    "This channel's questions are being read. Try again in a few seconds.",
  "marketplaces.settlements_busy":
    "This channel's settlement statement is being read. Try again in a few seconds.",
  "marketplaces.settlement_period": "A period is at most 93 days and must start before it ends.",
  "marketplaces.invoice_number_invalid":
    "The invoice number takes letters, digits and - _ / (at most 50 characters).",
  "marketplaces.fulfillment_mode_unsupported":
    "This marketplace does not support this shipping way; choose the marketplace's agreed carrier.",
  "marketplaces.invoice_is_ours":
    "Your e-invoice integration issues this order's invoice; its number and document reach the marketplace by themselves.",
  "marketplaces.invoice_file_unsupported": "This marketplace takes no invoice file.",
  "marketplaces.invoice_already_sent": "This order's invoice was already sent to the marketplace.",
  "marketplaces.invoice_number_first": "Enter the invoice number first, then upload the PDF.",
  "marketplaces.invoice_delivery_unsupported":
    "This marketplace does not take the invoice this way; choose the other option.",
  "marketplaces.import_scan_stale":
    "This scan is out of date; prices and stock may have changed. Scan again.",
  "ptt.barcode_range_too_large":
    "A range of more than a million numbers is not what PTT hands out. Check both numbers.",
  "ptt.barcode_range_overlaps":
    "This range overlaps one you entered before. A barcode is used once only: enter the new range PTT gave you.",
  "ptt.barcode_range_unknown": "That range is no longer on the list.",
  "ptt.barcode_range_in_use":
    "Barcodes of this range were already used, so it stays: its numbers must never be handed out again.",
  "surat.merchant_invalid":
    "Sürat Kargo did not accept this cari code and web password. Copy them again from what Sürat gave with your contract.",
  "surat.secret_invalid":
    "Sürat Kargo did not accept this user name and password. Copy them again from what Sürat gave with your contract.",
  "surat.withdraw_failed":
    "A parcel may have been opened at Sürat Kargo and could not be deleted. Before shipping again, ask your Sürat branch about this order's parcel and have it cancelled if it is open.",
  "surat.withdraw_requested":
    "Sürat Kargo's branch already has this parcel, so it could not be deleted; Sürat was asked to bring it back to you. The shipment stays on the order and tracking follows it home.",
  "iyzico.merchant_invalid":
    "iyzico does not know this API key. Make sure it belongs to the chosen environment: a sandbox key works only with the sandbox on, a live key only with it off.",
  "iyzico.secret_invalid":
    "iyzico did not accept the secret key. Copy it again from the same page as the API key.",
  "media.alt_invalid": "The alt text has characters that cannot be used.",
  "media.alt_markup": "The alt text cannot contain a link or HTML markup (< >).",
  "media.file_id_invalid": "The file id is not valid.",
  "media.file_unknown": "File not found.",
  "media.filename_invalid": "Write a file name of 1–200 characters, without special characters.",
  "media.files_not_removed":
    "The image's files could not be deleted just now; the image stays in the library. Try again shortly.",
  "media.id_duplicate": "The same picture is listed twice.",
  "media.id_invalid": "The picture id is not valid.",
  "media.import_address_refused":
    "An image cannot be fetched from this address. Enter a public https address.",
  "media.import_unreachable":
    "The image at this address could not be reached. Open the address in a browser and check that the image shows.",
  "media.in_use":
    "This image is in use and cannot be deleted. Remove it from where it is used first (listed in its detail).",
  "media.not_an_image": "This file is not an image.",
  "media.unknown": "Image not found.",
  "media.update_empty": "No field to change was sent.",
  "listing.id_required": "Say which listing is asked for.",
  "listing.search_query_invalid": "Type a word to search for (100 characters at most).",
  "listing.search_query_unexpected": "A search text is sent with a search only.",
  "listing.region_unknown": "The region was not found.",
  "listing.currency_mismatch": "The currency must be the region's currency.",
  "orders.nothing_to_ship": "Nothing is left to ship in this order.",
  "legal.unknown": "There is no such kind of legal text.",
  "legal.not_published": "This text is not published yet.",
  "legal.draft_missing": "This text has no draft.",
  "legal.nothing_published":
    "This text has no published version to copy into the draft. You can start from the starter text.",
  "legal.token_invalid":
    "The text has unknown or broken tokens: {{tokens}}. Tokens are written like {mağaza_unvanı}, with the names in the list.",
  "legal.cookie_consent_missing": "Choose your cookie preferences first.",
  "legal.consent_missing":
    "Accept the distance sales contract and the pre-information form before paying.",
  "legal.version_changed":
    "The contract has been updated; please read the new text and accept it again.",
  "legal.nothing_to_accept": "The shop has no published contract to accept.",
  "legal.copy_unknown": "No such contract is kept with this order.",
  "legal.translation_unpublished":
    "Publish the Turkish text first; the text in this language translates the Turkish version in force.",
  "legal.translation_no_starter": "There is no starter for this text in this language.",
  "catalog.restriction_disabled":
    "Turn on “Restricted products” in Settings > Features before marking a product or category adults only.",
  "catalog.category_unknown": "The category was not found.",
  "catalog.category_image_unknown":
    "The category's picture must be one of the shop's uploads; choose it from the media library.",
  "catalog.collection_unknown": "The collection was not found.",
  "catalog.collection_description_invalid":
    "The description is too long or holds characters that cannot be used.",
  "catalog.collection_image_unknown":
    "The collection's picture must be one of the shop's uploads; choose it from the media library.",
  "age.declaration_missing":
    "Your cart holds an adults-only product; declare your age before paying.",
  "age.under_limit": "These products are sold only to buyers over the age limit.",
  "age.birth_date_invalid": "Enter a valid date of birth.",
  "age.not_required": "This cart needs no declaration of age.",
  "platform_settings.invoice_series_invalid": "The series is 3 letters or digits (such as WEB).",
  "platform_settings.min_age_invalid": "The age limit must be a whole number from 18 to 25.",
  "privacy_requests.unknown": "The KVKK request was not found.",
  "privacy_requests.not_open":
    "This request was already answered, or this action is not for its kind.",
  "privacy_requests.received_in_future": "The request cannot have been received in the future.",
  "privacy_requests.orders_open":
    "The customer has an order neither delivered nor canceled; erase once it is done.",
  "privacy_requests.returns_open": "The customer has a return under way; erase once it is settled.",
  "privacy_requests.accounting_pending":
    "A sale of the customer's is not in the accounting program yet; erase once it is sent.",
  "privacy_requests.erase_to_complete":
    "An erasure request is answered only by erasing; use Reject to refuse it.",
  "privacy_requests.export_missing":
    "Prepare the file first; the request is answered once it is sent.",
  "audit_log.forget_too_recent":
    "The audit log's client details cannot be cleared on entries this recent.",
  "legal.title_invalid": "The title cannot contain invisible control characters.",
  "legal.marketplace_search_invalid":
    "Search the buyer by phone (at least 10 digits), or by name together with an order number.",
  "legal.erasure_not_marketplace": "One of the selected orders is not a marketplace order.",
  "legal.erasure_marketplace_open":
    "This buyer has a marketplace order not shipped yet; erase once it has been handed to the carrier.",
  "orders.unknown": "Order not found.",
  "paytr.merchant_id_invalid":
    "The merchant number is digits only; copy it from Destek & Kurulum > Entegrasyon Bilgileri in the PayTR panel.",
  "paytr.merchant_invalid":
    "PayTR does not know this merchant number, or the store is not active. Check it on the Entegrasyon Bilgileri page.",
  "paytr.secret_invalid":
    "PayTR did not accept the merchant key or salt. Copy both again from the Entegrasyon Bilgileri page.",
  "products.unknown": "Product not found.",
  "price_lists.unknown": "Price list not found.",
  "price_lists.no_currency": "The shop has no currency set.",
  "price_lists.rate": "The rate must be between 0 and 100 percent.",
  "variant_sale.amount": "The sale price must be above zero.",
  "variant_sale.amount_or_rate": "Give the sale either a price or a percentage, not both.",
  "variant_sale.date": "The sale's date could not be read.",
  "variant_sale.dates_order": "The sale must end after it starts.",
  "variant_sale.duplicate": "The same variant appears twice in one request.",
  "variant_sale.ended": "The sale's end date has passed; choose a later one.",
  "variant_sale.managed": "This is a product's sale price; change it on the product's page.",
  "variant_sale.no_regular_price": "This variant has no regular price; save one first.",
  "variant_sale.not_below_regular": "The sale price must be below the regular price.",
  "variant_sale.variant_unknown": "The variant is not this product's or no longer exists.",
  "wholesale.managed":
    "This group or price list belongs to wholesale; change it on the wholesale screens.",
  "wholesale.tier_exists": "A wholesale level or customer group with this name already exists.",
  "wholesale.tier_in_use":
    "Wholesalers are on this level; move them to another level or delete them first.",
  "wholesale.tier_unknown": "Wholesale level not found.",
  "wholesale.variant_unknown": "One of the products chosen no longer exists.",
  "wholesale.exists": "A wholesaler with this e-mail address already exists.",
  "wholesale.account_unknown": "Wholesaler not found.",
  "wholesale.account_not_active": "This wholesaler is not active.",
  "wholesale.account_not_inactive": "This wholesaler is not closed.",
  "wholesale.account_not_pending": "This wholesaler is not awaiting an invitation.",
  "wholesale.no_price_source": "Choose a level for the wholesaler or turn on their own prices.",
  "wholesale.own_prices_off": "This wholesaler has no prices of their own yet; turn them on first.",
  "wholesale.tax_pair": "Enter the tax office and the tax number together.",
  "wholesale.company_for_tax": "A company name is needed with tax details.",
  "wholesale.account_not_bound": "This wholesaler has no customer account yet.",
  "wholesale.unproven_signup":
    "An account was opened with this e-mail but its address was never confirmed. Taking it over changes its password and ends its open sessions.",
  "wholesale.password_required": "Type the password the wholesaler will sign in with.",
  "wholesale.login_in_use":
    "This e-mail address is a staff member's sign-in; use another address for the wholesaler.",
  "wholesale.login_not_made": "The wholesaler's sign-in could not be prepared. Try again shortly.",
  "wholesale.password_own_login":
    'This wholesaler signs in with an account they verified themselves; they renew their password with "Forgot password" on the storefront.',
  "wholesale.carts_not_repriced":
    "Some open carts could not be updated to retail prices; the wholesaler was not deleted. Try again shortly.",
  "wholesale.no_password_login":
    "This customer signs in another way (e.g. Google), not with an e-mail and password; no password can be set.",
  "wholesale.prices_changed":
    "The prices in your cart were updated. Check the new total and start the payment again.",
  "wholesale.payment_unavailable":
    "The payment for your cart cannot be started right now. Refresh your cart and try again shortly.",
  "wholesale.min_quantity":
    "A wholesale order needs at least {{min}} items; your cart has {{units}}.",
  "platform_settings.color_invalid": "The colour must be in #rrggbb form, e.g. #2f6feb.",
  "platform_settings.color_duplicate": "Each colour name can be listed once.",
  "platform_settings.color_contrast":
    "This colour does not read well with white text or on the page background (at least 3:1 contrast is needed). Choose a darker shade.",
  "platform_settings.date_invalid": "The date and time are not valid.",
  "platform_settings.email_duplicate": "The same e-mail address is listed twice.",
  "platform_settings.email_invalid": "Enter a valid email address.",
  "platform_settings.feature_unknown": "There is no such feature.",
  "platform_settings.host_invalid": "Enter the domain without https:// or a path, e.g. shop.com.",
  "platform_settings.invalid": "The value is not valid.",
  "platform_settings.mersis_invalid": "A MERSİS number is 16 digits.",
  "platform_settings.tax_number_invalid":
    "Enter a valid tax number (10 digits) or Turkish ID number (11 digits).",
  "platform_settings.kep_invalid": "Enter a valid KEP address, e.g. title@hs01.kep.tr.",
  "platform_settings.etbis_invalid": "An ETBİS registration number is letters, digits and dashes.",
  "platform_settings.withdrawal_days_invalid":
    "The withdrawal period must be a whole number of days between 14 and 365; the law asks for at least 14.",
  "platform_settings.return_code_invalid":
    "A contracted return code is at most 40 characters: letters, digits, spaces, dots, dashes and slashes.",
  "platform_settings.return_carrier_both": "Enter the return carrier's name and its code together.",
  "platform_settings.return_shipping_shop_only":
    "A withdrawal's return shipping cannot be charged to the customer (Distance Contracts Regulation art. 12); the shop pays it.",
  "platform_settings.hours_invalid":
    "The opening hours are not valid: each range must close after it opens and not overlap another on the same day.",
  "platform_settings.phone_invalid": "Enter a valid Turkish phone number.",
  "platform_settings.opt_out_number_mismatch":
    "The English opt-out line must give the same number as the Turkish one (every number of four digits or more).",
  "platform_settings.merchant_en_needs_foreign_sales":
    "The English Merchant Center source cannot be turned on before selling abroad: its prices must be in that market's currency.",
  "platform_settings.robots_invalid":
    "robots.txt may only hold User-agent, Allow, Disallow, Sitemap, Crawl-delay lines and comments.",
  "platform_settings.section_invalid": "The settings section's values are not valid.",
  "platform_settings.token_unknown":
    "The text has a {…} detail that is not known. Available: {mağaza_adı}, {telefon}, {e_posta}, {adres}, {whatsapp}, {ücretsiz_kargo_eşiği}.",
  "platform_settings.text_invalid": "The text cannot contain invisible control characters.",
  "platform_settings.timezone_invalid": "Choose a valid time zone.",
  "platform_settings.unknown_section": "There is no such settings section.",
  "platform_settings.url_invalid": "The address must start with https:// or /.",
  "platform_settings.page_unknown":
    "The chosen page was not found. Choose one of your pages in Content.",
  "platform_settings.favicon_unknown":
    "The site icon must come from your media library. Upload the image there and choose it again.",
  "platform_settings.logo_unknown":
    "The logo must come from your media library. Upload the image there and choose it again.",
  "platform_settings.favicon_type":
    "The site icon must be a PNG. Save your icon as a PNG and upload it.",
  "platform_settings.favicon_too_large":
    "The site icon can be at most 1 MB. Choose a smaller PNG (512 × 512 pixels is enough).",
  "product_attributes.definition_locked":
    "An attribute products have values for cannot change its key or unit.",
  "product_attributes.definition_unknown": "The attribute does not belong to this template.",
  "product_attributes.handle_invalid":
    "The handle holds only lowercase letters, digits and hyphens.",
  "product_attributes.handle_taken": "Another template uses this handle.",
  "product_attributes.key_invalid":
    "The key starts with a lowercase letter and holds only lowercase letters, digits and underscores.",
  "product_attributes.key_reserved":
    "A filterable attribute's key is another URL parameter's name (marka, fiyat, sirala, sayfa, variant, q, utm_…); choose another key.",
  "product_attributes.key_taken": "A key can be used once per template.",
  "product_attributes.option_in_use": "An option products use cannot be removed.",
  "product_attributes.option_title_required":
    "Enter the product option's name for a variant attribute.",
  "product_attributes.option_unknown": "The value is not one of this attribute's options.",
  "product_attributes.option_value_invalid":
    "An option value holds only lowercase letters, digits, hyphens and underscores (e.g. stainless_steel).",
  "product_attributes.options_duplicate": "Option values cannot repeat.",
  "product_attributes.options_not_allowed": "This attribute type takes no options.",
  "product_attributes.options_required": "Add at least one option for a choice attribute.",
  "product_attributes.product_unknown": "Product not found.",
  "product_attributes.template_change_unconfirmed":
    "Changing the template deletes the product's current values; confirm and try again.",
  "product_attributes.template_in_use": "Products use this template; remove it from them first.",
  "product_attributes.text_invalid": "The text cannot contain invisible control characters.",
  "product_attributes.type_locked":
    "An attribute products have values for cannot change type or scope.",
  "product_attributes.private_shown":
    "An attribute hidden from shoppers cannot be a filter, a title's word or a product option.",
  "product_attributes.value_invalid": "The value is not valid for this attribute.",
  "product_attributes.values_exist": "Products have values for the attributes being removed.",
  "product_attributes.variant_only":
    "variesBy and the option name apply to variant attributes only.",
  "product_attributes.group_unknown": "An attribute names a group the template does not have.",
  "product_attributes.group_key_invalid":
    "A group's key is 1–40 lower-case letters, digits, dashes or underscores.",
  "product_attributes.groups_duplicate": "A group key can be used once per template.",
  "product_attributes.aliases_duplicate": "A field's other names cannot repeat.",
  "product_attributes.convert_text_only":
    "Only a product-level text attribute can be turned into a single choice.",
  "product_attributes.convert_unmapped":
    "Products hold the value “{{value}}”, which is mapped to no option; map it or mark it to be cleared.",
  "product_attributes.convert_mapping_duplicate": "A stored value can be mapped only once.",
  "product_attributes.convert_required": "A required attribute's value cannot be cleared.",
  "description_facts.template_unknown": "The chosen attribute template was not found.",
  "description_facts.no_template":
    "The product has no attribute template; pick one for such products in the preview.",
  "description_facts.none": "No facts to bring over were found in the description.",
  "description_facts.required_missing":
    "A required field of the template stays empty ({{fields}}); fill it on the product page and bring the facts over again.",
  "promotions.code_invalid": "A code is 3 to 40 letters, digits, dashes or underscores.",
  "promotions.too_many_codes": "A request may send at most 5 codes.",
  "promotions.unknown": "Promotion not found.",
  "promotions.codes_template":
    "Single-use codes can only be made from a standard promotion with a code.",
  "promotions.one_code": "A cart takes one discount code; remove the one you added first.",
  "promotions.wholesale_no_code": "Discount codes cannot be used on wholesale orders.",
  "promotions.limit_reached":
    "This discount code has no uses left. Remove it from your cart and try again.",
  "promotions.code_busy":
    "This discount code is being used by another order; try again in a few seconds.",
  "promotions.customer_group_login": "This code is for members; log in to your account to use it.",
  "promotions.customer_group_only":
    "This code is for certain customers only; it is not valid for your account.",
  "promotions.first_order_only": "This code can be used on a first order only.",
  "promotions.free_shipping_code_below_total":
    "A free shipping code applies once the basket reaches the free shipping total.",
  "promotions.free_shipping_code_off":
    "This shop frees shipping by the basket total only; this code cannot be used.",
  "promotions.audience_invalid": "Who may use the code is not valid.",
  "seo.canonical_invalid":
    "The canonical address must be a path on this site, e.g. /urun/keten-gomlek.",
  "seo.changed_meanwhile": "The SEO fields changed meanwhile; nothing was written.",
  "seo.entity_id_invalid": "The record ID is not valid.",
  "seo.entity_type_invalid": "The record type is not valid.",
  "seo.entity_type_unknown": "This page type has no SEO fields.",
  "seo.entity_unknown": "Page not found.",
  "seo.fix_not_applicable": "This fix cannot be applied to this page.",
  "seo.locale_invalid": "The language code is not valid.",
  "seo.locale_parent_missing":
    "Give the parent category a URL in this language first; this record's URL sits under it.",
  "seo.locale_slug_carries":
    "Subcategories or landing pages have URLs in this language built on this category's; remove theirs first.",
  "seo.locale_slug_missing": "This record has no URL in this language.",
  "seo.locale_slug_unsupported":
    "No URL can be set in this language: it must be one of the storefront's; the Turkish URL comes from the record's handle.",
  "seo.not_found_unknown": "This entry is not in the 404 log.",
  "seo.og_image_unknown": "The share image must be one of the shop's uploaded files.",
  "seo.path_active": "A record uses this path; only old paths can be released.",
  "seo.path_invalid": "A URL may hold only segments of lowercase letters, digits and hyphens.",
  "seo.path_locale_root":
    "A URL may not start with a language root (/en); it is kept for the storefront's languages.",
  "seo.path_not_owned": "This URL belongs to another record.",
  "seo.path_reserved": "This URL is reserved for the store's own pages.",
  "seo.path_taken": "Another record already uses this URL.",
  "seo.path_unknown": "This path is not registered.",
  "seo.publish_gate_blocked":
    "The product is not ready for search yet: it misses something critical or scores under 50. Complete the SEO advisor's suggestions.",
  "seo.redirect_csv_header": 'The file\'s first row needs a "source" column at least.',
  "seo.redirect_duplicate_row": "The same source appears more than once in the file.",
  "seo.redirect_exists": "This source already has a redirect; edit that one.",
  "seo.redirect_loop": "This redirect makes a loop: the target ends up back at this path.",
  "seo.redirect_match_invalid": "The match must be exact, prefix or pattern.",
  "seo.redirect_pattern_invalid":
    "The pattern is not valid: use :name placeholders and a final *, with one fixed segment at least.",
  "seo.redirect_pattern_limit": "The pattern rule limit is reached; turn some into exact rules.",
  "seo.redirect_query_invalid": "The parameter names to keep are not valid.",
  "seo.redirect_self": "The target falls under the rule's own source.",
  "seo.redirect_source_invalid": "The source path is not valid.",
  "seo.redirect_source_live": "A live page uses this path; change that page's address first.",
  "seo.redirect_source_query": "The source cannot have query parameters; enter the path only.",
  "seo.redirect_source_reserved": "This path is kept for the shop's own pages or the system.",
  "seo.redirect_source_root": "The home page cannot be redirected.",
  "seo.redirect_source_wildcard":
    "The source has * or :name; choose the pattern match for a pattern rule.",
  "seo.redirect_status_invalid": "The status must be 301, 302, 307 or 410.",
  "seo.redirect_target_gone": "The target page is gone (410); choose another target.",
  "seo.redirect_target_invalid": "The target must be a path on this site, e.g. /urun/keten-gomlek.",
  "seo.redirect_target_locale_root":
    "The target may not lie under a language root (/en); that language has no pages yet.",
  "seo.redirect_target_placeholder": "The target's placeholders must be in the source too.",
  "seo.redirect_target_required": "Enter the target path.",
  "seo.redirect_unknown": "Redirect not found.",
  "seo.security_txt_unset": "No security contact is set yet.",
  "seo.sitemap_unknown": "Sitemap file not found.",
  "seo.slug_invalid":
    "A slug may hold only lowercase letters, digits and single hyphens, at least one letter, at most 80 characters.",
  "seo.template_invalid": "The template has a tag this field does not support, or broken braces.",
  "seo.text_invalid": "The text holds characters that cannot be used.",
  "seo.text_too_long": "The text is too long.",
  "seo.url_style_conflicts":
    "The URL style could not be changed: some pages fall on the same address or another record holds it. Run the check again.",
  "seo.url_style_job_required":
    'The URL style changes every page\'s address; use "Change URL style" in the SEO settings.',
  "stock.item_unknown": "Stock item not found.",
  "stock.location_has_returns":
    "Returns are on their way to this location; receive or cancel them first.",
  "stock.location_has_stock":
    "This location holds, reserves or awaits stock; move or clear it first.",
  "stock.location_is_default":
    "The default location cannot be deleted; make another one the default first.",
  "stock.location_unknown": "Location not found.",
  "stock.preorder_disabled": "Turn on selling past stock in Settings > Features first.",
  "stock.text_invalid": "The text has characters that cannot be used.",
  "tr_address.district_id_invalid": "The district is not valid.",
  "tr_address.district_not_in_province": "The selected district is not in this province.",
  "tr_address.district_requires_province": "Choose a province before the district.",
  "tr_address.invalid":
    "The address does not match Turkish address records; check the province, district, neighbourhood and postal code.",
  "tr_address.neighborhood_not_in_district": "The neighbourhood is not in this district.",
  "tr_address.neighborhood_requires_district": "Choose a district before the neighbourhood.",
  "storefront_layout.text_invalid": "The text is too long or holds disallowed characters.",
  "storefront_layout.token_unknown":
    "The text has a {…} detail that is not known. Available: {mağaza_adı}, {telefon}, {e_posta}, {adres}, {whatsapp}, {ücretsiz_kargo_eşiği}.",
  "storefront_layout.target_invalid": "The chosen record is not valid.",
  "storefront_layout.video_invalid":
    "The video address must be a YouTube or Vimeo video link (e.g. https://youtu.be/… or https://vimeo.com/…).",
  "storefront_layout.target_unknown":
    "A record one of the sections shows no longer exists; choose it again.",
  "storefront_layout.image_invalid": "The image must come from the shop's media library.",
  "storefront_layout.section_invalid":
    "The section was not recognised; reload the page and try again.",
  "storefront_layout.section_duplicate":
    "A section was added twice; the announcement bar, the scrolling strip and the newsletter can appear once each.",
  "storefront_layout.marquee_limit":
    "A page can show at most two scrolling strips; the one in the header counts on every page.",
  "storefront_layout.price_bands_limit":
    "The home page can show at most two price bands sections; hidden or scheduled ones count too.",
  "storefront_layout.price_bands_order":
    "Price bands must rise; only the last one may have no upper bound.",
  // adr/0070: the free rows footer ("Serbest düzen")
  "storefront_layout.footer_rows_limit": "The footer takes one to six rows.",
  "storefront_layout.footer_blocks_limit":
    "The footer has too many blocks: a column takes up to 6 and the footer up to 24; some block types can be added only once.",
  "storefront_layout.footer_columns_mismatch":
    "The row's columns do not match its layout; refresh the page and try again.",
  "storefront_layout.footer_block_invalid":
    "A footer block could not be saved; check its fields (a text block takes no headings, pictures or tables; app links must be App Store or Google Play addresses).",
  "storefront_layout.faq_answer_invalid":
    "An FAQ answer could not be saved; it cannot be empty, holds up to 1500 characters and takes only paragraphs, lists, bold, italic and links.",
  "storefront_layout.footer_newsletter_twice":
    "The footer cannot show two newsletter forms; remove or hide the newsletter block or the footer group's newsletter section.",
  // adr/0073: content pages' own sections
  "storefront_layout.page_invalid":
    "The page given sections was not recognised; only the pages under Content can be laid out. Reload the page and try again.",
  "storefront_layout.page_duplicate":
    "The same page's layout was sent twice; reload the page and try again.",
  "storefront_layout.pages_limit": "At most 50 pages can have a layout of their own.",
  "storefront_layout.page_sections_limit": "A page holds at least one and at most 12 sections.",
  "storefront_layout.too_large":
    "The design has grown too large to save; shorten some sections or long texts.",
  "storefront_layout.color_invalid": "The colour must be in #rrggbb form, e.g. #2f6feb.",
  "storefront_layout.color_duplicate": "Each colour name can be listed once.",
  "storefront_layout.schedule_invalid": "The section must end after it starts.",
  "storefront_layout.nothing_to_publish": "There is no draft to publish; make a change first.",
  "storefront_layout.nothing_to_preview": "Save the draft once before previewing it.",
  "storefront_layout.revision_unknown": "This revision is no longer kept.",
  "storefront_layout.preview_unknown": "The preview link is not valid or has expired.",
  // adr/0065: the theme editor's live preview session
  "storefront_layout.session_unknown": "The live preview session has ended; open the editor again.",
  "storefront_layout.session_needs_sign_in": "The live preview needs a signed-in panel session.",
  // adr/0063 §4: a ready-made look applied to the draft
  "storefront_preset.unknown": "This ready-made look was not found.",
  "storefront_preset.pack_not_applied":
    "This look's sector pack is not applied to the shop; apply the pack first.",
  "storefront_preset.invalid": "The ready-made look's files could not be read; contact support.",
  "storefront_preset.theme_invalid": "The look's theme settings cannot be used in this shop.",
  "storefront_preset.layout_invalid": "The look's page design cannot be used in this shop.",
  "storefront_preset.demo_unavailable": "Demo content is not offered with this look yet.",
  "storefront_preset.draft_unreadable":
    "The draft cannot be opened in this version; discard it in the editor first, then apply the style again.",
  // adr/0064: saved looks
  "storefront_design.unknown": "This saved look was not found.",
  "storefront_design.limit_reached": "You can save up to 10 looks. Delete one to save another.",
  "storefront_design.name_taken": "A saved look already has this name.",
  "storefront_design.name_invalid": "The name must be 1–60 characters with no unusable characters.",
  "storefront_design.unreadable": "This saved look can no longer be opened.",
  "storefront_design.too_large": "The look is too large to save.",
  "storefront_menus.text_invalid":
    "Menu and link names must be at most 60 characters, without disallowed characters.",
  "storefront_menus.target_invalid": "The link's target is not valid.",
  "storefront_menus.target_unknown":
    "A record one of the links points at no longer exists; choose the link again.",
  "storefront_menus.url_invalid": "The address must start with https:// or /.",
  "storefront_menus.too_many": "A menu can have at most 200 links.",
  "storefront_menus.no_children": "Only the main menu can have child links.",
  "storefront_menus.location_taken":
    "There is already a menu in this place; there is one main menu and one row of top links.",
  "storefront_menus.too_many_footers": "The footer can have at most 10 columns.",
  "storefront_menus.unknown": "Menu not found.",
  "tr_address.country_code_invalid": "The country code must be two letters (e.g. TR, DE).",
  "tr_address.phone_invalid": "The phone number is not valid.",
  "tr_address.postal_code_invalid": "The postal code is not valid.",
  "tr_address.postal_code_neighborhood_mismatch": "The postal code is not the neighbourhood's.",
  "tr_address.postal_code_province_mismatch": "The postal code is not in the chosen province.",
  "tr_address.province_code_invalid": "The province is not valid.",
  "tr_address.province_not_found": "Province not found.",
  "tr_address.source_unavailable":
    "TürkiyeAPI could not be reached; the address data is unchanged. Try again shortly.",
  "tr_address.dataset_incomplete":
    "TürkiyeAPI sent incomplete data; the address data is unchanged. Try again shortly.",
  "tr_address.dataset_changed":
    "TürkiyeAPI's data changed during the download; the address data is unchanged. Try again.",
  "tr_address.file_required": "Name the file to import.",
  "tr_address.control_character": "The address cannot contain invisible or control characters.",
  "tr_address.field_too_long": "An address field is too long.",
  "translation.addon_unknown": "The product has no such add-on or choice; reload and try again.",
  "translation.ai_cannot_approve":
    "The AI cannot approve a translation; a person must read and approve it.",
  "translation.ai_entity_unsupported": "This kind of record cannot be translated with AI.",
  "translation.ai_nothing":
    'Nothing to translate: the Turkish fields are empty or their translations are already approved. Choose "overwrite" to draft over an approved translation.',
  "translation.ai_source_personal_data":
    "The Turkish text holds what looks like personal data (an e-mail, a phone number, an IBAN); translate this record by hand.",
  "translation.ai_source_too_long":
    "This record's text is too long to translate at once; choose its fields one by one or translate it by hand.",
  "translation.approve_failed": "This record's translation could not be approved; try again.",
  "translation.approve_nothing":
    "This record has no translation waiting for review in this language.",
  "translation.approve_stale":
    "This translation was changed after the AI suggestion was made; translate it again or edit it by hand.",
  "translation.approve_repeated": "Name each record once.",
  "translation.field_not_translatable":
    "This field does not change by language; edit it in Turkish.",
  "translation.item_unknown": "The Turkish record has no such item; reload and try again.",
  "translation.locale_invalid": "This language is not one of the storefront's languages.",
  "translation.locale_is_source":
    "Turkish is the source text and has no translation; edit the Turkish fields without a language.",
  "translation.nothing_to_write":
    "Send a translated field, or a review state for a translation that already exists.",
  "translation.source_missing": "Save the Turkish text first; the translation is written over it.",
  "upload.file_too_large": "The file is too big; upload 10 MB at most.",
  "upload.sheet_empty": "The file has no header row.",
  "upload.sheet_invalid": "The file could not be read; save it as Excel (xlsx) or CSV.",
  "upload.sheet_too_large": "The file's content is too big or broken.",
  "upload.sheet_too_many_rows": "The file has too many rows; upload 5,000 at most.",
  "upload.sheet_too_wide": "The file has too many columns.",
  "upload.csv_empty": "The file is empty.",
  "upload.csv_invalid": "The file could not be read: a quote is not closed.",
  "upload.csv_too_many_rows": "The file has too many rows; upload 1000 at most.",
  "upload.csv_too_wide": "The file has too many columns.",
  "upload.dimensions_too_large": "The image has too many pixels; upload a smaller one.",
  "upload.too_large": "The file is too large.",
  "upload.too_many_files": "Too many files were uploaded at once.",
  "upload.unreadable_image": "The image could not be read; the file may be damaged.",
  "upload.unsupported_type":
    "This file type is not supported; upload a JPEG, PNG, WebP or AVIF image.",
  "upload.svg_invalid":
    "The SVG file could not be read, or no SVG image was left once it was cleaned. Save it again as a plain SVG from your design program.",
  "upload.svg_too_large": "An SVG file can be at most 200 KB. Simplify it and try again.",
  "upload.svg_too_complex":
    "The SVG file has too many or too deeply nested elements. Simplify it and try again.",
  "upload.svg_too_many": "At most 3 SVG files can be uploaded at once.",
  "upload.svg_busy": "SVG files are being processed now. Try again in a few seconds.",
  // adr/0069: product videos
  "video.too_large": "A video can be 50 MB at most.",
  "video.too_long": "A video can be 30 seconds long at most.",
  "video.unsupported_type": "This file type cannot be uploaded. Upload MP4, MOV or WebM.",
  "video.dimensions_too_large": "The video's resolution is too high (4K at most).",
  "video.frame_rate_too_high": "The video's frame rate is too high (120 frames a second at most).",
  "video.unreadable": "The video could not be read; the file may be damaged.",
  "video.limit_per_product": "A product can have 2 videos at most.",
  "video.processing_failed":
    "The video could not be prepared. Try again; if it fails again, upload another file.",
  "video.youtube_invalid": "Enter a valid YouTube link.",
  "video.youtube_unavailable": "This video cannot be embedded or is not public.",
  "video.youtube_unreachable": "YouTube cannot be reached right now. Try again in a few minutes.",
  "video.upload_unavailable": "Videos cannot be uploaded right now.",
  "video.upload_busy": "Other videos are being uploaded now. Try again in a few seconds.",
  "video.file_required": "Choose a video file to upload.",
  "video.upload_timeout": "The video upload took too long. Check your connection and try again.",
  "video.title_invalid": "A video's title can be 200 characters at most, on one line.",
  "video.unknown": "Video not found.",
  "video.retry_unavailable": "This video cannot be tried again.",
  "video.source_gone":
    "The video's uploaded file is no longer kept. Remove the video and upload it again.",
  "media.svg_logo_only":
    "SVG can be used only as the shop's logo and site icon. Choose a PNG, JPEG, WebP or AVIF image for this field.",
  "cart.completed": "An order was already placed with this cart.",
  "cart.email_required": "An email address is needed to place the order.",
  "cart.empty": "The cart is empty.",
  "cart.phone_required": "The shipping address needs a phone number for the payment.",
  "cart.shipping_method_required": "Choose a shipping option.",
  "cart.unknown": "Cart not found.",
  "payments.cart_changed": "The cart changed; start the payment again.",
  "payments.provider_not_in_region": "This way to pay is not offered for this cart.",
  "payments.refunding":
    "Your payment was received but the order could not be placed; it is being refunded to your card.",
  "payments.amount_due": "There is an amount to pay for this cart; choose a way to pay.",
  "payments.checkout_invalid": "The payment details are missing or invalid.",
  "payments.restart_checkout": "The amount changed; start the payment again.",
  "payments.return_url_invalid": "The return address is not one of this shop's addresses.",
  "payments.session_invalid": "The payment session is not recognised.",
  "payments.use_checkout_route": "This payment method starts from the shop's checkout step.",
  "paytr.not_configured": "The shop has not connected its PayTR account yet.",
  "orders.test_payment_not_shippable":
    "This order was paid in test mode, no real money was taken: it ships only with a carrier in test mode (Aras, Yurtiçi). Its shipping option is your own delivery or a carrier in live mode.",
  "paytr.refund_locked":
    "PayTR is not taking a refund of this payment right now (a payout is running); try again later.",
  "paytr.refund_exceeds_payment": "The refund is more than what is left of the payment.",
  "paytr.payment_not_notified":
    "PayTR does not see this payment's notification acknowledged; it cannot be refunded.",
  "paytr.refund_not_supported": "PayTR does not take a refund for this payment.",
  "paytr.balance_insufficient": "Your PayTR balance is not enough for this refund.",
  "paytr.payment_too_old": "The payment is past its refund period.",
  "paytr.payment_not_found": "PayTR could not find this payment.",
  "paytr.test_mode_mismatch":
    "The payment's test mode does not match your account's; test keys never refund a real payment.",
  "payments.refund_reference_missing": "The refund reference is missing; start the refund again.",
  "orders.refund_line_unknown": "This line is not on the order.",
  "orders.refund_units_exceeded": "More units were chosen than this line can still give back.",
  "orders.refund_exceeds_paid": "The refund is more than the order can still give back.",
  "orders.refund_empty": "There is nothing to refund.",
  "orders.refund_reference_taken":
    "This refund key was used on another order or another payment; start the refund again.",
  "orders.refund_mode": "Choose lines and shipping, or enter an amount.",
  "orders.refund_amount_kurus": "The amount takes at most two decimals.",
  "orders.refund_reference_invalid": "The refund key is not valid; start the refund again.",
  "orders.refund_note_reserved":
    "This note is kept for the system's own refund records; change it.",
  "orders.refund_not_open": "This refund is no longer open; reload the page.",
  "orders.refund_unknown": "This refund is not on the order.",
  "orders.refund_unsettled":
    "The record of a refund of this order is incomplete; no money was sent again. It is checked automatically. If you would rather not wait, check the provider's panel and settle the record from the Refunds tab of the order page.",
  "orders.refund_check_partial":
    'Only part of this refund was made, not all of it; "money went back" or "money did not go back" cannot be chosen. Record the part made; the rest can be given back with a new refund.',
  "orders.refund_check_part_unknown":
    "iyzico did not answer for a part of this refund; that part may have been made. Check iyzico's panel or write to its support team before closing it in part.",
  "orders.refund_in_part_flow_owned":
    "This refund belongs to the order's cancel or a return request; it cannot be closed in part here. Run the cancel or the return again and only the rest is sent. If iyzico will not take the rest, refund it by hand in iyzico's panel and say so here.",
  "orders.refund_lost_part_required":
    "iyzico did not answer for a part of this refund. First choose whether iyzico's panel shows that part refunded.",
  "orders.refund_lost_part_none":
    "No part of this refund is left without an answer; reload the page and try again.",
  "orders.refund_settle_mode":
    "Choose either the refund's outcome or the state of the part without an answer.",
  "orders.refund_check_not_partial":
    "This refund does not look made in part; settle it with the other choices.",
  "orders.refund_check_shown":
    'The provider shows this refund made; "money did not go back" cannot be chosen.',
  "payments.use_order_refund": "This payment is refunded from the order's refund step.",
  "payments.partial_capture_refused": "This payment is captured only in full.",
  "payments.max_installment_invalid": "The most installments is 2 to 12 (0: what PayTR allows).",
  "payments.installments_unknown": "No product or cart found for the installment table.",
  "payments.installments_target": "Give a cart, or a product and a region, for installments.",
  // F14 (adr/0042): moving a shop from its old platform
  "migration.bundle_invalid":
    "The migration file could not be read or is not in the format; the field is named.",
  "migration.email_invalid": "The e-mail address is not valid; the customer was not moved.",
  "migration.product_not_written": "The product could not be written; see the Products sheet.",
  "migration.product_description_failed":
    "The product's formatted description could not be written; it kept its plain text description.",
  "migration.product_gone":
    "The product an earlier run made is gone; its description was not refreshed.",
  "migration.description_refresh_empty":
    "The export has no description for this product; its description here was left as it is.",
  "migration.export_busy":
    "An export of the old addresses is already running for you; wait for it to finish.",
  "migration.refresh_wordpress_only":
    "A refresh-only run (descriptions, blog pictures) takes a WordPress export only.",
  "migration.post_gone": "The post an earlier run made is gone; its pictures were not added.",
  "migration.post_images_failed":
    "The post's pictures could not be added to its text; the post was left as it is.",
  "migration.review_product_missing":
    "The review's product did not move, so the review did not either.",
  "migration.review_duplicate":
    "This customer already reviewed this product; the second review did not move.",
  "migration.parcel_incomplete":
    "The default parcel takes its weight, length, width and height together.",
  "migration.product_parcel_defaulted":
    "The source had no measurements; the default parcel was used.",
  "migration.product_no_parcel":
    "No weight or measurements; shipping is priced by the default parcel.",
  "migration.run_not_interrupted": "Only a run that stopped half-way can be started again.",
  "migration.run_unknown": "No such migration run.",
  "migration.source_file_gone":
    "This run's file is no longer kept; upload the file again and start.",
  "migration.shopify_not_connected":
    "No Shopify store is connected; connect it under Settings > Integrations first.",
  "migration.shopify_currency":
    "The Shopify store sells in a currency other than lira; prices are never converted.",
  "migration.woocommerce_not_connected":
    "No WooCommerce site is connected; connect it first under Settings > Integrations.",
  "migration.woocommerce_currency":
    "The WooCommerce site sells in a currency other than Turkish lira; prices cannot be moved without converting them.",
  "migration.woocommerce_customer_invalid":
    "A customer record the site sent could not be read; that customer was not moved. The others were.",
  "migration.customer_write_failed":
    "This customer's details could not be saved; the customer was not moved. The others were.",
  "shopify.shop_domain_invalid": "The store address takes the form your-store.myshopify.com.",
  "shopify.client_id_invalid": "The client ID is not valid.",
  "woocommerce.site_url_invalid":
    "The site address starts with https:// (for example https://yourshop.com), without a port, a user name or a query.",
  "woocommerce.consumer_key_invalid":
    "The consumer key starts with ck_; paste it as WooCommerce gave it.",
  "woocommerce.consumer_secret_invalid":
    "The consumer secret starts with cs_; paste it as WooCommerce gave it.",
  "woocommerce.site_redirects":
    "The site redirects this address elsewhere. Enter the address your browser ends up on (with or without www).",
  "woocommerce.key_refused": "WooCommerce refused the key; check the consumer key and secret.",
  "woocommerce.key_cannot_read":
    "The key has no read permission, or the user who made it is not a shop manager. Create a key with read permission.",
  "woocommerce.not_found":
    'No WooCommerce REST API at this address. Check the address and that WordPress permalinks are not set to "Plain".',
  "woocommerce.request_refused": "WooCommerce refused the request.",
  "woocommerce.page_too_large": "The site sent too large an answer; the move stopped.",
  "woocommerce.invalid_response": "The site did not answer as WooCommerce does.",
  "woocommerce.too_many_pages": "The list is longer than expected; the move stopped.",
  "woocommerce.site_busy": "The site keeps turning requests away; try again later.",
  "woocommerce.unreachable": "The site cannot be reached right now; try again later.",
  "woocommerce.run_budget_spent":
    "The move used up this run's time; start it again and it continues where it stopped.",
  "woocommerce.wait_budget_spent":
    "The site kept requests waiting too long; the move stopped. Start it again and it continues where it stopped.",
  "woocommerce.byte_budget_spent":
    "This run read as much from the site as it may; start it again and it continues where it stopped.",
  "woocommerce.merchant_invalid":
    'No WooCommerce REST API at this address. Enter the address your browser opens for the site (with or without www); WordPress permalinks must not be set to "Plain".',
  "woocommerce.secret_invalid":
    "WooCommerce refused this key, or the key cannot read. Create a key with read permission under WooCommerce > Settings > Advanced > REST API.",
  "shopify.merchant_invalid":
    "This store is not in the app's organization. Create the app in the organization the store belongs to and install it on the store.",
  "shopify.secret_invalid":
    "Shopify refused the client ID or client secret. Copy them again from the app's page in the Dev Dashboard.",
  "migration.image_address_refused":
    "The picture's address was refused: it leads inside the network or somewhere not allowed.",
  "migration.image_too_large": "The picture is over 10 MB; it did not move.",
  "migration.image_unreachable":
    "The picture could not be reached; it did not move. You can add it by hand.",
  "migration.image_unreachable_not_found":
    "The old site does not have the picture (404); it did not move. You can add it by hand.",
  "migration.image_unreachable_forbidden":
    "The old site refused the picture (401/403); it did not move. Run the migration again or add it by hand.",
  "migration.image_unreachable_throttled":
    "The old site turned requests away as too many (429); after several tries it did not move. Run the migration again.",
  "migration.image_unreachable_server":
    "The old site's server failed (5xx); after several tries it did not move. Run the migration again.",
  "migration.image_unreachable_timeout":
    "The old site did not answer in time; after several tries it did not move. Run the migration again.",
  "migration.image_unreachable_network":
    "The old site could not be reached; after several tries it did not move. Run the migration again.",
  "migration.image_unreachable_deferred":
    "The pictures' time ran out; this one was not tried. Run the migration again to fetch the rest.",
  "migration.image_unreachable_status":
    "The old site answered with something other than the picture; it did not move. You can add it by hand.",
  "migration.image_not_accepted": "Not an accepted picture (JPEG, PNG, WebP, AVIF), or unreadable.",
  "migration.image_store_failed":
    "The picture could not be saved here because of a problem on our side; it did not move. Run the migration again.",
  "migration.url_path_taken":
    "This old address belongs to another record here; it was not redirected.",
  "migration.url_rules_refused":
    "The redirect rules could not be written; review the decisions and apply again.",
  "migration.url_target_not_live": "The target must be a live page here (not another redirect).",
  "migration.sitemap_invalid":
    "The sitemap could not be read; it must be sitemaps.org XML (or .xml.gz).",
  "migration.sitemap_unreachable":
    "The sitemap could not be reached; open its address in a browser and try again.",
  "migration.sitemap_address_refused":
    "This address cannot be fetched: it leads inside the network or somewhere not allowed.",
  "migration.search_console_invalid":
    "The Search Console file could not be read; upload the zip from Performance > Export > CSV, or its pages CSV.",
  "migration.feed_invalid":
    "The product feed could not be read; it must be Google Merchant XML (RSS 2.0, g: attributes).",
  "migration.feed_unreachable":
    "The product feed could not be reached; open its address in a browser and try again.",
  "migration.feed_address_refused":
    "This address cannot be fetched: it leads inside the network or somewhere not allowed.",
  "migration.feed_currency":
    "The item is priced in a currency other than lira; prices are never converted.",
  "migration.feed_stock_untracked":
    "The feed gives no stock count: its variants not out of stock (in stock, preorder, backorder) moved without stock tracking, always sellable. Enter quantities in the panel to count them.",
  "migration.feed_item_invalid":
    "The item's title, address or price could not be read; it did not move.",
  "migration.customers_sheet_invalid":
    "The customer list could not be read; it must be xlsx or CSV with an e-mail column.",
  "migration.claim_invalid":
    "The invitation link is not valid or has expired; ask the shop for a new one.",
  "migration.claim_not_yours":
    "This invitation was sent to another address; sign in with the address it came to.",
  "migration.claim_used": "Your earlier account details were already taken with this invitation.",
  "migration.customer_erased":
    "This customer asked for their data to be erased; they were not moved again.",
  "migration.order_invalid":
    "The old order's details could not be read; it was not moved. The rest moved.",
  "migration.order_too_large":
    "The old order's details are larger than can be kept; it was not moved. The rest moved.",
  "migration.order_write_failed": "The old orders could not be saved; run the move again.",
  "migration.product_handle_taken":
    "Another product here holds this handle; the product did not move (nothing is written over). Change the handle at the source or remove the product here.",
  "migration.url_path_reserved":
    "This old address is the site's home page or a reserved path; it was not tied to a record.",
  "migration.wordpress_invalid":
    "The file is not a WordPress export or could not be read. Upload the .xml file from Tools > Export > All content in WordPress.",
  "migration.wordpress_too_large":
    "The WordPress export is larger than 50 MB (the limit applies to the XML inside a zip too); it cannot be moved this way yet. Get in touch with us to move it.",
  "migration.wordpress_trashed": "The record is in WordPress's trash; it was not moved.",
  "migration.wordpress_product_type":
    "A grouped or external product has no price of its own; it was not moved.",
  "migration.wordpress_product_unread":
    "The product's name or slug could not be read; it was not moved.",
  "migration.wordpress_attributes_unread":
    "The product's attributes could not be read; its options were taken from its variations.",
  "migration.wordpress_product_no_price":
    "The product (or every variation of it) has no price; it was not moved.",
  "migration.wordpress_options_too_many":
    "The product has more than three variation attributes; the first three became options.",
  "migration.wordpress_stock_shared":
    "The stock was the product's shared stock in WordPress; with no shared stock here, this variant took the product's count. Correct the variants' stock in the panel.",
  "migration.wordpress_variation_disabled":
    "The variation is disabled in WordPress; it was not moved.",
  "migration.wordpress_variation_no_price": "The variation has no price; it was not moved.",
  "migration.wordpress_variation_unread":
    "The variation's option values could not be read; it was not moved.",
  "migration.wordpress_variation_orphan":
    "The variation's product is not in the file; it was not moved.",
  "migration.wordpress_image_missing":
    "The picture is not in the file's media library; it was not moved. You can add it to the product.",
  "migration.wordpress_category_image_missing":
    "The category's picture is not in the file's media library; it was not moved. You can add it to the category.",
  "migration.category_cover_no_category":
    "The picture's category is not in this shop; the picture was not moved.",
  "migration.category_cover_refused":
    "The category's picture could not be saved; you can add it to the category.",
  "migration.wordpress_description_cut":
    "The product description is longer than a page may be; it was cut at a section.",
  "migration.wordpress_summary_cut":
    "The short description is longer than 1,500 characters; it was cut there. Shorten it on the product's page.",
  "migration.wordpress_body_cut": "The text is too long; it was cut at a section.",
  "migration.wordpress_body_media":
    "Some pictures in the text (from another site, inside a list or table) or widgets (a product grid) were not moved; the text was. Add what is missing in the content editor.",
  "migration.wordpress_post_unread":
    "The post's title or slug could not be read; it was not moved.",
  "migration.wordpress_path_reserved":
    "This address is one of the storefront's own pages (/blog, /sepet, /magaza…); no content page was made, its old address awaits your decision under Old addresses.",
  "migration.wordpress_post_categories":
    "The post has several categories; its primary one became its category, the others did not move.",
  "migration.wordpress_post_tags_cut": "The post has more than 50 tags; the first 50 moved.",
  "migration.wordpress_term_unread":
    "The category or tag name could not be read (shortcode debris, or longer than 120 characters); it was not moved.",
  "migration.wordpress_page_front":
    "The front page; no content page was made. The storefront's home page is set in the Storefront settings.",
  "migration.wordpress_page_legal":
    "A legal text; no content page was made (legal texts are published from Settings > Legal). Redirect its old address to its /yasal/... page under Old addresses.",
  "migration.wordpress_page_system":
    "A shop system page (cart, checkout, account, wishlist); no content page was made.",
  "migration.wordpress_page_empty":
    "The page has no text of its own (theme widgets only); no content page was made.",
  "migration.wordpress_noindex_draft":
    "The old site kept it out of search engines (noindex); it moved as a draft: review it, then publish or delete it.",
  "migration.wordpress_comment_not_review":
    "The comment has no rating; it was not moved as a product review.",
  "migration.wordpress_review_photos":
    "The review's photos were not moved; its text and rating were.",
  "migration.wordpress_handle_duplicate":
    "Another record has the same slug; only the first one moved.",
  "migration.wordpress_menus":
    "Menus were not moved; set them up under Storefront > Menus (the ID column gives the item count).",
  "migration.wordpress_coupons":
    "Coupons were not moved; create them again as discount codes under Campaigns (their usage history is not in the export).",
  "migration.wordpress_blog_comments":
    "Blog comments were not moved (the storefront has no blog comments).",
  "migration.wordpress_product_tags":
    "Product tags were not moved (the storefront has no product tag pages; the old tag pages were noindex).",
  "migration.wordpress_attribute_not_moved":
    "A product attribute was not moved: once the attribute template has a field with this key it can be written to the products (the ID column gives the product and value counts).",
  "migration.description_facts_left":
    "This fact in the descriptions was not written to the products by itself (no field, more than one field, or a value that does not read); decide in Products > Bring over facts from the description (the ID column gives the product count).",
  "account.verification_session_required":
    "Sign in to your account first to confirm your address; the link works only in your session.",
  "account.session_invalid": "The session is not valid; sign in again.",
  "account.token_before_password_change":
    "The password changed, so this session ended; sign in again with the new password.",
  "auth.password_too_short": "The password must be at least 10 characters.",
  "auth.password_too_long": "The password can be at most 256 characters.",
  "auth.password_common":
    "This password is too common and easy to guess; choose another. A sentence of a few words works well.",
  "auth.password_contains_email": "The password must not contain your e-mail's name.",
  "auth.password_breached": "This password appears in a known data breach; choose another.",
  "fraud.challenge_required": "A security check is needed; the page does it itself, try again.",
  "fraud.turnstile_required": "A security check is needed; complete it and try again.",
  "fraud.turnstile_failed": "The security check did not pass; refresh the page and try again.",
  "fraud.refused": "This cannot be done now; please contact the shop.",
  "fraud.checkout_refused": "This order cannot be completed now; please contact the shop.",
  "fraud.velocity": "Too many tries; try again a little later.",
  "fraud.review_pending": "The order is under review; it cannot ship until approved.",
  "fraud.review_rejected": "The order was turned down in review; it cannot ship, cancel it.",
  "fraud.review_decided": "This review was just decided; refresh the page.",
  "fraud.block_invalid_email": "Enter a valid e-mail address.",
  "fraud.block_invalid_email_domain": "Enter a valid domain (e.g. example.com).",
  "fraud.block_invalid_phone": "Enter a valid Turkish phone number.",
  "fraud.block_invalid_ip": "Enter a valid IP address.",
  "campaigns.unknown": "Bulk message not found.",
  "campaigns.locked":
    "This message is scheduled or sending; its content cannot change. Copy it to make changes.",
  "campaigns.status_conflict": "The message's status just changed; refresh the page.",
  "campaigns.token_unknown":
    "The text has an unknown token. Only {ad} and the shop detail tokens can be used.",
  "campaigns.too_many_products": "An e-mail can have at most 4 product cards.",
  "email_design.link_invalid": "A link must start with https:// or be a path on the shop (/...).",
  "email_design.image_invalid": "Pick the image from the media library.",
  "email_design.text_invalid": "The text holds a character or format that is not allowed.",
  "email_design.block_id_repeated":
    "A block appears twice in the e-mail; reload the page and try again.",
  "email_design.too_many_products": "An e-mail can show at most 12 different products.",
  "email_design.product_unknown": "One of the products picked was not found or is not published.",
  "email_design.coupon_unknown":
    "The promotion picked was not found, has no code, is not active or has ended.",
  "email_design.invalid": "The e-mail's layout could not be read; reload the page and try again.",
  "email_design.html_block_transactional":
    "Order e-mails cannot hold an HTML block; it is for marketing e-mails only.",
  "email_design.html_block_disabled":
    "The HTML block is off: turn it on under Settings > E-mail design > Advanced first.",
  "email_design.html_too_large": "An HTML block can be at most 20 KB.",
  "email_design.html_too_deep":
    "The HTML block nests too deep (at most 64 elements inside one another).",
  "email_design.too_many_html_blocks": "An e-mail can hold at most 2 HTML blocks.",
  "email_design.html_total_too_large": "An e-mail's HTML blocks can be at most 40 KB together.",
  "email_design.html_image_unknown":
    "An image in the HTML block is not from the media library: upload it there and use its address.",
  "email_design.commercial_block":
    "Order e-mails cannot hold a product or coupon block: those make it a commercial message.",
  "email_design.system_block_unknown": "The layout holds a system block that is not this e-mail's.",
  "email_design.system_block_repeated": "A system block can be in the layout only once.",
  "email_design.system_block_missing":
    "System blocks (the order summary, the tracking) cannot be removed; reset the layout and try again.",
  "email_design.body_not_editable": "This e-mail's layout cannot be changed.",
  "email_design.too_large":
    "The e-mail is too large: Gmail would clip it, or the order's parts would not fit in its first 90 KB. Remove blocks, images or text, or move the order's parts up.",
  "campaigns.sms_too_long":
    "With the shop's name and the opt-out line, the text must fit in 3 SMS parts; shorten it.",
  "campaigns.content_missing": "Write the message's subject and text before sending it.",
  "campaigns.translation_email_only": "Only an e-mail campaign can be translated.",
  "campaigns.schedule_invalid": "The send time must be ahead and within 90 days.",
  "campaigns.channel_off": "E-mail sending is not on for this shop.",
  "campaigns.unsubscribe_missing":
    "Connect the shop's domain before a mass e-mail: the unsubscribe link leads to it.",
  "campaigns.sender_unverified":
    "Bulk e-mail needs the shop's sender domain verified (Settings > E-mail).",
  "campaigns.sms_account_missing": "Connect the SMS account first (Integrations).",
  "campaigns.sms_opt_out_missing":
    "Enter the opt-out line first (Settings > SMS); every commercial text must carry it.",
  "campaigns.segment_unknown": "The chosen segment no longer exists; choose the audience again.",
  "campaigns.test_address_missing":
    "No address for the test: e-mail goes to your sign-in address, SMS to the shop's phone.",
  "campaigns.quota_spent": "Today's sending limit is used up; the test can go tomorrow.",
  "campaigns.audience_empty":
    "No one in this audience can receive the message (consent, suppression list or the 24-hour cap). Change the audience.",
  // adr/0051: payment links
  "payment_link.unavailable":
    "This payment link is not valid or has expired. Please contact the shop.",
  "payment_link.unknown": "Payment link not found.",
  "payment_link.prices_changed":
    "Prices in this order have changed. The shop has been told and will send you a new link.",
  "payment_link.out_of_stock":
    "An item in this order is out of stock. The shop has been told and will contact you.",
  "payment_link.no_storefront":
    "Set the shop's domain first (Settings > SEO) to make payment links.",
  "payment_link.no_region": "There is no Turkish lira region; a payment link cannot be made.",
  "payment_link.variant_unknown": "One of the chosen products was not found or is not published.",
  "payment_link.variant_unpriced": "One of the chosen products has no Turkish lira price.",
  "payment_link.customer_unknown": "The chosen customer was not found.",
  "payment_link.customer_required": "Choose a customer or enter the new customer's details.",
  "payment_link.customer_no_email": "The chosen customer has no e-mail address.",
  "payment_link.address_required": "With a shipping option, enter the delivery address too.",
  "payment_link.shipping_option_unknown": "The chosen shipping option was not found.",
  "payment_link.discount_not_allowed": "Your role cannot give a discount on a payment link.",
  "payment_link.discount_over_limit":
    "This discount is over your limit (20% at most). The shop owner can give more.",
  "payment_link.discount_invalid": "The discount is not valid; it cannot cover the whole order.",
  "payment_link.not_open": "This link is no longer open.",
  "payment_link.paying":
    "The customer is paying with this link right now. Try again in a few minutes.",
  "payment_link.extend_limit":
    "A link can stay valid for at most 7 days from its making; it cannot be extended further.",
  "payment_link.sent_recently": "This link was just sent; try again in 10 minutes.",
  "cart.payment_link_closed":
    "This cart's payment link has closed. A payment already taken is refunded automatically.",
  "cart.payment_link_superseded":
    "A newer cart was opened from this link; continue to pay from the latest one.",
  "cart.payment_link_changed":
    "The items of an order from a payment link cannot be changed. Open the link again.",
  "cart.payment_link_prices_changed":
    "Prices in this order have changed. The shop has been told and will send you a new link.",
  "cart.payment_link_code_misused": "This discount code works only in its own payment link's cart.",
  "cart.payment_link_locked":
    "The items and discount of an order from a payment link cannot be changed.",
  "cart.payment_link_no_cod": "Cash on delivery is not available for an order from a payment link.",
  "orders.use_payment_link": "Staff orders are made under Orders > Payment links.",
  // adr/0056: site search's synonym groups
  "search.synonym_terms_too_few":
    "A group needs at least two different terms. Letter case and Turkish letters do not make a term different.",
  "search.synonym_term_too_long": "A term can be at most 3 words.",
  "search.synonym_term_length": "A term can be at most 60 characters.",
  "search.synonym_terms_too_many": "A group can have at most 10 terms.",
  "search.synonyms_too_many":
    "The shop can keep at most 1,000 synonym groups; delete one to add another.",
  "search.synonym_unknown": "Synonym group not found.",
  "search.synonym_term_invalid":
    "Each term must contain a letter or a digit, with no hidden characters.",
  // adr/0007 Ek 2026-11-04: the KDV rates
  "vat.rate_unknown": "VAT rate not found.",
  "vat.rate_invalid": "Enter a rate between 0 and 100, with at most two decimals.",
  "vat.rate_exists": "A VAT rate in use already has this percentage.",
  "vat.rate_in_use":
    "Products are on this VAT rate. Move them to another rate first, then remove it.",
  "vat.rate_is_default": "The default rate cannot be removed. Make another rate the default first.",
  "vat.rate_inactive": "This VAT rate is removed. Bring it back first.",
  "vat.name_invalid": "Enter a name of at most 60 characters, without hidden characters.",
  "vat.name_taken": "Another VAT rate already has this name.",
  "vat.code_invalid": "The code takes letters, digits, _ and - only, at most 20.",
  "vat.code_taken": "Another VAT rate already has this code.",
  "vat.too_many": "A shop keeps at most 20 VAT rates in use. Remove one to add another.",
  // adr/0061 §5.3, Ek C14: the package's blocking limits
  "plan.limit_reached":
    "Your package's {{limit}} limit is reached ({{used}}/{{max}}). Settings > Subscription shows your package and usage.",
  // adr/0061 §5.5, Ek C15: the restricted and the suspended shop
  "plan.restricted":
    "Your shop is restricted because the subscription payment is overdue: this action is closed. Order operations, stock, KVKK requests, exports and your own account stay open. The owner and admins see the details in Settings > Subscription.",
  "plan.restricted_suspended":
    "Your shop is suspended by the platform: this action is closed. Order operations, stock, KVKK requests, exports and your own account stay open. The owner and admins see the details in Settings > Subscription.",
  "plan.suspended": "This shop is not taking orders right now. Please try again later.",
  "catalog_import.plan_limit":
    "Not added: your package's product limit is reached. Upload the file again once the limit allows more.",
  "migration.product_plan_limit":
    "Not moved: your package's product limit is reached. Run the move again once the limit allows more.",
  "migration.image_plan_limit":
    "Picture not taken: your package's storage limit is reached. The product moved without it; run the move again once there is room.",
}
