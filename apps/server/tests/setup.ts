process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/auth_test";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-characters-long";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.TRUST_PROXY = "false";
// Tests never call the Have I Been Pwned API.
process.env.PASSWORD_BREACH_CHECK = "false";
process.env.EMAIL_PROVIDER = "resend";
process.env.RESEND_API_KEY = "test-resend-key";
process.env.EMAIL_FROM_EMAIL = "no-reply@example.com";
process.env.EMAIL_FROM_NAME = "Test App";

// Reuse the binary that mongodb-memory-server caches on this machine.
process.env.MONGOMS_VERSION = "8.2.6";

export {};
