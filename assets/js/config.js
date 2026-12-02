/* Store settings (currency + tax). Edit here. */

/* النسخة متصلة بـ Firebase (Realtime Database فقط). الإعدادات في firebase-config.js.
 * لا يوجد رابط backend ولا فترة poll: التحديثات تصل لحظياً عبر on('value').
 */

window.APP_CURRENCIES = {
  isActive: false,
  currencies: {
    EGP: { code: "EGP", label: "Egypt Pound", symbol: "ج.م", symbolFirst: true, rate: 1, isDefault: true }
  }
};
window.APP_TAX = {
  productsTax: "",
  regions: [
    { id: 1, regionName: "Rest of the World", countries: { REST_WORLD: {} },
      tax: { option: "differentTax", differentTax: { REST_WORLD: 0 }, basedOn: "shippingAddress", taxCalAfterShipping: false } },
    { id: 2, regionName: "Egypt", countries: { EGY: {} },
      tax: { option: "differentTax", differentTax: { EGY: 0 }, basedOn: "shippingAddress", taxCalAfterShipping: false } }
  ],
  countryOptions: [
    { code: "EGY", name: "Egypt", states: [], requiresState: false },
    { code: "REST_WORLD", name: "REST_WORLD", states: [], requiresState: false }
  ]
};
