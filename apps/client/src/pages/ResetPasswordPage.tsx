import { useState } from "react";
import type { FormEvent } from "react";
import { motion } from "framer-motion";
import { useNavigate, useParams } from "react-router-dom";
import Input from "../components/Input";
import { Lock } from "lucide-react";
import { extractErrorMessage } from "../lib/api/auth.api";
import { useResetPasswordMutation } from "../features/auth/mutations";
import { useBackendStatus } from "../features/health/useBackendStatus";
import toast from "react-hot-toast";

const ResetPasswordPage = () => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const {
    mutateAsync: resetPassword,
    isPending,
    error,
  } = useResetPasswordMutation();
  const { isDown: isBackendDown } = useBackendStatus();

  const errorMessage = error ? extractErrorMessage(error) : null;

  const { token } = useParams();
  const navigate = useNavigate();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    try {
      const message = await resetPassword({
        token: token as string,
        password,
      });
      setSuccessMessage(message);

      toast.success(
        "Password reset successfully, redirecting to login page...",
      );
      setTimeout(() => {
        navigate("/login");
      }, 2000);
    } catch {
      toast.error("Error resetting password");
    }
  };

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
            onChange={(e) => setPassword(e.target.value)}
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
