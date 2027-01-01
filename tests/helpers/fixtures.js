export const user = Object.freeze({
  id: 7,
  username: "test_student",
  email: "student@example.test",
  password: "stored-password",
  verified: true,
});

export const otp = "123456";
export const otpRecord = Object.freeze({
  otp_hash: "stored-otp",
  expires_at: "2030-01-01T00:10:00Z",
  last_sent_at: "2030-01-01T00:00:00Z",
  attempts_count: 0,
  used: false,
});
