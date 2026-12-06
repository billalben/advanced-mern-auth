import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { motion } from "framer-motion";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import Input from "../components/Input";
import { Lock } from "lucide-react";
import { extractErrorMessage } from "../lib/api/auth.api";
import { useResetPasswordMutation } from "../features/auth/mutations";
import { useBackendStatus } from "../features/health/useBackendStatus";
import toast from "react-hot-toast";
import { validateNewPassword } from "../features/auth/validation";

interface ResetLocationState {
  resetToken?: string;
}

const ResetPasswordPage = () => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | undefined>();

  const {
    mutateAsync: resetPassword,
    isPending,
    error,
  } = useResetPasswordMutation();
  const { isDown: isBackendDown } = useBackendStatus();

  const errorMessage = error ? extractErrorMessage(error) : null;

  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const token =
    params.token ?? (location.state as ResetLocationState | null)?.resetToken;

  // Move the token out of the address bar (history, screenshots, shoulder
  // surfing) into history state, which still survives a page refresh.
  useEffect(() => {
    if (params.token) {
      navigate("/reset-password", {
        replace: true,
        state: { resetToken: params.token } satisfies ResetLocationState,
      });
    }
  }, [params.token, navigate]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const invalid = validateNewPassword(password);
    setPasswordError(invalid);
    if (invalid) return;

    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    if (!token) return;
    try {
      const message = await resetPassword({ token, password });
      setSuccessMessage(message);

      toast.success(
        "Password reset successfully, redirecting to login page...",
      );
      setTimeout(() => {
        navigate("/login");
      }, 2000);
    } catch {
      // Shown inline (errorMessage).
    }
  };

  if (!token) {
    return (
      <div className="w-full max-w-md p-8 text-center bg-gray-800 bg-opacity-50 shadow-xl rounded-2xl backdrop-blur-xl">
        <h2 className="mb-4 text-2xl font-bold text-green-400">
          Invalid reset link
        </h2>
        <p className="mb-6 text-gray-300">
          This password reset link is missing or incomplete. Request a new one.
        </p>
        <Link to="/forgot-password" className="text-green-400 hover:underline">
          Request a new reset link
        </Link>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="w-full max-w-md overflow-hidden bg-gray-800 bg-opacity-50 shadow-xl rounded-2xl backdrop-blur-xl backdrop-filter"
    >
      <div className="p-8">
        <h2 className="mb-6 text-3xl font-bold text-center text-transparent bg-linear-to-r from-green-400 to-emerald-500 bg-clip-text">
          Reset Password
        </h2>
        {errorMessage && (
          <p id="reset-error" role="alert" className="mb-4 text-sm text-red-500">
            {errorMessage}
          </p>
        )}
        {successMessage && (
          <p role="status" className="mb-4 text-sm text-green-500">
            {successMessage}
          </p>
        )}

        <form onSubmit={handleSubmit}>
          <Input
            icon={Lock}
            type="password"
            label="New Password"
            placeholder="New Password"
            autoComplete="new-password"
            value={password}
            error={passwordError}
            onChange={(e) => {
              setPassword(e.target.value);
              setPasswordError(undefined);
            }}
            required
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "reset-error" : undefined}
          />

          <Input
            icon={Lock}
            type="password"
            label="Confirm New Password"
            placeholder="Confirm New Password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "reset-error" : undefined}
          />

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="w-full px-4 py-3 font-bold text-white transition duration-200 rounded-lg shadow-lg bg-linear-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 focus:ring-offset-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
            type="submit"
            disabled={isPending || isBackendDown}
            title={isBackendDown ? "Server unavailable" : undefined}
          >
            {isPending ? "Resetting..." : "Set New Password"}
          </motion.button>
        </form>
      </div>
    </motion.div>
  );
};

export default ResetPasswordPage;
