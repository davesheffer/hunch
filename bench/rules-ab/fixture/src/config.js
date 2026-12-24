export const config = {
  paymentsUrl: process.env.PAYMENTS_URL ?? "https://payments.example.test",
  shippingUrl: process.env.SHIPPING_URL ?? "https://shipping.example.test",
  ratesUrl: process.env.RATES_URL ?? "https://rates.example.test",
};
