// Set with `wrangler secret put`, so they never appear in the config file.
interface Env {
  PAYSTACK_SECRET_KEY?: string;
  PAYSTACK_WEBHOOK_SECRET?: string;
}
