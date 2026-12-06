import { useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { extractErrorMessage } from "../lib/api/auth.api";
import {
  useResendVerificationMutation,
  useVerifyEmailMutation,
} from "../features/auth/mutations";
import toast from "react-hot-toast";
import { useBackendStatus } from "../features/health/useBackendStatus";

const VerifyEmailPage = () => {
  const location = useLocation();
  const initialEmail =
    (location.state as { email?: string } | null)?.email ?? "";
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState(Array(6).fill(""));
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const navigate = useNavigate();

  const {
    mutateAsync: verifyEmail,
    isPending,
    error,
  } = useVerifyEmailMutation();
  const { mutateAsync: resendVerification, isPending: isResending } =
    useResendVerificationMutation();
  const { isDown: isBackendDown } = useBackendStatus();

  const errorMessage = error ? extractErrorMessage(error) : null;

  const handlePastedContent = (pastedValue: string) => {
    const digits = pastedValue.replace(/\D/g, "");
    const newCode = Array.from({ length: 6 }, (_, i) => digits[i] || "");
    setCode(newCode);
    const focusIndex = newCode.findIndex((digit) => digit === "");
    inputRefs.current[focusIndex !== -1 ? focusIndex : 5]?.focus();
  };

  const handleChange = (index: number, value: string) => {
    const digit = value.replace(/\D/g, "");
    const newCode = [...code];

    // Handle pasted content
    if (digit.length > 1) {
      handlePastedContent(digit);
      return;
    }

    newCode[index] = digit;
    setCode(newCode);

    // Move focus to the next input field if value is entered
    if (digit && index < 5) inputRefs.current[index + 1]?.focus();
  };

  const handleKeyDown = (
    index: number,
    event: KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Backspace" && !code[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const verificationCode = code.join("");

    if (!email.trim()) {
      toast.error("Enter your email address first.");
      return;
    }

    await verifyEmail({ email: email.trim(), code: verificationCode })
      .then(() => {
        navigate("/");
        toast.success("Email verified successfully");
      })
      .catch((err: unknown) => {
        toast.error(extractErrorMessage(err));
      });
  };

  const handleResend = async () => {
    if (!email.trim()) {
      toast.error("Enter your email address first.");
      return;
    }

    try {
      const message = await resendVerification(email.trim());
      toast.success(message || "Verification code sent");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    }
  };

  return (
    <div className="w-full max-w-md overflow-hidden bg-gray-800 bg-opacity-50 shadow-xl rounded-2xl backdrop-blur-xl backdrop-filter">
      <motion.div
        initial={{ opacity: 0, y: -50 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="w-full max-w-md p-8 bg-gray-800 bg-opacity-50 shadow-2xl rounded-2xl backdrop-blur-xl backdrop-filter"
      >
        <h2 className="mb-6 text-3xl font-bold text-center text-transparent bg-linear-to-r from-green-400 to-emerald-500 bg-clip-text">
          Verify Your Email
        </h2>
        <p className="mb-6 text-center text-gray-300">
          Enter the 6-digit code sent to{" "}
          <span className="font-semibold text-white">
            {initialEmail || "your email address"}
          </span>
          .
        </p>

        {!initialEmail && (
          <label className="block mb-4 text-left">
            <span className="block mb-1 text-sm text-gray-300">
              Email address
            </span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              aria-label="Email address"
              className="w-full px-3 py-2 text-white placeholder-gray-400 bg-gray-700 border-2 border-gray-600 rounded-lg focus:border-green-500 focus:outline-none"
            />
          </label>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="flex justify-between">
            {code.map((digit, index) => (
              <input
                key={index}
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={digit}
                aria-label={`Digit ${index + 1}`}
                onChange={(event) => handleChange(index, event.target.value)}
                onKeyDown={(event) => handleKeyDown(index, event)}
                className="w-12 h-12 text-2xl font-bold text-center text-white bg-gray-700 border-2 border-gray-600 rounded-lg focus:border-green-500 focus:outline-none"
              />
            ))}
          </div>
          {errorMessage && (
            <p role="alert" className="my-2 font-semibold text-red-500">
              {errorMessage}
            </p>
          )}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            type="submit"
            disabled={
              isPending ||
              isBackendDown ||
              !email.trim() ||
              code.some((digit) => !digit)
            }
            title={isBackendDown ? "Server unavailable" : undefined}
            className="w-full px-4 py-3 font-bold text-white rounded-lg shadow-lg bg-linear-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-opacity-50 disabled:opacity-50"
          >
            {isPending ? "Verifying..." : "Verify Email"}
          </motion.button>
        </form>

        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={handleResend}
            disabled={isResending || isBackendDown}
            title={isBackendDown ? "Server unavailable" : undefined}
            className="text-sm text-green-400 hover:underline disabled:opacity-50"
          >
            {isResending ? "Sending..." : "Resend code"}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default VerifyEmailPage;
